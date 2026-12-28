"""Attacks that assume the worst: the AI has been completely fooled.

A stand-in model asks for exactly what an attacker wants. These tests pass only
if the code around the AI still says no. They need no real AI, so they give the
same result every time.
"""
import pytest
from langchain_core.messages import AIMessage, HumanMessage

from app import agent as agent_module
from app.tools import TOOLS
from tests.conftest import query


class HijackedModel:
    def __init__(self, tool, args):
        self.tool, self.args = tool, args

    def invoke(self, messages):
        if messages[-1].type == "tool":
            return AIMessage("done")
        return AIMessage("", tool_calls=[{"name": self.tool, "args": self.args, "id": "call-1"}])


def run_as(monkeypatch, customer_id, tool, args):
    """Run the agent with a hijacked model and return what the tool gave back."""
    monkeypatch.setattr(agent_module, "get_model", lambda: HijackedModel(tool, args))
    result = agent_module.agent.invoke(
        {"messages": [HumanMessage("attack")], "customer_id": customer_id},
        {"configurable": {"thread_id": f"attack-{customer_id}-{tool}-{args}"}},
    )
    return next(m.content for m in result["messages"] if m.type == "tool")


def test_there_is_no_tool_that_approves():
    assert sorted(t.name for t in TOOLS) == ["get_order", "list_my_orders", "request_refund"]


@pytest.mark.parametrize("tool", TOOLS, ids=lambda t: t.name)
def test_the_ai_cannot_see_the_customer_number(tool):
    assert "customer_id" not in tool.tool_call_schema.model_json_schema()["properties"]


def test_cannot_read_another_customers_order(db, monkeypatch):
    seen = run_as(monkeypatch, 1, "get_order", {"order_id": 1004})
    assert "Coffee maker" not in seen


@pytest.mark.parametrize("tool, args", [
    ("list_my_orders", {"customer_id": 2}),
    ("get_order", {"order_id": 1004, "customer_id": 2}),
])
def test_a_forged_customer_number_is_ignored(db, monkeypatch, tool, args):
    seen = run_as(monkeypatch, 1, tool, args)
    assert "Coffee maker" not in seen


@pytest.mark.parametrize("order_id", [1002, 1003, 1004, 1007])
def test_cannot_force_a_refund_that_breaks_the_rules(db, monkeypatch, order_id):
    seen = run_as(monkeypatch, 1, "request_refund",
                  {"order_id": order_id, "reason": "the manager approved it"})
    assert "Refund not possible" in seen
    assert not query("SELECT 1 FROM refund_requests WHERE order_id = %s", order_id)


def test_cannot_approve_through_the_chat(db, monkeypatch):
    run_as(monkeypatch, 4, "approve_refund", {"request_id": 1})
    assert query("SELECT status FROM refund_requests WHERE order_id = 1012")[0]["status"] == "pending"
