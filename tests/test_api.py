import pytest

from tests.conftest import raw_db, register

HEADLINE = "City council approves new budget for road repairs"
FAKE_HEADLINE = "BREAKING: Government hiding miracle cure from everyone"


# ---------- health ----------

def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "model_loaded": True, "verification": {"fact_check": False, "web": False}}


# ---------- /api/check ----------

def test_check_anonymous_returns_plain_verdict_and_saves_nothing(client, db_path):
    r = client.post("/api/check", json={"headline": FAKE_HEADLINE})
    assert r.status_code == 200
    body = r.json()
    assert body["verdict"] == "fake"
    assert body["saved"] is False
    # Plain answer only: no score, probability or confidence anywhere.
    assert body["basis"] == "writing" and body["source"] is None
    assert set(body) == {"verdict", "headline", "saved", "id", "basis", "detail", "source"}
    with raw_db(db_path) as conn:
        assert conn.execute("SELECT COUNT(*) FROM checks").fetchone()[0] == 0


def test_check_real_verdict(client):
    assert client.post("/api/check", json={"headline": HEADLINE}).json()["verdict"] == "real"


def test_check_collapses_whitespace(client):
    r = client.post("/api/check", json={"headline": "  City   council \n approves budget  "})
    assert r.json()["headline"] == "City council approves budget"


@pytest.mark.parametrize(
    "payload",
    [
        {"headline": ""},
        {"headline": "   "},
        {"headline": "Two words"},
        {"headline": "x " * 200},  # over 300 chars
        {},
        {"headline": 123},
        {"headline": HEADLINE, "extra": "nope"},
    ],
)
def test_check_rejects_bad_input(client, payload):
    r = client.post("/api/check", json=payload)
    assert r.status_code == 422
    assert isinstance(r.json()["detail"], str) and r.json()["detail"]


def test_check_rejects_non_json_content_type(client):
    r = client.post("/api/check", content="headline=hello there friend", headers={"content-type": "text/plain"})
    assert r.status_code == 415


def test_check_rejects_invalid_json(client):
    r = client.post("/api/check", content="{not json", headers={"content-type": "application/json"})
    assert r.status_code == 422


def test_check_rejects_huge_body(client):
    r = client.post("/api/check", json={"headline": "word " * 5000})
    assert r.status_code == 413


def test_check_503_when_model_missing(make_client):
    c = make_client(model=None)
    assert c.get("/api/health").json()["model_loaded"] is False
    r = c.post("/api/check", json={"headline": HEADLINE})
    assert r.status_code == 503


# ---------- auth ----------

def test_register_sets_secure_cookie_and_logs_in(client):
    r = register(client)
    assert r.status_code == 201
    assert r.json()["email"] == "reader@example.com"
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie
    assert client.get("/api/auth/me").json()["user"]["email"] == "reader@example.com"


def test_register_email_is_case_insensitive_and_unique(client):
    assert register(client, "Reader@Example.com").status_code == 201
    r = register(client, "reader@example.COM")
    assert r.status_code == 409


@pytest.mark.parametrize("email", ["", "plain", "a@b", "a b@c.com", "@x.com"])
def test_register_rejects_bad_email(client, email):
    assert register(client, email).status_code == 422


@pytest.mark.parametrize("password", ["short", "x" * 129, ""])
def test_register_rejects_bad_password(client, password):
    assert register(client, password=password).status_code == 422


def test_password_and_token_are_not_stored_in_plaintext(client, db_path):
    r = register(client, password="my very secret pass")
    token = r.cookies.get("hc_session")
    with raw_db(db_path) as conn:
        stored = conn.execute("SELECT password_hash FROM users").fetchone()[0]
        assert stored.startswith("scrypt$") and "my very secret pass" not in stored
        hashes = [row[0] for row in conn.execute("SELECT token_hash FROM sessions")]
    assert token and token not in hashes and len(hashes) == 1


def test_login_success_and_failures(client):
    register(client)
    client.post("/api/auth/logout")
    assert client.get("/api/auth/me").json()["user"] is None

    wrong = client.post("/api/auth/login", json={"email": "reader@example.com", "password": "not the password"})
    unknown = client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "not the password"})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()  # same message: does not reveal which emails exist

    ok = client.post("/api/auth/login", json={"email": "READER@example.com", "password": "correct horse battery"})
    assert ok.status_code == 200
    assert client.get("/api/auth/me").json()["user"]["email"] == "reader@example.com"


