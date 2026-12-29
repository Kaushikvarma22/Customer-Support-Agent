"""Saved chats and the one-time message from staff."""
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage

from app import agent as agent_module
from app import auth, history, refunds
from app.main import app
from tests.conftest import STAFF, query


def signed_in(customer_id=1):
    client = TestClient(app)
    client.cookies.set(auth.COOKIE, auth.make_token(customer_id))
    return client


def test_a_chat_is_saved_and_can_be_reopened(db, monkeypatch):
    monkeypatch.setattr("app.main.ask", lambda *args: "It was delivered.")
    client = signed_in()
    chat_id = client.post("/chat", json={"message": "Where is order 1001?"}).json()["conversation_id"]

    assert client.get("/chats").json()[0]["title"] == "Where is order 1001?"
    saved = client.get(f"/chats/{chat_id}").json()
    assert [(m["role"], m["body"]) for m in saved] == [
        ("user", "Where is order 1001?"), ("agent", "It was delivered.")]


def test_nobody_else_can_read_a_chat(db):
    history.save("customer:1", "abc", "my question", "my answer")
    assert signed_in(2).get("/chats/abc").json() == []
    assert signed_in(2).get("/chats").json() == []
    assert TestClient(app).get("/chats").status_code == 401
    assert TestClient(app).get("/admin/chats?customer_id=1").status_code == 401


def test_the_refund_conversation_is_saved_too(db):
    client = signed_in()
    reply = client.post("/refunds", json={"order_id": 1001, "explanation": "It is broken"}).json()
    saved = client.get(f"/chats/{reply['conversation_id']}").json()
    assert saved[0]["body"] == "Order 1001: It is broken"
    assert "waiting for staff approval" in saved[1]["body"]


def test_the_ai_is_reminded_of_a_saved_chat_after_a_restart(db, monkeypatch):
    seen = []

    class Recorder:
        def invoke(self, messages):
            seen.extend(m.content for m in messages[1:])  # skip the instructions
            return AIMessage("ok")

    monkeypatch.setattr(agent_module, "get_model", lambda: Recorder())
    history.save("customer:1", "before-restart", "old question", "old answer")
    agent_module.ask("new question", 1, "before-restart")
    assert seen == ["old question", "old answer", "new question"]


def test_staff_can_message_the_customer_only_once(db):
    refunds.request_refund(1, 1001, "broken")
    request_id = query("SELECT id FROM refund_requests WHERE order_id = 1001")[0]["id"]
    staff = TestClient(app)
    url = f"/admin/refunds/{request_id}/message"

    assert staff.post(url, json={"message": "What is broken?"}).status_code == 401
    assert staff.post(url, headers=STAFF, json={"message": "What is broken?"}).status_code == 200
    assert staff.post(url, headers=STAFF, json={"message": "And when?"}).status_code == 409
    order = next(o for o in signed_in().get("/me").json()["orders"] if o["id"] == 1001)
    assert order["staff_message"] == "What is broken?"
