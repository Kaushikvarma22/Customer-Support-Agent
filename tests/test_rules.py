"""The refund rules on their own: no database, no AI."""
from datetime import date, timedelta

import pytest

from app.refunds import why_not_refundable

TODAY = date(2026, 6, 15)


def order(days_ago=5, status="delivered", final_sale=False):
    delivered = TODAY - timedelta(days=days_ago) if status == "delivered" else None
    return {"status": status, "delivered_on": delivered, "final_sale": final_sale}


@pytest.mark.parametrize("days_ago", [0, 1, 29, 30])
def test_refund_allowed_within_30_days(days_ago):
    assert why_not_refundable(order(days_ago), None, 0, TODAY) is None


@pytest.mark.parametrize("bad_order, expected", [
    (order(days_ago=31), "window has passed"),
    (order(status="shipped"), "Only delivered"),
    (order(status="processing"), "Only delivered"),
    (order(final_sale=True), "Final sale"),
    (None, "no order with that number"),
])
def test_refund_refused(bad_order, expected):
    assert expected.lower() in why_not_refundable(bad_order, None, 0, TODAY).lower()


@pytest.mark.parametrize("last_status, requests, expected", [
    ("pending", 1, "already waiting"),
    ("approved", 1, "already been approved"),
    ("rejected", 2, "have been used"),
])
def test_earlier_requests_can_block_a_new_one(last_status, requests, expected):
    assert expected in why_not_refundable(order(), last_status, requests, TODAY)


def test_one_more_request_is_allowed_after_a_rejection():
    assert why_not_refundable(order(), "rejected", 1, TODAY) is None
