"""Limits on chat messages and staff password guesses."""
from fastapi.testclient import TestClient

from app import auth, limits
from app.main import app
from tests.conftest import STAFF

client = TestClient(app)
client.cookies.set(auth.COOKIE, auth.make_token(1))
MESSAGE = {"message": "hello"}


def test_a_visitor_cannot_flood_the_chat(db, monkeypatch):
    calls = []
    monkeypatch.setattr("app.main.ask", lambda *args: calls.append(args) or "hi")

    codes = [client.post("/chat", json=MESSAGE).status_code for _ in range(7)]

    assert codes == [200] * 5 + [429] * 2
    assert len(calls) == 5  # blocked messages never reach the AI


def test_the_whole_site_has_a_daily_limit():
    allowed = sum(limits.allow_chat(f"visitor-{number}") for number in range(250))
    assert allowed == 200


def test_password_guessing_is_blocked():
    for _ in range(5):
        assert client.get("/admin/refunds", headers={"X-Admin-Token": "guess"}).status_code == 401
    # Even the right password now has to wait, so guessing on gets nowhere.
    assert client.get("/admin/refunds", headers=STAFF).status_code == 429
