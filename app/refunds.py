"""Refund rules and decisions.

The rules are ordinary Python, so nothing typed into the chat can change them.
The AI can only create a 'pending' request; only staff can decide it.
"""
import re
from datetime import date

from app.db import connect, log_action

REFUND_WINDOW_DAYS = 30


def why_not_refundable(order: dict | None, already_requested: bool, today: date) -> str | None:
    """Return the reason a refund is refused, or None if it may be requested."""
    if order is None:
        return "There is no order with that number on your account."
    if already_requested:
        return "A refund has already been requested for this order."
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


def request_refund(customer_id: int, order_id: int | None, reason: str = "", item: str = "") -> str:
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
        existing = order and conn.execute(
            "SELECT 1 FROM refund_requests WHERE order_id = %s", (order_id,)
        ).fetchone()

        problem = why_not_refundable(order, bool(existing), date.today())
        if problem:
            log_action(conn, "agent", "refund_refused", customer_id, order_id, problem)
            return f"Refund not possible: {problem}"
        if not reason.strip():
            return f"Why would you like a refund for order {order_id} ({order['item']})?"

        request_id = conn.execute(
            "INSERT INTO refund_requests (order_id, reason) VALUES (%s, %s) RETURNING id",
            (order_id, reason[:500]),
        ).fetchone()["id"]
        log_action(conn, "agent", "refund_requested", customer_id, order_id,
                   f"request #{request_id}")

    return (f"Refund request #{request_id} for Rs {order['amount']} was submitted. "
            "It is waiting for staff approval; nothing has been refunded yet. "
            "We do not send notifications, so ask here any time for the status.")


def pending_requests() -> list[dict]:
    with connect() as conn:
        return conn.execute(
            "SELECT r.id, r.order_id, c.name AS customer, o.item, o.amount, "
            "       o.delivered_on, r.reason, r.created_at "
            "FROM refund_requests r "
            "JOIN orders o ON o.id = r.order_id "
            "JOIN customers c ON c.id = o.customer_id "
            "WHERE r.status = 'pending' ORDER BY r.id"
        ).fetchall()


def decide(request_id: int, approve: bool) -> dict | None:
    """Approve or reject a pending request. None means there was nothing pending."""
    status = "approved" if approve else "rejected"
    with connect() as conn:
        # "status = 'pending'" means a request can be decided only once.
        row = conn.execute(
            "UPDATE refund_requests r SET status = %s, decided_at = now() "
            "FROM orders o "
            "WHERE r.id = %s AND r.status = 'pending' AND o.id = r.order_id "
            "RETURNING r.id, r.order_id, r.status, o.customer_id",
            (status, request_id),
        ).fetchone()
        if row:
            log_action(conn, "staff", f"refund_{status}", row["customer_id"],
                       row["order_id"], f"request #{request_id}")
    return row
