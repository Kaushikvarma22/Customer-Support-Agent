"""Look-ups across every customer, for the staff assistant only.

These are never given to the customer assistant. All of them only read.
"""
from datetime import date

from langchain_core.tools import tool

from app import refunds
from app.db import connect
from app.tools import describe

MOST_ORDERS = 20  # keeps a reply within the free AI allowance

ALL_ORDERS = (
    "SELECT o.*, c.name AS customer, r.status AS refund_status, r.reason AS refund_reason, "
    "       r.staff_note, r.staff_message, r.attempts "
    "FROM orders o "
    "JOIN customers c ON c.id = o.customer_id "
    "LEFT JOIN latest_refunds r ON r.order_id = o.id "
)


@tool
def shop_overview() -> str:
    """Totals for the whole shop and one line per customer: email, orders, money spent,
    orders on the way and refunds waiting."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT c.name, c.email, count(o.id) AS orders, coalesce(sum(o.amount), 0) AS spent, "
            "       count(*) FILTER (WHERE o.status <> 'delivered') AS on_the_way, "
            "       count(r.id) AS requests, "
            "       count(*) FILTER (WHERE r.status = 'pending') AS waiting "
            "FROM customers c "
            "LEFT JOIN orders o ON o.customer_id = c.id "
            "LEFT JOIN latest_refunds r ON r.order_id = o.id "
            "GROUP BY c.id ORDER BY c.id"
        ).fetchall()
    total = {key: sum(row[key] for row in rows)
             for key in ("orders", "spent", "on_the_way", "requests", "waiting")}
    lines = [f"{len(rows)} customers, {total['orders']} orders worth Rs {total['spent']}, "
             f"{total['on_the_way']} on the way, {total['requests']} refund requests, "
             f"{total['waiting']} waiting for a decision."]
    lines += [f"{r['name']} ({r['email']}): {r['orders']} orders, Rs {r['spent']}, "
              f"{r['on_the_way']} on the way, {r['waiting']} refunds waiting" for r in rows]
    return "\n".join(lines)


@tool
def find_orders(order_id: int | None = None, customer: str = "", item: str = "",
                status: str = "", refund: str = "") -> str:
    """Find orders of any customer. Every filter is optional.
    status: processing, shipped or delivered.
    refund: pending, approved, rejected, or any (has a request)."""
    with connect() as conn:
        rows = conn.execute(ALL_ORDERS + "ORDER BY o.id").fetchall()

    def wanted(row):
        return ((order_id is None or row["id"] == order_id)
                and customer.strip().lower() in row["customer"].lower()
                and refunds.words(item) <= refunds.words(row["item"])
                and (not status or row["status"] == status.lower())
                and (not refund or (row["refund_status"] is not None
                                    and refund.lower() in ("any", row["refund_status"]))))

    found = [row for row in rows if wanted(row)]
    if not found:
        return "No orders match."
    lines = [f"{len(found)} orders match, worth Rs {sum(row['amount'] for row in found)}."]
    for row in found[:MOST_ORDERS]:
        check = refunds.why_not_refundable(row, row["refund_status"], row["attempts"], date.today())
        reason = f", reason given: {row['refund_reason']}" if row["refund_reason"] else ""
        lines.append(f"{row['customer']} | {describe(row)}{reason} | refund check: "
                     f"{check or 'Allowed'}")
    if len(found) > MOST_ORDERS:
        lines.append(f"Only the first {MOST_ORDERS} are listed.")
    return "\n".join(lines)


@tool
def recent_activity() -> str:
    """The latest actions recorded in the shop's action log."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT l.*, c.name FROM action_log l "
            "LEFT JOIN customers c ON c.id = l.customer_id ORDER BY l.id DESC LIMIT 15"
        ).fetchall()
    return "\n".join(
        f"{r['at']:%d %b %H:%M} {r['actor']} {r['action']} {r['name'] or ''} "
        f"{r['order_id'] or ''} {r['detail']}".strip() for r in rows
    ) or "Nothing has been recorded yet."


SHOP_TOOLS = [shop_overview, find_orders, recent_activity]
