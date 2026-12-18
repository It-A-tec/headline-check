import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import ROOT, Settings
from app.main import create_app


class StubModel:
    """Deterministic stand-in so API tests do not depend on the trained model."""

    def predict(self, headline: str):
        if "BREAKING" in headline or "shocking" in headline.lower():
            return "fake", 0.93
        return "real", 0.08


def make_settings(tmp_path: Path, **overrides) -> Settings:
    base = dict(
        database_path=tmp_path / "test.db",
        model_path=ROOT / "ml" / "model.joblib",
        frontend_dir=ROOT / "frontend",
        secret_key="test-secret-key",
        check_rate_per_min=1000,
        auth_rate_per_min=1000,
    )
    base.update(overrides)
    return Settings(**base)


@pytest.fixture
def settings(tmp_path):
    return make_settings(tmp_path)


@pytest.fixture
def client(settings):
    with TestClient(create_app(settings, model=StubModel())) as c:
        yield c


@pytest.fixture
def make_client(tmp_path):
    """Build extra clients (e.g. a second user, or custom limits) against a fresh database."""
    opened = []

    def factory(model="stub", **overrides):
        s = make_settings(tmp_path / f"c{len(opened)}", **overrides)
        s.database_path.parent.mkdir(parents=True, exist_ok=True)
        # model="stub" -> StubModel, model=None -> no model loaded (503 path)
        c = TestClient(create_app(s, model=StubModel() if model == "stub" else model))
        c.__enter__()
        opened.append(c)
        return c

    yield factory
    for c in opened:
        c.__exit__(None, None, None)


@pytest.fixture
def db_path(settings):
    return settings.database_path


def raw_db(path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(str(path))
    conn.row_factory = sqlite3.Row
    return conn


def register(client, email="reader@example.com", password="correct horse battery"):
    return client.post("/api/auth/register", json={"email": email, "password": password})
