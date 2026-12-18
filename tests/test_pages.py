"""Pages, static assets, the CSP, and the model-info endpoint."""

import re

import pytest

from app.config import DEFAULT_PLANET_ASSET_BASE, Settings
from tests.conftest import make_settings

PAGES = ["/", "/login", "/history"]


@pytest.mark.parametrize("path", PAGES)
def test_pages_render(client, path):
    r = client.get(path)
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/html")
    assert r.headers["cache-control"] == "no-cache"
    assert "%%PLANET_ASSET_BASE%%" not in r.text  # placeholder was filled in
    assert f'data-asset-base="{DEFAULT_PLANET_ASSET_BASE}"' in r.text


@pytest.mark.parametrize("path", PAGES)
def test_pages_have_no_inline_script_or_style(client, path):
    """The CSP forbids both, so any inline one would silently break in a browser."""
    html = client.get(path).text
    assert not re.search(r"<script(?![^>]*\bsrc=)[^>]*>", html), "inline <script>"
    assert not re.search(r"<style\b", html), "inline <style>"
    assert not re.search(r"\sstyle=", html), "inline style attribute"
    assert not re.search(r"\son[a-z]+=", html), "inline event handler"


@pytest.mark.parametrize("path", PAGES)
def test_every_local_asset_a_page_references_is_served(client, path):
    html = client.get(path).text
    refs = set(re.findall(r'(?:src|href)="(/assets/[^"]+)"', html))
    assert refs, "page references no assets?"
    for ref in refs:
        r = client.get(ref)
        assert r.status_code == 200, ref


def test_static_asset_types(client):
    assert client.get("/assets/css/main.css").headers["content-type"].startswith("text/css")
    assert "javascript" in client.get("/assets/js/common.js").headers["content-type"]
    assert client.get("/assets/vendor/draco/draco_decoder.wasm").headers["content-type"] == "application/wasm"
    assert client.get("/assets/fonts/inter-latin-wght-normal.woff2").headers["content-type"].startswith("font/")
    assert client.get("/favicon.ico").headers["content-type"] == "image/svg+xml"
    assert client.get("/assets/js/common.js").headers["cache-control"].startswith("public")


def test_unknown_paths_404_and_no_path_traversal(client):
    assert client.get("/nope").status_code == 404
    assert client.get("/assets/../app/main.py").status_code == 404
    assert client.get("/assets/%2e%2e/app/main.py").status_code == 404
    assert client.get("/api/nope").status_code == 404


def test_csp_allows_planet_assets_and_nothing_else_remote(client):
    csp = client.get("/").headers["content-security-policy"]
    origin = "https://api.getlayers.ai"
    assert f"connect-src 'self' {origin}" in csp
    assert f"img-src 'self' data: blob: {origin}" in csp
    assert "worker-src 'self' blob:" in csp and "'wasm-unsafe-eval'" in csp
    assert "'unsafe-inline'" not in csp and "'unsafe-eval'" not in csp
    assert "frame-ancestors 'none'" in csp


def test_empty_asset_base_disables_remote_fetches(make_client):
    c = make_client(planet_asset_base="")
    r = c.get("/")
    assert 'data-asset-base=""' in r.text
    csp = r.headers["content-security-policy"]
    assert "getlayers" not in csp and "connect-src 'self';" in csp


def test_asset_base_is_html_escaped(make_client):
    c = make_client(planet_asset_base='https://cdn.example/a"b')
    assert 'data-asset-base="https://cdn.example/a&quot;b"' in c.get("/").text


def test_asset_base_env_must_be_https(monkeypatch, tmp_path):
    monkeypatch.setenv("SECRET_KEY", "x")
    monkeypatch.setenv("PLANET_ASSET_BASE", "http://insecure.example/assets/")
    assert Settings.from_env().planet_asset_base == ""
    monkeypatch.setenv("PLANET_ASSET_BASE", "https://cdn.example/assets/")
    assert Settings.from_env().planet_asset_base == "https://cdn.example/assets"
    monkeypatch.delenv("PLANET_ASSET_BASE")
    assert Settings.from_env().planet_asset_base == DEFAULT_PLANET_ASSET_BASE


def test_model_info(client):
    r = client.get("/api/model-info")
    assert r.status_code == 200
    d = r.json()
    assert set(d) == {"accuracy", "headlines_total", "fake_recall", "real_recall"}
    assert 0 < d["accuracy"] <= 1 and d["headlines_total"] > 10_000
    assert 0 < d["fake_recall"] <= 1 and 0 < d["real_recall"] <= 1


def test_model_info_404_when_metrics_missing(tmp_path):
    from fastapi.testclient import TestClient

    from app.main import create_app
    from tests.conftest import StubModel

    s = make_settings(tmp_path, model_path=tmp_path / "no-model" / "model.joblib")
    with TestClient(create_app(s, model=StubModel())) as c:
        r = c.get("/api/model-info")
    assert r.status_code == 404 and r.json()["detail"]


def test_home_has_example_chips_and_guest_button(client):
    html = client.get("/").text
    examples = re.findall(r'data-example="([^"]+)"', html)
    assert len(examples) >= 4
    for text in examples:  # each must pass the API's own validation, or the chip would show an error
        assert 3 <= len(text.split()) and len(text) <= 300
        r = client.post("/api/check", json={"headline": text})
        assert r.status_code == 200 and r.json()["verdict"] in {"fake", "real"}
    assert 'id="home-guest"' in html
