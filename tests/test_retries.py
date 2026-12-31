"""Staff notes, a second chance after rejection, and added explanations."""
from fastapi.testclient import TestClient

from app import auth, refunds
from app.db import connect, create_tables
from app.main import app
from tests.conftest import STAFF, query


def signed_in(customer_id=1):
    client = TestClient(app)
    client.cookies.set(auth.COOKIE, auth.make_token(customer_id))
    return client


def newest_id():
    return query("SELECT max(id) AS id FROM refund_requests")[0]["id"]


def reject(note=""):
    response = TestClient(app).post(f"/admin/refunds/{newest_id()}/reject",
                                    headers=STAFF, json={"note": note})
    assert response.status_code == 200


def ask_for_refund(client, explanation="The left side stopped working", order_id=1001):
    return client.post("/refunds", json={"order_id": order_id, "explanation": explanation})


def my_order(client, order_id=1001):
    return next(o for o in client.get("/me").json()["orders"] if o["id"] == order_id)


def test_the_customer_sees_the_staff_note(db):
    client = signed_in()
    ask_for_refund(client)
    reject("Please send a photo of the damage")
    order = my_order(client)
    assert order["refund_status"] == "rejected"
    assert order["staff_note"] == "Please send a photo of the damage"
    assert order["refund_problem"] is None  # one more try is allowed


def test_only_two_requests_in_total(db):
    client = signed_in()
    ask_for_refund(client)
    reject()
    assert "last request" in ask_for_refund(client).json()["message"]
    reject()
    assert "have been used" in ask_for_refund(client).json()["message"]
    assert len(query("SELECT 1 FROM refund_requests WHERE order_id = 1001")) == 2


def test_the_order_is_listed_once_after_two_requests(db):
    client = signed_in()
    ask_for_refund(client)
    reject()
    ask_for_refund(client)
    assert [o["id"] for o in client.get("/me").json()["orders"]].count(1001) == 1
    staff_view = TestClient(app).get("/admin/orders", headers=STAFF).json()
    assert [o["id"] for o in staff_view].count(1001) == 1
    waiting = TestClient(app).get("/admin/refunds", headers=STAFF).json()
    assert next(r for r in waiting if r["order_id"] == 1001)["attempt"] == 2


def test_the_chat_asks_for_an_explanation_before_the_second_request(db):
    refunds.request_refund(1, 1001, "broken")
    reject("No fault found")
    reply = refunds.request_refund(1, 1001)
    assert "No fault found" in reply and "last request" in reply


def test_more_explanation_can_be_added_while_waiting(db):
    client = signed_in()
    ask_for_refund(client)
    response = client.post("/refunds/details",
                           json={"order_id": 1001, "explanation": "It happens every time"})
    assert response.status_code == 200
    reason = query("SELECT reason FROM refund_requests WHERE order_id = 1001")[0]["reason"]
    assert "left side" in reason and "It happens every time" in reason


def test_nobody_else_can_add_to_a_request(db):
    ask_for_refund(signed_in())
    response = signed_in(2).post("/refunds/details",
                                 json={"order_id": 1001, "explanation": "not mine"})
    assert response.status_code == 404


def test_the_form_needs_a_sign_in():
    assert ask_for_refund(TestClient(app)).status_code == 401


def test_updating_an_existing_database_keeps_its_data(db):
    before = query("SELECT count(*) AS n FROM refund_requests")[0]["n"]
    with connect() as conn:
        create_tables(conn)
    assert query("SELECT count(*) AS n FROM refund_requests")[0]["n"] == before


def test_staff_can_message_the_customer_only_once(db):
    client = signed_in()
    ask_for_refund(client)
    url = f"/admin/refunds/{newest_id()}/message"
    staff = TestClient(app)

    first = staff.post(url, headers=STAFF, json={"message": "When did it stop working?"})
    second = staff.post(url, headers=STAFF, json={"message": "Another question"})

    assert first.status_code == 200 and second.status_code == 409
    assert my_order(client)["staff_message"] == "When did it stop working?"


def test_only_staff_can_send_that_message(db):
    ask_for_refund(signed_in())
    url = f"/admin/refunds/{newest_id()}/message"
    assert signed_in().post(url, json={"message": "hello"}).status_code == 401


def test_an_answer_to_staff_is_marked_as_a_reply(db):
    refunds.request_refund(1, 1001, "it arrived damaged")
    mine = lambda: next(r for r in refunds.pending_requests() if r["order_id"] == 1001)
    request = mine()
    refunds.add_details(1, 1001, "the box was torn")
    refunds.message_customer(request["id"], "What is broken?")
    refunds.add_details(1, 1001, "the left shoe")
    refunds.add_details(1, 1001, "and the lace")

    assert mine()["reason"].split("\n")[1:] == [
        "Added later: the box was torn",
        "Reply to staff: the left shoe",
        "Added later: and the lace",
    ]


def test_staff_keep_six_customer_messages_and_refuse_a_seventh(db):
    client = signed_in()
    ask_for_refund(client, "it arrived damaged")
    for number in range(2, 7):
        response = client.post("/refunds/details", json={
            "order_id": 1001, "explanation": f"more detail {number}"})
        assert response.status_code == 200
    seventh = client.post("/refunds/details", json={
        "order_id": 1001, "explanation": "one message too many"})
    reason = my_order(client)["refund_reason"]
    assert seventh.status_code == 409
    assert "6 messages" in seventh.json()["detail"]
    assert refunds.customer_message_count(reason) == 6
    assert "one message too many" not in reason

    refunds.message_customer(newest_id(), "What is the serial number?")
    reply = client.post("/refunds/details", json={
        "order_id": 1001, "explanation": "The serial number is AB-1001."})
    assert reply.status_code == 200
    assert "Reply to staff: The serial number is AB-1001." in my_order(client)["refund_reason"]
