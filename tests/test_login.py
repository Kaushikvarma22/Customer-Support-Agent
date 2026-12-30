"""Customer sign-in: who gets in, and what they can see."""
import os

import pytest
from fastapi.testclient import TestClient

from app import auth
from app.main import app

PASSWORD = os.environ["CUSTOMER_PASSWORD"]


@pytest.fixture
def client():
    return TestClient(app)  # a new browser, with no cookie


def sign_in(client, username="Asha Rao", password=PASSWORD):
    return client.post("/login", json={"username": username, "password": password})


def test_a_customer_sees_only_their_own_orders(db, client):
    assert sign_in(client).status_code == 200
    account = client.get("/me").json()
    assert account["name"] == "Asha Rao"
    ids = [order["id"] for order in account["orders"]]
    assert 1001 in ids and 1004 not in ids


def test_capitals_and_spaces_in_the_name_do_not_matter(db, client):
    assert sign_in(client, "  asha   RAO ").status_code == 200


@pytest.mark.parametrize("username, password", [
    ("Asha Rao", "guess"),
    ("Nobody Here", PASSWORD),
    ("Asha", PASSWORD),  # the full name is needed
])
def test_wrong_details_get_the_same_answer(db, client, username, password):
    response = sign_in(client, username, password)
    assert response.status_code == 401
    assert response.json()["detail"] == "Wrong username or password."
    assert client.get("/me").status_code == 401


def test_nobody_signs_in_when_no_password_is_set(client, monkeypatch):
    monkeypatch.setenv("CUSTOMER_PASSWORD", "")
    assert sign_in(client, password="").status_code == 401


def test_password_guessing_is_blocked(client):
    for _ in range(5):
        assert sign_in(client, password="guess").status_code == 401
    assert sign_in(client).status_code == 429


@pytest.mark.parametrize("cookie", [
    "",
    "1.9999999999.made-up-signature",
    auth.make_token(1, lasts=-1),                # expired
    "2" + auth.make_token(1)[1:],                # edited to be someone else
])
def test_only_a_genuine_cookie_is_accepted(client, cookie):
    client.cookies.set(auth.COOKIE, cookie)
    assert client.get("/me").status_code == 401
    assert client.post("/chat", json={"message": "hello"}).status_code == 401


def test_the_chat_ignores_a_customer_number_in_the_request(db, client, monkeypatch):
    asked_as = []
    monkeypatch.setattr("app.main.ask", lambda message, customer, chat: asked_as.append(customer) or "ok")
    client.cookies.set(auth.COOKIE, auth.make_token(1))
    client.post("/chat", json={"message": "hello", "customer_id": 2})
    assert asked_as == [1]


def test_signing_out_ends_access(db, client):
    sign_in(client)
    client.post("/logout")
    assert client.get("/me").status_code == 401


def test_a_customer_cookie_still_works_after_the_app_restarts(db, client):
    assert sign_in(client).status_code == 200
    token = client.cookies.get(auth.COOKIE)
    import importlib
    restarted = importlib.reload(auth)
    request = type("Request", (), {"cookies": {restarted.COOKIE: token}})()
    assert restarted.signed_in_customer(request) == 1
    assert client.get("/me").status_code == 200
