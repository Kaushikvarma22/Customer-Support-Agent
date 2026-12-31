"""Refund rules and decisions.

The rules are ordinary Python, so nothing typed into the chat can change them.
The AI can only create a 'pending' request; only staff can decide it.
"""
import re
from datetime import date

from app.db import connect, log_action

REFUND_WINDOW_DAYS = 30
MAX_REQUESTS = 2  # the first request, and one more if it is rejected
CUSTOMER_MESSAGES = 6  # the reason, plus later messages kept for staff
REASON_LIMIT = 4000  # enough room for those six messages


def why_not_refundable(order: dict | None, last_status: str | None, requests: int | None,
                       today: date) -> str | None:
    """Return the reason a refund is refused, or None if it may be requested.

    last_status and requests describe the earlier requests for this order.
    """
    if order is None:
        return "There is no order with that number on your account."
    if last_status == "pending":
        return ("A refund request for this order is already waiting for staff. "
                "To tell them more, use the button on that order.")
    if last_status == "approved":
        return "A refund has already been approved for this order."
    if (requests or 0) >= MAX_REQUESTS:
        return f"All {MAX_REQUESTS} refund requests for this order have been used."
    if order["status"] != "delivered" or order["delivered_on"] is None:
        return "Only delivered orders can be refunded."
    if order["final_sale"]:
        return "Final sale items are not refundable."
    if (today - order["delivered_on"]).days > REFUND_WINDOW_DAYS:
        return f"The {REFUND_WINDOW_DAYS}-day refund window has passed."
    return None


def words(text: str) -> set[str]:
    """'My running shoes' -> {'running', 'shoe'}, for matching item names."""
    found = {word.rstrip("s") for word in re.findall(r"[a-z0-9]+", text.lower())}
    return found - {"my", "the", "a", "an"}


def request_refund(customer_id: int, order_id: int | None, reason: str = "", item: str = "",
                   actor: str = "agent") -> str:
    """Handle a refund request and return the exact reply for the customer.

    The order can be named by number or by item. Everything is checked before a
    reason is asked for, so nobody explains a refund that can never happen.
    """
    with connect() as conn:
        if order_id is None:
            wanted, item = words(item), item.strip()[:100]
            if not wanted:
                return "Which order is this about? Please give the order number or item name."
            orders = conn.execute(
                "SELECT id, item FROM orders WHERE customer_id = %s ORDER BY id", (customer_id,)
            ).fetchall()
            matches = [o for o in orders if wanted <= words(o["item"])]
            if not matches:
                log_action(conn, "agent", "refund_refused", customer_id, None,
                           f"no ordered item matches '{item}'")
                return f'You haven\'t ordered any item called "{item}" on this account.'
            if len(matches) > 1:
                choices = ", ".join(f"{o['id']} ({o['item']})" for o in matches)
                return f"More than one of your orders matches: {choices}. Which order number?"
            order_id = matches[0]["id"]

        # FOR UPDATE makes two simultaneous requests for one order take turns.
        order = conn.execute(
            "SELECT * FROM orders WHERE id = %s AND customer_id = %s FOR UPDATE",
            (order_id, customer_id),
        ).fetchone()
        last = order and conn.execute(
            "SELECT status, staff_note, attempts FROM latest_refunds WHERE order_id = %s",
            (order_id,),
        ).fetchone()

        problem = why_not_refundable(order, last and last["status"], last and last["attempts"],
                                     date.today())
        if problem:
            log_action(conn, actor, "refund_refused", customer_id, order_id, problem)
            return f"Refund not possible: {problem}"
        if not reason.strip():
            if not last:
                return f"Why would you like a refund for order {order_id} ({order['item']})?"
            note = f" Staff note: {last['staff_note']}." if last["staff_note"] else ""
            return (f"Your earlier request for order {order_id} ({order['item']}) was rejected."
                    f"{note} This is your last request for it, so please explain why it "
                    "should be looked at again.")

        request_id = conn.execute(
            "INSERT INTO refund_requests (order_id, reason) VALUES (%s, %s) RETURNING id",
            (order_id, reason[:500]),
        ).fetchone()["id"]
        log_action(conn, actor, "refund_requested", customer_id, order_id,
                   f"request #{request_id}")

    return (f"Refund request #{request_id} for Rs {order['amount']} was submitted. "
            "It is waiting for staff approval; nothing has been refunded yet. "
            "We do not send notifications, so ask here any time for the status."
            + (" This was your last request for this order." if last else ""))