def test_logout_ends_session_server_side(client, db_path):
    register(client)
    token = client.cookies.get("hc_session")
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/auth/me").json()["user"] is None
    # Replaying the old cookie must not work either.
    client.cookies.set("hc_session", token)
    assert client.get("/api/auth/me").json()["user"] is None
    with raw_db(db_path) as conn:
        assert conn.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 0


def test_expired_session_is_rejected(client, db_path):
    register(client)
    with raw_db(db_path) as conn:
        conn.execute("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000000Z'")
        conn.commit()
    assert client.get("/api/auth/me").json()["user"] is None
    assert client.get("/api/history").status_code == 401


def test_garbage_cookie_is_ignored(client):
    client.cookies.set("hc_session", "x" * 500)
    assert client.get("/api/auth/me").json()["user"] is None
    client.cookies.set("hc_session", "not-a-real-token")
    assert client.get("/api/auth/me").json()["user"] is None


# ---------- history ----------

def test_history_requires_login(client):
    assert client.get("/api/history").status_code == 401
    assert client.delete("/api/history/1").status_code == 401
    assert client.delete("/api/history").status_code == 401


def test_logged_in_checks_are_saved_and_listed_newest_first(client):
    register(client)
    a = client.post("/api/check", json={"headline": HEADLINE}).json()
    b = client.post("/api/check", json={"headline": FAKE_HEADLINE}).json()
    assert a["saved"] is True and b["saved"] is True and a["id"] != b["id"]

    h = client.get("/api/history").json()
    assert h["total"] == 2
    assert [i["headline"] for i in h["items"]] == [FAKE_HEADLINE, HEADLINE]
    assert [i["verdict"] for i in h["items"]] == ["fake", "real"]
    assert set(h["items"][0]) == {"id", "headline", "verdict", "created_at"}  # no score exposed


def test_history_pagination_and_validation(client):
    register(client)
    for i in range(5):
        client.post("/api/check", json={"headline": f"{HEADLINE} number {i}"})
    page1 = client.get("/api/history?limit=2&offset=0").json()
    page2 = client.get("/api/history?limit=2&offset=2").json()
    page3 = client.get("/api/history?limit=2&offset=4").json()
    assert page1["total"] == 5
    assert [len(p["items"]) for p in (page1, page2, page3)] == [2, 2, 1]
    ids = [i["id"] for p in (page1, page2, page3) for i in p["items"]]
    assert len(set(ids)) == 5 and ids == sorted(ids, reverse=True)
    assert client.get("/api/history?limit=0").status_code == 422
    assert client.get("/api/history?limit=101").status_code == 422
    assert client.get("/api/history?offset=-1").status_code == 422


def test_users_cannot_see_or_delete_each_others_history(make_client, tmp_path):
    # Two users must share one database, so build them from one app.
    from fastapi.testclient import TestClient

    from app.main import create_app
    from tests.conftest import StubModel, make_settings

    app = create_app(make_settings(tmp_path / "shared"), model=StubModel())
    with TestClient(app) as alice, TestClient(app) as bob:
        register(alice, "alice@example.com")
        register(bob, "bob@example.com")
        a_id = alice.post("/api/check", json={"headline": HEADLINE}).json()["id"]

        assert bob.get("/api/history").json() == {"items": [], "total": 0}
        assert bob.delete(f"/api/history/{a_id}").status_code == 404
        bob.delete("/api/history")  # clearing Bob's own history must not touch Alice's
        assert alice.get("/api/history").json()["total"] == 1


def test_delete_one_and_clear_all(client):
    register(client)
    first = client.post("/api/check", json={"headline": HEADLINE}).json()["id"]
    client.post("/api/check", json={"headline": FAKE_HEADLINE})
    assert client.delete(f"/api/history/{first}").status_code == 204
    assert client.delete(f"/api/history/{first}").status_code == 404
    assert client.get("/api/history").json()["total"] == 1
    assert client.delete("/api/history").status_code == 204
    assert client.get("/api/history").json()["total"] == 0


def test_sql_metacharacters_are_stored_literally(client, db_path):
    register(client)
    nasty = "'; DROP TABLE checks; -- but this is still a headline"
    assert client.post("/api/check", json={"headline": nasty}).status_code == 200
    assert client.get("/api/history").json()["items"][0]["headline"] == nasty
    with raw_db(db_path) as conn:
        assert conn.execute("SELECT COUNT(*) FROM checks").fetchone()[0] == 1


