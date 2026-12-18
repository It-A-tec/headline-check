"""Request and response shapes for the API."""

import re

from pydantic import BaseModel, ConfigDict, field_validator

_EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s]{2,}$")

# Guest accounts live on a reserved, undeliverable domain (RFC 2606), so no real email collides with them.
GUEST_DOMAIN = "guest.invalid"


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str
    password: str

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        v = v.strip().lower()
        if len(v) > 320 or not _EMAIL.match(v):
            raise ValueError("Enter a valid email address.")
        if v.endswith("@" + GUEST_DOMAIN):
            raise ValueError("Enter a real email address, or use Continue as guest.")
        return v

    @field_validator("password")
    @classmethod
    def _password(cls, v: str) -> str:
        if not 8 <= len(v) <= 128:
            raise ValueError("Password must be 8 to 128 characters.")
        return v


class CheckRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    headline: str

    @field_validator("headline")
    @classmethod
    def _headline(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v.split()) < 3:
            raise ValueError("Enter a full headline (at least 3 words).")
        if len(v) > 300:
            raise ValueError("Headlines can be at most 300 characters.")
        return v


class UserOut(BaseModel):
    id: int
    email: str


class SourceOut(BaseModel):
    name: str
    url: str


class CheckOut(BaseModel):
    verdict: str  # "fake" or "real". No score by design.
    headline: str
    saved: bool
    id: int | None = None
    basis: str  # "fact-check", "web" or "writing": how the verdict was reached
    detail: str  # one plain sentence explaining the basis
    source: SourceOut | None = None  # the fact-check or page the verdict rests on, when there is one


class HistoryItem(BaseModel):
    id: int
    headline: str
    verdict: str
    created_at: str


class HistoryOut(BaseModel):
    items: list[HistoryItem]
    total: int
