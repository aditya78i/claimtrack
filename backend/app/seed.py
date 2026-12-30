"""Generate fictitious accounts and synthetic receipts for local demonstrations."""

import os
from datetime import timedelta
from io import BytesIO
from uuid import uuid4

from PIL import Image, ImageDraw, ImageFont
from sqlalchemy import select
from sqlalchemy.orm import Session

from .auth import hasher
from .db import Claim, Event, User, engine, now
from .receipts import save


def sample(merchant, day, amount):
    im = Image.new("RGB", (750, 745), "#fffcf4")
    pen = ImageDraw.Draw(im)

    def write(y, text, size, align="ma"):
        pen.text(
            (375 if align == "ma" else 54, y),
            text,
            font=ImageFont.truetype("DejaVuSans.ttf", size),
            fill="#1c262a",
            anchor=align,
        )

    write(55, merchant, 38)
    write(119, "SAMPLE RECEIPT", 26)
    write(208, "Date   " + day.isoformat(), 32, "la")
    write(270, "Bengaluru, India", 28, "la")
    pen.line((54, 338, 696, 338), "#888", width=2)
    write(382, f"Total  INR {amount / 100:.2f}", 44, "la")
    pen.line((54, 484, 696, 484), "#888", width=2)
    write(532, "Paid by card", 28)
    write(630, "DEMO ONLY", 22)
    out = BytesIO()
    im.save(out, format="JPEG", quality=92)
    return out.getvalue()


def seed():
    password = os.environ.get("DEMO_PASSWORD", "")
    if len(password) < 12:
        raise RuntimeError(
            "Set DEMO_PASSWORD to 12 or more characters for local demo mode."
        )
    with Session(engine) as db:
        if db.scalar(select(User.id).limit(1)):
            return
        hashed = hasher.hash(password)

        def account(name, alias, manager=None):
            u = User(
                email=alias + "@claimtrack.test",
                name=name,
                password=hashed,
                role="employee" if manager else "manager",
                manager_id=manager,
            )
            db.add(u)
            db.flush()
            return u

        manager = account("Maya Shah", "manager")
        people = [
            account("Arjun Rao", "employee", manager.id),
            account("Isha Roy", "isha", manager.id),
            account("Neel Kapoor", "neel", manager.id),
        ]
        examples = [
            ("IndiGo", "Travel", 648000, "Client visit to Mumbai", "pending"),
            ("Paper & Co.", "Office", 125000, "Supplies for onboarding", "pending"),
            ("The Green Table", "Meals", 185050, "Team lunch", "approved"),
            ("Urban Cabs", "Travel", 76200, "Airport transfer", "pending"),
            ("Cedar Suites", "Lodging", 420000, "Conference stay", "approved"),
            ("Bean House", "Meals", 49000, "Customer meeting", "rejected"),
            ("Metro Rail", "Travel", 8500, "Site visit", "approved"),
            ("Tech Corner", "Office", 279900, "USB-C adapter", "pending"),
            ("City Kitchen", "Meals", 145000, "Team workshop", "pending"),
        ]
        for i, (merchant, category, paise, note, status) in enumerate(examples):
            person = people[i % 3]
            dt = now() - timedelta(hours=i * 19 + 2)
            claim = Claim(
                merchant=merchant,
                category=category,
                amount_paise=paise,
                spent_on=dt.date(),
                draft_id=str(uuid4()),
                fingerprint="demo",
                note=note,
                receipt=save(sample(merchant, dt.date(), paise)),
                employee_id=person.id,
                manager_id=manager.id,
                status=status,
                submitted_at=dt,
            )
            db.add(claim)
            db.flush()
            db.add(
                Event(
                    actor_id=person.id,
                    claim_id=claim.id,
                    status="submitted",
                    created=dt,
                )
            )
            if status != "pending":
                db.add(
                    Event(
                        actor_id=manager.id,
                        claim_id=claim.id,
                        status=status,
                        comment="Please add the attendee list."
                        if status == "rejected"
                        else "",
                        created=dt + timedelta(hours=1),
                    )
                )
        db.commit()
