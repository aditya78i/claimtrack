import hashlib
import os
import secrets
from datetime import timedelta

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .db import LoginSession, User, database, now

hasher = PasswordHasher()
missing = hasher.hash(secrets.token_urlsafe(24))


class Credentials(BaseModel):
    email: str = Field(min_length=1, max_length=200)
    password: str = Field(min_length=1, max_length=256)


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def token_for(request):
    header = request.headers.get("authorization", "")
    return (
        header[7:]
        if header.startswith("Bearer ")
        else request.cookies.get("ct_session", "")
    )


def current(request: Request, db: Session = Depends(database)):
    user = db.scalar(
        select(User)
        .join(LoginSession)
        .where(
            LoginSession.digest == digest(token_for(request)),
            LoginSession.expires > now(),
        )
    )
    if not user:
        raise HTTPException(401, "Please sign in again.")
    return user


def role(expected):
    def check(user: User = Depends(current)):
        if user.role != expected:
            raise HTTPException(403, "Your account cannot do that.")
        return user

    return check


def profile(user):
    return dict(id=user.id, name=user.name, email=user.email, role=user.role)


def sign_in(payload, db, response: Response, mobile=False):
    user = db.scalar(select(User).where(User.email == payload.email.strip().lower()))
    try:
        hasher.verify(user.password if user else missing, payload.password)
    except VerifyMismatchError:
        raise HTTPException(401, "Incorrect email or password.")
    if user is None:
        raise HTTPException(401, "Incorrect email or password.")
    token = secrets.token_urlsafe(32)
    db.execute(delete(LoginSession).where(LoginSession.expires < now()))
    db.add(
        LoginSession(
            digest=digest(token), user_id=user.id, expires=now() + timedelta(hours=12)
        )
    )
    db.commit()
    if mobile:
        return {"token": token, "user": profile(user)}
    response.set_cookie(
        "ct_session",
        token,
        httponly=True,
        samesite="strict",
        max_age=43200,
        secure=os.getenv("COOKIE_SECURE", "false").lower() == "true",
    )
    return profile(user)