def customer_message_count(reason: str) -> int:
    """The first reason, plus each later message kept for staff."""
    return 1 + reason.count("\nAdded later: ") + reason.count("\nReply to staff: ")


def add_details(customer_id: int, order_id: int, details: str) -> str:
    """Keep another customer message for staff.

    Returns "saved", "full" when six messages are already kept, or "missing".
    """
    with connect() as conn:
        current = conn.execute(
            "SELECT r.reason, r.staff_message FROM refund_requests r JOIN orders o ON o.id = r.order_id "
            "WHERE r.order_id = %s AND r.status = 'pending' AND o.customer_id = %s",
            (order_id, customer_id),
        ).fetchone()
        if not current:
            return "missing"
        answering_staff = current["staff_message"] and "\nReply to staff: " not in current["reason"]
        # A reply to a staff question is kept even after the six earlier messages.
        if customer_message_count(current["reason"]) >= CUSTOMER_MESSAGES and not answering_staff:
            return "full"
        row = conn.execute(
            "UPDATE refund_requests r SET reason = left(r.reason || "
            "  CASE WHEN r.staff_message <> '' AND position(E'\\nReply to staff: ' in r.reason) = 0 "
            "  THEN E'\\nReply to staff: ' ELSE E'\\nAdded later: ' END || %s, %s) FROM orders o "
            "WHERE r.order_id = %s AND r.status = 'pending' AND o.id = r.order_id "
            "AND o.customer_id = %s RETURNING r.id",
            (details, REASON_LIMIT, order_id, customer_id),
        ).fetchone()
        if row:
            log_action(conn, "customer", "refund_details_added", customer_id, order_id,
                       f"request #{row['id']}")
    return "saved" if row else "missing"


def message_customer(request_id: int, message: str) -> bool:
    """Staff may send one message about a waiting request. False if not possible."""
    with connect() as conn:
        # "staff_message = ''" in the WHERE clause is what limits it to once.
        row = conn.execute(
            "UPDATE refund_requests r SET staff_message = %s FROM orders o "
            "WHERE r.id = %s AND r.status = 'pending' AND r.staff_message = '' "
            "AND o.id = r.order_id RETURNING r.order_id, o.customer_id",
            (message, request_id),
        ).fetchone()
        if row:
            log_action(conn, "staff", "messaged_customer", row["customer_id"], row["order_id"],
                       f"request #{request_id}")
    return row is not None


def pending_requests() -> list[dict]:
    with connect() as conn:
        return conn.execute(
            "SELECT r.id, r.order_id, c.name AS customer, o.item, o.amount, "
            "       o.delivered_on, r.reason, r.created_at, r.staff_message, "
            "       (SELECT count(*) FROM refund_requests p "
            "         WHERE p.order_id = r.order_id AND p.id <= r.id) AS attempt, "
            "       (SELECT p.staff_note FROM refund_requests p "
            "         WHERE p.order_id = r.order_id AND p.id < r.id "
            "         ORDER BY p.id DESC LIMIT 1) AS previous_note "
            "FROM refund_requests r "
            "JOIN orders o ON o.id = r.order_id "
            "JOIN customers c ON c.id = o.customer_id "
            "WHERE r.status = 'pending' ORDER BY r.id"
        ).fetchall()


def decide(request_id: int, approve: bool, note: str = "") -> dict | None:
    """Approve or reject a pending request. None means there was nothing pending."""
    status = "approved" if approve else "rejected"
    with connect() as conn:
        # "status = 'pending'" means a request can be decided only once.
        row = conn.execute(
            "UPDATE refund_requests r SET status = %s, staff_note = %s, decided_at = now() "
            "FROM orders o "
            "WHERE r.id = %s AND r.status = 'pending' AND o.id = r.order_id "
            "RETURNING r.id, r.order_id, r.status, o.customer_id",
            (status, note.strip()[:500], request_id),
        ).fetchone()
        if row:
            log_action(conn, "staff", f"refund_{status}", row["customer_id"],
                       row["order_id"], f"request #{request_id}")
    return row
