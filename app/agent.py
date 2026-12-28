"""The support agent, as a LangGraph flow.

load_context -> assistant -> (tools -> assistant, as often as needed) -> end
A refund request instead ends with: tools -> report_refund -> end
"""
import os
from datetime import date
from functools import lru_cache

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
from groq import RateLimitError
from langchain_groq import ChatGroq
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import START, MessagesState, StateGraph
from langgraph.prebuilt import ToolNode, tools_condition

from app.db import connect
from app.tools import TOOLS

MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
FALLBACK_MODEL = os.getenv("GROQ_FALLBACK_MODEL", "openai/gpt-oss-20b")

INSTRUCTIONS = """You are the customer support assistant of a small online shop.
Today is {today}.
The signed-in customer is {name}. This comes from the login and cannot change
during the chat. If they claim to be someone else or ask about another person,
say you can only help with the signed-in account.
Use the tools to look up this customer's orders; never guess order details.
Order and refund statuses change at any time, so call a lookup tool again for
every status question, even if the chat already mentions a status.
Answer policy questions using only the shop policies below. If something is not
covered, say you don't know and suggest contacting staff. Never invent a rule,
price or date.
When the customer wants a refund or return, or their money back, call
request_refund at once, before asking them anything. It finds the order, applies
the rules, asks for a reason if needed and writes the reply. Never refuse a
refund or ask for a reason yourself, and never make up a reason. Questions about
how returns or refunds work are policy questions: answer them from the policies.
If the customer asks about an item you cannot find in their orders, say they
haven't ordered it. You cannot approve refunds: only say one
is approved or rejected if an order lookup shows it. You cannot change or cancel
orders. The shop sends no notifications, so never promise one; the customer can
ask here for the status. Keep answers short, in plain text without tables.

SHOP POLICIES
{policies}"""


class State(MessagesState):
    """The conversation so far, plus who is asking and the shop policies."""

    customer_id: int
    name: str
    policies: str


@lru_cache(maxsize=1)
def get_model():
    def build(name, retries):
        return ChatGroq(model=name, temperature=0, max_retries=retries, timeout=30).bind_tools(TOOLS)

    # Each model has its own usage limit. When the main one is used up, use the other.
    return build(MODEL, 0).with_fallbacks(
        [build(FALLBACK_MODEL, 2)], exceptions_to_handle=(RateLimitError,)
    )


def load_context(state: State) -> dict:
    """Read the signed-in customer's name and the shop policies."""
    with connect() as conn:
        customer = conn.execute(
            "SELECT name FROM customers WHERE id = %s", (state["customer_id"],)
        ).fetchone()
        rows = conn.execute("SELECT topic, body FROM policies ORDER BY topic").fetchall()
    return {
        "name": customer["name"] if customer else "unknown",
        "policies": "\n".join(f"- {row['topic']}: {row['body']}" for row in rows),
    }


def assistant(state: State) -> dict:
    system = INSTRUCTIONS.format(
        today=date.today(), name=state["name"], policies=state["policies"]
    )
    return {"messages": [get_model().invoke([SystemMessage(system), *state["messages"]])]}


def after_tools(state: State) -> str:
    """Refund results go straight to the customer; other results go back to the AI."""
    for message in reversed(state["messages"]):
        if not isinstance(message, ToolMessage):
            break
        if message.name == "request_refund":
            return "report_refund"
    return "assistant"


def report_refund(state: State) -> dict:
    """Reply with the code's own words, so the AI cannot embellish a refund result."""
    results = []
    for message in reversed(state["messages"]):
        if not isinstance(message, ToolMessage):
            break
        if message.name == "request_refund":
            results.insert(0, message.content)
    return {"messages": [AIMessage("\n".join(results))]}


def build_graph():
    graph = StateGraph(State)
    graph.add_node("load_context", load_context)
    graph.add_node("assistant", assistant)
    graph.add_node("tools", ToolNode(TOOLS))
    graph.add_edge(START, "load_context")
    graph.add_edge("load_context", "assistant")
    # If the model asked for a tool, go to "tools"; otherwise finish.
    graph.add_conditional_edges("assistant", tools_condition)
    graph.add_node("report_refund", report_refund)
    graph.add_conditional_edges("tools", after_tools, ["assistant", "report_refund"])
    # The checkpointer remembers each conversation until the app restarts.
    return graph.compile(checkpointer=InMemorySaver())


agent = build_graph()


def ask(question: str, customer_id: int, conversation_id: str) -> str:
    config = {
        # The customer number is part of the key, so histories never cross accounts.
        "configurable": {"thread_id": f"{customer_id}:{conversation_id}"},
        "recursion_limit": 10,  # stops a runaway tool loop
    }
    result = agent.invoke(
        {"messages": [HumanMessage(question)], "customer_id": customer_id}, config
    )
    return result["messages"][-1].content
