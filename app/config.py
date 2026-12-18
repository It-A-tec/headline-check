"""Runtime settings, read from environment variables (and an optional .env file)."""

import logging
import os
import secrets
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlparse

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
log = logging.getLogger("headline-check")

DEFAULT_PLANET_ASSET_BASE = "https://api.getlayers.ai/storage/v1/object/public/public/assets/ascend-d9857ad1f2"


def _asset_base() -> str:
    raw = os.getenv("PLANET_ASSET_BASE")
    if raw is None:
        return DEFAULT_PLANET_ASSET_BASE
    raw = raw.strip().rstrip("/")
    if raw and not (raw.startswith("https://") and urlparse(raw).netloc):
        log.warning("PLANET_ASSET_BASE must be an https:// URL (or empty); ignoring %r.", raw)
        return ""
    return raw


def _bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except ValueError:
        return default


@dataclass
class Settings:
    database_path: Path = ROOT / "data" / "headline_check.db"
    model_path: Path = ROOT / "ml" / "model.joblib"
    frontend_dir: Path = ROOT / "frontend"
    # Mixed into session-token hashes. Set a long random value in production.
    secret_key: str = ""
    session_days: int = 14
    # Send the session cookie only over HTTPS. Turn on for any public deployment.
    cookie_secure: bool = False
    # Extra browser origins allowed to call the API (comma separated). Same-origin is always allowed.
    allowed_origins: list[str] = field(default_factory=list)
    # Requests per minute per client address.
    check_rate_per_min: int = 30
    auth_rate_per_min: int = 10
    # Read X-Forwarded-For for the client address. Only enable behind a proxy you control.
    trust_proxy_headers: bool = False
    # Where the planet model and textures are fetched from (https URL, no trailing slash).
    # Empty means "do not fetch anything": the page draws a simple built-in planet instead.
    planet_asset_base: str = DEFAULT_PLANET_ASSET_BASE
    # Verification layers (all optional). With no keys the app answers from the writing-style model only.
    factcheck_api_key: str = ""  # Google Fact Check Tools API (free)
    anthropic_api_key: str = ""  # Claude with web search (paid, so it is capped below)
    anthropic_model: str = "claude-sonnet-5-5"
    llm_rate_per_min: int = 6  # web checks per visitor per minute
    llm_daily_limit: int = 100  # web checks per day across everyone; 0 means no limit

    @property
    def planet_asset_origin(self) -> str:
        """scheme://host of the planet assets, for the Content-Security-Policy."""
        parsed = urlparse(self.planet_asset_base)
        return f"{parsed.scheme}://{parsed.netloc}" if parsed.scheme and parsed.netloc else ""

    @classmethod
    def from_env(cls) -> "Settings":
        load_dotenv(ROOT / ".env")
        secret = os.getenv("SECRET_KEY", "").strip()
        if not secret:
            secret = secrets.token_urlsafe(48)
            log.warning(
                "SECRET_KEY is not set; using a temporary one. "
                "Everyone will be logged out whenever the server restarts."
            )
        origins = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()]
        return cls(
            database_path=Path(os.getenv("DATABASE_PATH", str(ROOT / "data" / "headline_check.db"))),
            model_path=Path(os.getenv("MODEL_PATH", str(ROOT / "ml" / "model.joblib"))),
            secret_key=secret,
            session_days=_int("SESSION_DAYS", 14),
            cookie_secure=_bool("COOKIE_SECURE", False),
            allowed_origins=origins,
            check_rate_per_min=_int("CHECK_RATE_PER_MIN", 30),
            auth_rate_per_min=_int("AUTH_RATE_PER_MIN", 10),
            trust_proxy_headers=_bool("TRUST_PROXY_HEADERS", False),
            planet_asset_base=_asset_base(),
            factcheck_api_key=os.getenv("FACTCHECK_API_KEY", "").strip(),
            anthropic_api_key=os.getenv("ANTHROPIC_API_KEY", "").strip(),
            anthropic_model=os.getenv("ANTHROPIC_MODEL", "").strip() or "claude-sonnet-5-5",
            llm_rate_per_min=_int("LLM_RATE_PER_MIN", 6),
            llm_daily_limit=_int("LLM_DAILY_LIMIT", 100),
        )