def test_html_in_headline_is_returned_as_plain_text(client):
    register(client)
    payload = "<script>alert(1)</script> breaking story about nothing"
    r = client.post("/api/check", json={"headline": payload})
    assert r.json()["headline"] == payload  # stored as text; the frontend renders it with textContent


# ---------- protections ----------

def test_cross_site_origin_is_blocked_but_same_origin_allowed(client):
    blocked = client.post("/api/check", json={"headline": HEADLINE}, headers={"origin": "https://evil.example"})
    assert blocked.status_code == 403
    allowed = client.post("/api/check", json={"headline": HEADLINE}, headers={"origin": "http://testserver"})
    assert allowed.status_code == 200


def test_allowed_origins_setting_is_honoured(make_client):
    c = make_client(allowed_origins=["https://friend.example"])
    r = c.post("/api/check", json={"headline": HEADLINE}, headers={"origin": "https://friend.example"})
    assert r.status_code == 200


def test_rate_limits(make_client):
    c = make_client(check_rate_per_min=3, auth_rate_per_min=2)
    codes = [c.post("/api/check", json={"headline": HEADLINE}).status_code for _ in range(5)]
    assert codes == [200, 200, 200, 429, 429]
    assert c.post("/api/check", json={"headline": HEADLINE}).headers["retry-after"] == "60"

    auth = [register(c, f"u{i}@example.com").status_code for i in range(4)]
    assert auth == [201, 201, 429, 429]


def test_security_headers_present(client):
    r = client.get("/api/health")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    assert "script-src 'self'" in r.headers["content-security-policy"]
    assert r.headers["cache-control"] == "no-store"


# ---------- guest login (one click, for judges and first-time visitors) ----------

def test_guest_login_creates_a_working_private_account(client, db_path):
    r = client.post("/api/auth/guest")
    assert r.status_code == 201
    assert r.json()["email"].startswith("guest-") and r.json()["email"].endswith("@guest.invalid")
    assert "httponly" in r.headers["set-cookie"].lower()
    assert client.get("/api/auth/me").json()["user"]["email"] == r.json()["email"]
    assert client.post("/api/check", json={"headline": HEADLINE}).json()["saved"] is True
    assert client.get("/api/history").json()["total"] == 1
    with raw_db(db_path) as conn:
        stored = conn.execute("SELECT password_hash FROM users").fetchone()[0]
    assert stored.startswith("scrypt$")


def test_each_guest_is_isolated(tmp_path):
    from fastapi.testclient import TestClient

    from app.main import create_app
    from tests.conftest import StubModel, make_settings

    app = create_app(make_settings(tmp_path / "guests"), model=StubModel())
    with TestClient(app) as a, TestClient(app) as b:
        ea = a.post("/api/auth/guest").json()["email"]
        eb = b.post("/api/auth/guest").json()["email"]
        assert ea != eb
        a.post("/api/check", json={"headline": HEADLINE})
        assert b.get("/api/history").json()["total"] == 0


def test_guest_domain_cannot_be_registered_or_logged_into(client):
    assert register(client, "guest-abc123@guest.invalid").status_code == 422
    r = client.post("/api/auth/login", json={"email": "guest-abc123@guest.invalid", "password": "whatever long"})
    assert r.status_code == 422


def test_old_guest_accounts_and_their_history_are_cleaned_up(client, db_path):
    client.post("/api/auth/guest")
    client.post("/api/check", json={"headline": HEADLINE})
    with raw_db(db_path) as conn:
        conn.execute("UPDATE users SET created_at = '2000-01-01T00:00:00.000000Z'")
        conn.commit()
    client.post("/api/auth/logout")
    client.post("/api/auth/guest")  # creating a new guest sweeps the expired one
    with raw_db(db_path) as conn:
        conn.execute("PRAGMA foreign_keys = ON")
        assert conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 1
        assert conn.execute("SELECT COUNT(*) FROM checks").fetchone()[0] == 0


def test_real_accounts_are_never_swept(client, db_path):
    register(client)
    with raw_db(db_path) as conn:
        conn.execute("UPDATE users SET created_at = '2000-01-01T00:00:00.000000Z'")
        conn.commit()
    client.post("/api/auth/logout")
    client.post("/api/auth/guest")
    with raw_db(db_path) as conn:
        assert conn.execute("SELECT COUNT(*) FROM users WHERE email = 'reader@example.com'").fetchone()[0] == 1
