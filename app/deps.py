"""Shared request dependencies: database connection, current user, rate limits."""

import sqlite3
from datetime import datetime, timezone
from typing import Iterator

from fastapi import Depends, HTTPException, Request

from app.db import connect, utcnow
from app.security import hash_token

SESSION_COOKIE = "hc_session"


def get_db(request: Request) -> Iterator[sqlite3.Connection]:
    conn = connect(request.app.state.settings.database_path)
    try:
        yield conn
    finally:
        conn.close()


def client_ip(request: Request) -> str:
    if request.app.state.settings.trust_proxy_headers:
        forwarded = request.headers.get("x-forwarded-for", "")
        if forwarded:
            return forwarded.split(",")[0].strip()[:64]
    return request.client.host if request.client else "unknown"


def current_user(request: Request, db: sqlite3.Connection = Depends(get_db)) -> sqlite3.Row | None:
    token = request.cookies.get(SESSION_COOKIE)
    if not token or len(token) > 200:
        return None
    row = db.execute(
        """SELECT u.id, u.email, s.expires_at
           FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = ?""",
        (hash_token(token, request.app.state.settings.secret_key),),
    ).fetchone()
    if row is None:
        return None
    expires = datetime.strptime(row["expires_at"], "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=timezone.utc)
    if expires <= datetime.now(timezone.utc):
        return None
    return row


def require_user(user: sqlite3.Row | None = Depends(current_user)) -> sqlite3.Row:
    if user is None:
        raise HTTPException(status_code=401, detail="Please log in first.")
    return user


def limit(bucket: str, per_min_attr: str):
    """Build a dependency that rate-limits by client address."""

    def dependency(request: Request) -> None:
        settings = request.app.state.settings
        allowed = request.app.state.limiter.allow(
            bucket, client_ip(request), getattr(settings, per_min_attr)
        )
        if not allowed:
            raise HTTPException(
                status_code=429,
                detail="Too many requests. Please wait a minute and try again.",
                headers={"Retry-After": "60"},
            )

    return dependency


__all__ = ["get_db", "current_user", "require_user", "limit", "client_ip", "SESSION_COOKIE", "utcnow"]
