"""A carelessly pasted AI key still works, and failures never reveal it."""
import groq
import httpx
import pytest
from fastapi.testclient import TestClient

from app import auth
from app.ai_key import MissingKey, clean_key, groq_key
from app.main import app


@pytest.mark.parametrize("pasted", [
    "gsk_abc123 ", "gsk_abc123\n", ' "gsk_abc123" ', "gsk_abc\n123",
    "\u200bgsk_abc123\u00a0", "GROQ_API_KEY=gsk_abc123", "Bearer gsk_abc123",
])
def test_pasting_mistakes_are_removed(pasted):
    assert clean_key(pasted) == "gsk_abc123"


def test_a_missing_key_is_reported(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "  ")
    with pytest.raises(MissingKey):
        groq_key()


def test_a_connection_failure_does_not_log_the_key(monkeypatch, caplog):
    def fail(*args):
        cause = httpx.LocalProtocolError("Illegal header value b'Bearer gsk_secret '")
        raise groq.APIConnectionError(request=httpx.Request("POST", "https://example.com")) from cause

    monkeypatch.setattr("app.main.ask", fail)
    client = TestClient(app)
    client.cookies.set(auth.COOKIE, auth.make_token(1))
    response = client.post("/chat", json={"message": "hello"})

    assert response.status_code == 503
    assert response.headers["X-Error-Code"] == "connection-LocalProtocolError"
    assert "connection-LocalProtocolError" in caplog.text
    assert "gsk_secret" not in caplog.text
