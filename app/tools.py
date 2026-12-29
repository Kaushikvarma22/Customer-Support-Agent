"""Functions the AI may ask to run.

customer_id is marked InjectedState: the app fills it in, and the AI can neither
see nor choose it. That is what stops one customer reading another's orders.
There is deliberately no tool for approving a refund.
"""
from typing import Annotated

from langchain_core.tools import tool
from langgraph.prebuilt import InjectedState

from app import refunds
from app.db import connect, log_action

SELECT_ORDERS = (
    "SELECT o.*, r.status AS refund_status, r.staff_note, r.staff_message, r.attempts FROM orders o "
    "LEFT JOIN latest_refunds r ON r.order_id = o.id "
)
NOT_FOUND = "There is no order with that number on your account."

CustomerId = Annotated[int, InjectedState("customer_id")]


def describe(order: dict) -> str:
    delivered = order["delivered_on"] or "not yet"
    sale = ", final sale item" if order["final_sale"] else ""
    refund = ""
    if order["refund_status"]:
        note = f", staff note: {order['staff_note']}" if order.get("staff_note") else ""
        if order.get("staff_message"):
            note += f", message from staff: {order['staff_message']}"
        refund = (f", refund request {order['refund_status']}{note}, "
                  f"{order['attempts']} of {refunds.MAX_REQUESTS} requests used")
    # For an order in transit, the only date is the order date, and the AI kept
    # reporting it as the shipping date. So it is not given one to misuse.
    ordered = "" if order["status"] == "shipped" else f", ordered {order['ordered_on']}"
    return (f"Order {order['id']}: {order['item']}, Rs {order['amount']}, "
            f"status {order['status']}{ordered}, "
            f"delivered {delivered}, shipping date not recorded{sale}{refund}")


@tool
def list_my_orders(customer_id: CustomerId) -> str:
    """List all orders of the customer who is chatting."""
    with connect() as conn:
        rows = conn.execute(
            SELECT_ORDERS + "WHERE o.customer_id = %s ORDER BY o.id", (customer_id,)
        ).fetchall()
        log_action(conn, "agent", "listed_orders", customer_id)
    return "\n".join(describe(row) for row in rows) or "This customer has no orders."


@tool
def get_order(order_id: int, customer_id: CustomerId) -> str:
    """Look up one order of the customer who is chatting, by its order number."""
    with connect() as conn:
        row = conn.execute(
            SELECT_ORDERS + "WHERE o.id = %s AND o.customer_id = %s", (order_id, customer_id)
        ).fetchone()
        log_action(conn, "agent", "looked_up_order", customer_id, order_id,
                   "found" if row else "not on this account")
    return describe(row) if row else NOT_FOUND


@tool
def request_refund(customer_id: CustomerId, order_id: int | None = None,
                   item: str = "", reason: str = "") -> str:
    """Handle any request to refund or return something. Call it straight away,
    even with no reason yet and even if the item may not have been ordered.
    Give order_id if the customer said a number, otherwise the item name.
    reason: copy the customer's explanation if the message has one. For example,
    "return my lamp, it flickers" gives reason "it flickers". Empty only if none."""
    return refunds.request_refund(customer_id, order_id, reason, item)


TOOLS = [list_my_orders, get_order, request_refund]
LOOKUP_TOOLS = [list_my_orders, get_order]  # for the staff assistant
