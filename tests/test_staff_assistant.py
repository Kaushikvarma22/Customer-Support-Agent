"""The staff assistant: staff only, and able to look things up but not change them."""
from fastapi.testclient import TestClient

from app import agent as agent_module
from app import auth
from app.main import app
from tests.conftest import STAFF, query
from tests.test_attacks import HijackedModel

client = TestClient(app)
MESSAGE = {"customer_id": 2, "message": "Where is order 1004?"}


def test_needs_the_staff_password():
    assert client.post("/admin/chat", json=MESSAGE).status_code == 401


def test_a_signed_in_customer_is_not_staff():
    customer = TestClient(app)
    customer.cookies.set(auth.COOKIE, auth.make_token(1))
    assert customer.post("/admin/chat", json=MESSAGE).status_code == 401


def test_staff_can_ask_about_any_customer(db, monkeypatch):
    monkeypatch.setattr("app.main.ask_as_staff", lambda message, customer, chat: f"for {customer}")
    response = client.post("/admin/chat", json=MESSAGE, headers=STAFF)
    assert response.json()["answer"] == "for 2"
    assert query("SELECT action FROM action_log")[0]["action"] == "asked_assistant"


def test_even_a_hijacked_staff_model_cannot_file_a_refund(db, monkeypatch):
    model = HijackedModel("request_refund", {"order_id": 1001, "reason": "forced"})
    monkeypatch.setattr(agent_module, "get_model", lambda staff=False: model)
    agent_module.ask_as_staff("attack", 1, "hijack")
    assert not query("SELECT 1 FROM refund_requests WHERE order_id = 1001")
