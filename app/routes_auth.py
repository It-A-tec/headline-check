"""Register, log in, log out, and who-am-I."""

import secrets
import sqlite3
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from app.db import utcnow
from app.deps import SESSION_COOKIE, current_user, get_db, limit
from app.schemas import GUEST_DOMAIN, Credentials, UserOut
from app.security import (
    DUMMY_HASH,
    hash_password,
    hash_token,
    new_session_token,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])

GUEST_KEEP_DAYS = 30  # guest accounts (and their history) are deleted after this long


def _start_session(request: Request, response: Response, db: sqlite3.Connection, user_id: int) -> None:
    settings = request.app.state.settings
    token = new_session_token()
    expires = datetime.now(timezone.utc) + timedelta(days=settings.session_days)
    db.execute("DELETE FROM sessions WHERE expires_at <= ?", (utcnow(),))  # tidy expired rows
    db.execute(
        "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
        (
            hash_token(token, settings.secret_key),
            user_id,
            utcnow(),
            expires.strftime("%Y-%m-%dT%H:%M:%S.%fZ"),
        ),
    )
    db.commit()
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=settings.session_days * 86400,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


@router.post("/register", status_code=201, response_model=UserOut, dependencies=[Depends(limit("auth", "auth_rate_per_min"))])
def register(body: Credentials, request: Request, response: Response, db: sqlite3.Connection = Depends(get_db)):
    password_hash = hash_password(body.password)
    try:
        cur = db.execute(
            "INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, ?)",
            (body.email, password_hash, utcnow()),
        )
        db.commit()
    except sqlite3.IntegrityError:
        raise HTTPException(status_code=409, detail="That email is already registered. Try logging in.")
    _start_session(request, response, db, cur.lastrowid)
    return UserOut(id=cur.lastrowid, email=body.email)


@router.post("/guest", status_code=201, response_model=UserOut, dependencies=[Depends(limit("auth", "auth_rate_per_min"))])
def guest(request: Request, response: Response, db: sqlite3.Connection = Depends(get_db)):
    """One-click account with no email or password, for trying the app. Each guest gets a private history."""
    cutoff = (datetime.now(timezone.utc) - timedelta(days=GUEST_KEEP_DAYS)).strftime("%Y-%m-%dT%H:%M:%S.%fZ")
    db.execute("DELETE FROM users WHERE email LIKE ? AND created_at < ?", (f"guest-%@{GUEST_DOMAIN}", cutoff))
    email = f"guest-{secrets.token_hex(6)}@{GUEST_DOMAIN}"
    cur = db.execute(
        "INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, ?)",
        (email, hash_password(secrets.token_urlsafe(24)), utcnow()),  # password is never shown or reused
    )
    db.commit()
    _start_session(request, response, db, cur.lastrowid)
    return UserOut(id=cur.lastrowid, email=email)


@router.post("/login", response_model=UserOut, dependencies=[Depends(limit("auth", "auth_rate_per_min"))])
def login(body: Credentials, request: Request, response: Response, db: sqlite3.Connection = Depends(get_db)):
    row = db.execute("SELECT id, email, password_hash FROM users WHERE email = ?", (body.email,)).fetchone()
    # Always run one scrypt verification so timing does not reveal whether the email exists.
    ok = verify_password(body.password, row["password_hash"] if row else DUMMY_HASH)
    if row is None or not ok:
        raise HTTPException(status_code=401, detail="Wrong email or password.")
    _start_session(request, response, db, row["id"])
    return UserOut(id=row["id"], email=row["email"])


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: sqlite3.Connection = Depends(get_db)):
    token = request.cookies.get(SESSION_COOKIE)
    if token and len(token) <= 200:
        db.execute(
            "DELETE FROM sessions WHERE token_hash = ?",
            (hash_token(token, request.app.state.settings.secret_key),),
        )
        db.commit()
    response.delete_cookie(SESSION_COOKIE, path="/")
    response.status_code = 204
    return response


@router.get("/me")
def me(user: sqlite3.Row | None = Depends(current_user)):
    """Always 200: the page asks this on load to decide what to show."""
    return {"user": {"id": user["id"], "email": user["email"]} if user else None}
