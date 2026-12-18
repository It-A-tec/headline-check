"""Headline check: FastAPI app factory, middleware and page routes."""

import html
import json
import logging
from contextlib import asynccontextmanager
from urllib.parse import urlparse

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app import model as model_service
from app.config import Settings
from app.db import init_db
from app.routes_auth import router as auth_router
from app.routes_check import router as check_router
from app.security import RateLimiter
from app.verify import Verifier

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("headline-check")

MAX_BODY_BYTES = 10_000
UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}

def build_csp(asset_origin: str) -> str:
    """Strict policy. The planet scene needs: wasm + blob workers (Draco decoder),
    blob images (decoded textures) and, if configured, the remote planet asset host."""
    extra = f" {asset_origin}" if asset_origin else ""
    return (
        "default-src 'self'; "
        f"img-src 'self' data: blob:{extra}; "
        "style-src 'self'; "
        "script-src 'self' 'wasm-unsafe-eval'; "
        "worker-src 'self' blob:; "
        f"connect-src 'self'{extra}; "
        "font-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    )


def _friendly_validation_message(exc: RequestValidationError) -> str:
    err = exc.errors()[0]
    msg = str(err.get("msg", "Invalid input")).removeprefix("Value error, ")
    field = [p for p in err.get("loc", ()) if p not in ("body", "query")]
    if err.get("type") == "missing" and field:
        return f"Missing field: {field[-1]}."
    if err.get("type") == "extra_forbidden":
        return "Unexpected field in request."
    if err.get("type") in {"json_invalid", "model_attributes_type"}:
        return "The request body must be valid JSON."
    return msg if msg.endswith((".", "?", "!")) else msg + "."


def create_app(settings: Settings | None = None, model=..., http_client=None) -> FastAPI:
    """Build the app. Tests pass their own settings and a stand-in model."""
    settings = settings or Settings.from_env()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        init_db(settings.database_path)
        app.state.model = model_service.try_load(settings.model_path) if model is ... else model
        app.state.verifier = Verifier(settings, app.state.model, http=http_client, limiter=app.state.limiter)
        yield
        app.state.verifier.close()

    app = FastAPI(title="Headline check", version="1.0.0", lifespan=lifespan, docs_url=None, redoc_url=None)
    app.state.settings = settings
    csp = build_csp(settings.planet_asset_origin)
    app.state.limiter = RateLimiter()
    app.state.model = None
    app.state.verifier = None

    @app.exception_handler(RequestValidationError)
    async def validation_handler(_: Request, exc: RequestValidationError):
        return JSONResponse(status_code=422, content={"detail": _friendly_validation_message(exc)})

    @app.middleware("http")
    async def guard_and_headers(request: Request, call_next):
        if request.method in UNSAFE_METHODS and request.url.path.startswith("/api/"):
            # Reject requests that come from another website's page.
            origin = request.headers.get("origin")
            if origin:
                host = request.headers.get("host", "")
                if settings.trust_proxy_headers and request.headers.get("x-forwarded-host"):
                    host = request.headers["x-forwarded-host"].split(",")[0].strip()
                if urlparse(origin).netloc != host and origin not in settings.allowed_origins:
                    return JSONResponse(status_code=403, content={"detail": "Cross-site request blocked."})
            if int(request.headers.get("content-length") or 0) > MAX_BODY_BYTES:
                return JSONResponse(status_code=413, content={"detail": "Request is too large."})
            ctype = request.headers.get("content-type", "")
            has_body = request.headers.get("content-length", "0") != "0" or "transfer-encoding" in request.headers
            if has_body and not ctype.startswith("application/json"):
                return JSONResponse(status_code=415, content={"detail": "Send JSON (Content-Type: application/json)."})

        response = await call_next(request)
        response.headers["Content-Security-Policy"] = csp
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "same-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        path = request.url.path
        if path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        elif path.startswith("/assets/"):
            response.headers["Cache-Control"] = "public, max-age=300"
        else:
            response.headers["Cache-Control"] = "no-cache"
        return response

    @app.get("/api/health")
    def health():
        v = app.state.verifier
        return {
            "status": "ok",
            "model_loaded": app.state.model is not None,
            "verification": {"fact_check": bool(v and v.has_factcheck), "web": bool(v and v.has_web)},
        }

    @app.get("/api/model-info")
    def model_info():
        """Scores from the last training run, so the page never shows made-up numbers."""
        path = settings.model_path.parent / "metrics.json"
        try:
            m = json.loads(path.read_text(encoding="utf-8"))
            return {
                "accuracy": m["accuracy"],
                "headlines_total": m["headlines_total"],
                "fake_recall": m["per_class"]["fake"]["recall"],
                "real_recall": m["per_class"]["real"]["recall"],
            }
        except (OSError, ValueError, KeyError):
            raise HTTPException(status_code=404, detail="Model details are not available.")

    app.include_router(auth_router)
    app.include_router(check_router)

    frontend = settings.frontend_dir
    asset_base = html.escape(settings.planet_asset_base, quote=True)

    def page(name: str):
        def handler():
            text = (frontend / name).read_text(encoding="utf-8")
            return HTMLResponse(text.replace("%%PLANET_ASSET_BASE%%", asset_base))

        return handler

    def favicon():
        return FileResponse(frontend / "assets" / "favicon.svg", media_type="image/svg+xml")

    app.add_api_route("/", page("index.html"), methods=["GET"], include_in_schema=False)
    app.add_api_route("/login", page("login.html"), methods=["GET"], include_in_schema=False)
    app.add_api_route("/history", page("history.html"), methods=["GET"], include_in_schema=False)
    app.add_api_route("/favicon.ico", favicon, methods=["GET"], include_in_schema=False)
    app.mount("/assets", StaticFiles(directory=frontend / "assets", check_dir=False), name="assets")

    return app


app = create_app()
