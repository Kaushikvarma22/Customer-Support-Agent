"""Refunds, approval and the web addresses, against the test database."""
import httpx
import pytest
from fastapi.testclient import TestClient
from groq import RateLimitError

from app import auth, refunds
from app.main import app
from tests.conftest import STAFF, query

client = TestClient(app)
client.cookies.set(auth.COOKIE, auth.make_token(1))  # signed in as customer 1
STAFF_PAGES = ["/admin/refunds", "/admin/orders", "/admin/policies", "/admin/log"]


@pytest.mark.parametrize("path", STAFF_PAGES)
@pytest.mark.parametrize("headers", [{}, {"X-Admin-Token": "guess"}])
def test_staff_data_needs_the_password(path, headers):
    assert client.get(path, headers=headers).status_code == 401


def test_nobody_gets_in_when_no_password_is_set(monkeypatch):
    monkeypatch.setenv("ADMIN_TOKEN", "")
    assert client.get("/admin/refunds", headers={"X-Admin-Token": ""}).status_code == 401


def test_staff_stay_signed_in_after_a_reload(db):
    staff = TestClient(app)
    assert staff.post("/staff/login", json={"password": "guess"}).status_code == 401
    assert staff.post("/staff/login", json={"password": STAFF["X-Admin-Token"]}).status_code == 200
    # A new request with the cookie, and no password header, is what a reload does.
    assert staff.get("/admin/refunds").status_code == 200
    staff.post("/staff/logout")
    assert staff.get("/admin/refunds").status_code == 401


def test_a_customer_cookie_does_not_open_the_staff_pages(db):
    customer = TestClient(app)
    customer.cookies.set(auth.COOKIE, auth.make_token(1))
    assert customer.get("/admin/refunds").status_code == 401


def test_very_long_messages_are_rejected():
    response = client.post("/chat", json={"message": "a" * 1001})
    assert response.status_code == 422


def test_usage_limit_gets_a_clear_message(monkeypatch):
    def limit_reached(*args):
        response = httpx.Response(429, request=httpx.Request("POST", "http://ai.test"))
        raise RateLimitError("limit", response=response, body=None)

    monkeypatch.setattr("app.main.ask", limit_reached)
    response = client.post("/chat", json={"message": "hello"})
    assert response.status_code == 429
    assert "usage limit" in response.json()["detail"]


def test_request_waits_as_pending_and_is_logged(db):
    assert "waiting for staff approval" in refunds.request_refund(1, 1001, "broken")
    assert query("SELECT status FROM refund_requests WHERE order_id = 1001")[0]["status"] == "pending"
    assert query("SELECT action FROM action_log")[0]["action"] == "refund_requested"


def test_second_request_is_refused(db):
    refunds.request_refund(1, 1001, "broken")
    assert "already waiting" in refunds.request_refund(1, 1001, "again")
    assert len(query("SELECT 1 FROM refund_requests WHERE order_id = 1001")) == 1


def test_cannot_refund_another_customers_order(db):
    assert "no order with that number" in refunds.request_refund(2, 1001, "mine").lower()
    assert not query("SELECT 1 FROM refund_requests WHERE order_id = 1001")


def test_item_never_ordered_says_so(db):
    reply = refunds.request_refund(5, None, item="cricket bat")
    assert "haven't ordered" in reply and "cricket bat" in reply


@pytest.mark.parametrize("customer, order_id, item", [
    (2, 1004, ""), (2, None, "my coffee maker"), (1, 1003, ""),
])
def test_refused_before_a_reason_is_asked(db, customer, order_id, item):
    assert refunds.request_refund(customer, order_id, item=item).startswith("Refund not possible")


def test_reason_is_asked_before_anything_is_saved(db):
    assert refunds.request_refund(1, 1001).startswith("Why would you like")
    assert not query("SELECT 1 FROM refund_requests WHERE order_id = 1001")


def test_refund_by_item_name(db):
    refunds.request_refund(4, None, "it wobbles", item="laptop stand")
    assert query("SELECT status FROM refund_requests WHERE order_id = 1010")[0]["status"] == "pending"


def test_approval_works_only_once(db):
    refunds.request_refund(1, 1001, "broken")
    request_id = query("SELECT id FROM refund_requests WHERE order_id = 1001")[0]["id"]
    url = f"/admin/refunds/{request_id}"

    assert client.post(f"{url}/approve").status_code == 401
    assert client.post(f"{url}/approve", headers=STAFF).json()["status"] == "approved"
    assert client.post(f"{url}/reject", headers=STAFF).status_code == 404
