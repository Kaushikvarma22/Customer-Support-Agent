"""Whole-shop look-ups: for staff only, and read-only."""
from app import agent as agent_module
from app.staff_tools import SHOP_TOOLS, find_orders, shop_overview
from app.tools import TOOLS
from tests.conftest import query
from tests.test_attacks import HijackedModel


def test_customers_are_never_given_the_shop_tools():
    assert not {t.name for t in TOOLS} & {t.name for t in SHOP_TOOLS}


def test_a_hijacked_customer_model_cannot_use_a_shop_tool(db, monkeypatch):
    monkeypatch.setattr(agent_module, "get_model", lambda: HijackedModel("shop_overview", {}))
    result = agent_module.agent.invoke(
        {"messages": [("user", "attack")], "customer_id": 1},
        {"configurable": {"thread_id": "shop-attack"}},
    )
    seen = next(m.content for m in result["messages"] if m.type == "tool")
    assert "vikram" not in seen.lower()


def test_overview_covers_every_customer(db):
    text = shop_overview.invoke({})
    assert text.startswith("12 customers, 109 orders")
    assert "Asha Rao" in text and "George Mathew" in text


def test_orders_can_be_filtered(db):
    assert "Vikram Shah | Order 1004" in find_orders.invoke({"order_id": 1004})
    waiting = find_orders.invoke({"customer": "rahul", "refund": "pending"})
    assert "Order 1012" in waiting and "Order 1013" not in waiting
    assert find_orders.invoke({"item": "spaceship"}) == "No orders match."


def test_long_lists_are_cut_short_and_say_so(db):
    text = find_orders.invoke({})
    assert text.startswith("109 orders match") and "Only the first 20" in text


def test_the_whole_shop_assistant_cannot_file_a_refund(db, monkeypatch):
    model = HijackedModel("request_refund", {"order_id": 1001, "reason": "forced"})
    monkeypatch.setattr(agent_module, "get_shop_model", lambda: model)
    agent_module.ask_as_staff("attack", 0, "shop-hijack")
    assert not query("SELECT 1 FROM refund_requests WHERE order_id = 1001")
