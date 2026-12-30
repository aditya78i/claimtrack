import hashlib
import os
from contextlib import asynccontextmanager
from datetime import date, timezone
from pathlib import Path
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import (
    Depends,
    FastAPI,
    File,
    Form,
    HTTPException,
    Request,
    Response,
    UploadFile,
)
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import receipts
from .auth import Credentials, current, digest, profile, role, sign_in, token_for
from .db import Base, Claim, Event, LoginSession, User, database, engine, now


@asynccontextmanager
async def lifespan(app):
    Base.metadata.create_all(engine)
    if os.getenv("SEED_DEMO") == "1":
        from .seed import seed

        seed()
    yield


app = FastAPI(title="ClaimTrack", lifespan=lifespan)
DB = Annotated[Session, Depends(database)]
Actor = Annotated[User, Depends(current)]
Employee = Annotated[User, Depends(role("employee"))]
Manager = Annotated[User, Depends(role("manager"))]


@app.middleware("http")
async def guard(request: Request, call_next):
    if int(request.headers.get("content-length", "0")) > 7 * 1024 * 1024:
        return Response(
            '{"detail":"Maximum receipt size is 6 MB."}',
            413,
            media_type="application/json",
        )
    if (
        request.method == "POST"
        and request.headers.get("sec-fetch-site") == "cross-site"
    ):
        return Response(status_code=403)
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    return response


@app.get("/api/health")
def health(db: DB):
    db.execute(select(1))
    return {"status": "ok", "demo": os.getenv("SEED_DEMO") == "1"}


@app.post("/api/login")
def login(body: Credentials, db: DB, response: Response):
    return sign_in(body, db, response)


@app.post("/api/mobile-login")
def mobile_login(body: Credentials, db: DB, response: Response):
    return sign_in(body, db, response, mobile=True)


@app.get("/api/me")
def me(user: Actor):
    return profile(user)


@app.post("/api/logout")
def sign_out(request: Request, response: Response, db: DB):
    db.execute(
        delete(LoginSession).where(LoginSession.digest == digest(token_for(request)))
    )
    db.commit()
    response.delete_cookie("ct_session")
    return {"ok": True}


@app.post("/api/scan")
def ocr(user: Employee, receipt: UploadFile = File()):
    return receipts.scan(receipts.normalize(receipt))


class Expense(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    draft_id: UUID
    merchant: str = Field(min_length=1, max_length=100)
    amount_paise: int = Field(gt=0, le=100_000_000)
    spent_on: date
    category: Literal["Travel", "Meals", "Office", "Lodging", "Other"]
    note: str = Field(default="", max_length=400)


class Decision(BaseModel):
    status: Literal["approved", "rejected"]
    comment: str = Field(default="", max_length=400)


def timestamp(dt):
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat()


def summary(c, name):
    return dict(
        id=c.id,
        employee=name,
        merchant=c.merchant,
        amount_paise=c.amount_paise,
        spent_on=c.spent_on,
        category=c.category,
        note=c.note,
        status=c.status,
        submitted_at=timestamp(c.submitted_at),
    )


def scope(user):
    return (
        Claim.employee_id == user.id
        if user.role == "employee"
        else Claim.manager_id == user.id
    )


def permitted(user, cid, db):
    claim = db.scalar(select(Claim).where(scope(user), Claim.id == cid))
    if not claim:
        raise HTTPException(404, "Claim not found.")
    return claim


@app.get("/api/claims")
def claims(user: Actor, db: DB):
    rows = db.execute(
        select(Claim, User.name)
        .join(User, User.id == Claim.employee_id)
        .where(scope(user))
        .order_by(Claim.submitted_at.desc(), Claim.id.desc())
    )
    return [summary(c, name) for c, name in rows]


@app.get("/api/claims/{cid}")
def details(cid: int, user: Actor, db: DB):
    c = permitted(user, cid, db)
    history = db.execute(
        select(Event, User.name)
        .join(User, User.id == Event.actor_id)
        .where(Event.claim_id == cid)
        .order_by(Event.id)
    )
    return {
        **summary(c, db.get(User, c.employee_id).name),
        "events": [
            dict(
                actor=name,
                status=e.status,
                comment=e.comment,
                created=timestamp(e.created),
            )
            for e, name in history
        ],
    }


@app.get("/api/claims/{cid}/receipt")
def photo(cid: int, user: Actor, db: DB):
    return Response(
        content=receipts.read(permitted(user, cid, db).receipt), media_type="image/jpeg"
    )


@app.post("/api/claims")
def submit(db: DB, user: Employee, payload: str = Form(), receipt: UploadFile = File()):
    try:
        data = Expense.model_validate_json(payload)
    except ValueError:
        raise HTTPException(
            422, "Check the merchant, date, category and amount (up to ₹10,00,000)."
        )
    if data.spent_on > now().astimezone(ZoneInfo("Asia/Kolkata")).date():
        raise HTTPException(422, "The expense date cannot be in the future.")
    if user.manager_id is None:
        raise HTTPException(409, "No reviewer assigned. Contact your administrator.")
    image = receipts.normalize(receipt)
    signature = hashlib.sha256(data.model_dump_json().encode() + image).hexdigest()
    row = Claim(
        **data.model_dump(exclude={"draft_id"}),
        draft_id=str(data.draft_id),
        employee_id=user.id,
        manager_id=user.manager_id,
        fingerprint=signature,
        receipt="",
    )
    db.add(row)
    # Reserve the draft before uploading. Concurrent requests serialize on this unique key.
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        old = db.scalar(
            select(Claim).where(
                Claim.employee_id == user.id, Claim.draft_id == str(data.draft_id)
            )
        )
        if not old:
            raise
        if old.fingerprint != signature:
            raise HTTPException(
                409, "This draft was already submitted with different data."
            )
        return summary(old, user.name)
    row.receipt = receipts.save(image)
    db.add(Event(claim_id=row.id, actor_id=user.id, status="submitted"))
    db.commit()
    return summary(row, user.name)


@app.post("/api/claims/{cid}/decision")
def decide(cid: int, decision: Decision, user: Manager, db: DB):
    comment = decision.comment.strip()
    if decision.status == "rejected" and not comment:
        raise HTTPException(422, "Add a reason for rejecting this claim.")
    result = db.execute(
        update(Claim)
        .where(Claim.id == cid, scope(user), Claim.status == "pending")
        .values(status=decision.status)
    )
    if not result.rowcount:
        permitted(user, cid, db)
        raise HTTPException(409, "Another review has already been recorded.")
    db.add(
        Event(claim_id=cid, actor_id=user.id, status=decision.status, comment=comment)
    )
    db.commit()
    return details(cid, user, db)


static = Path(
    os.getenv("WEB_DIST", Path(__file__).resolve().parents[2] / "web" / "dist")
)
if static.is_dir():
    app.mount("/", StaticFiles(directory=static, html=True), name="web")
