"""The web app: it waits for requests and sends back replies."""
import logging
import os
import secrets
from datetime import date
from pathlib import Path
from uuid import uuid4

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse
from fastapi.security import APIKeyHeader
from fastapi.staticfiles import StaticFiles
from groq import RateLimitError
from pydantic import BaseModel, Field

from app import limits, refunds
from app.agent import ask
from app.db import connect

app = FastAPI(title="Customer Support Agent")
log = logging.getLogger(__name__)
staff_header = APIKeyHeader(name="X-Admin-Token", auto_error=False)


@app.middleware("http")
async def always_revalidate(request, call_next):
    """Make the browser check for a newer page instead of reusing a saved copy."""
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-cache"
    return response



class ChatRequest(BaseModel):
    # Demo only: stands in for a real login, so anyone can pick any customer.
    customer_id: int = Field(ge=1, examples=[1])
    message: str = Field(min_length=1, max_length=1000, examples=["Where is my order 1001?"])
    # Leave out to start a new chat; send back the returned value to continue it.
    conversation_id: str | None = Field(default=None, max_length=64, examples=[None])


def visitor_of(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def staff_only(request: Request, token: str | None = Depends(staff_header)) -> None:
    visitor = visitor_of(request)
    # Checked before the password, so a blocked guesser learns nothing more.
    if limits.WRONG_PASSWORDS.full(visitor):
        raise HTTPException(429, "Too many wrong passwords. Try again in 15 minutes.")
    expected = os.getenv("ADMIN_TOKEN", "")
    # No password configured means nobody gets in.
    if not expected or not token or not secrets.compare_digest(token.encode(), expected.encode()):
        if token:
            limits.WRONG_PASSWORDS.add(visitor)
        raise HTTPException(401, "Staff password required.")


STATIC = Path(__file__).resolve().parent / "static"
app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.get("/")
def chat_page():
    return FileResponse(STATIC / "index.html")


@app.get("/staff")
def staff_page():
    # The page itself holds no data; everything on it needs the staff password.
    return FileResponse(STATIC / "staff.html")


@app.get("/customers")
def demo_customers():
    """For the demo's customer picker only. A real shop would use a login."""
    with connect() as conn:
        return conn.execute(
            "SELECT c.id, c.name, json_agg(json_build_object("
            "         'id', o.id, 'item', o.item, 'amount', o.amount, 'status', o.status,"
            "         'ordered_on', o.ordered_on, 'delivered_on', o.delivered_on,"
            "         'final_sale', o.final_sale, 'refund_status', r.status"
            "       ) ORDER BY o.ordered_on DESC, o.id) AS orders "
            "FROM customers c "
            "JOIN orders o ON o.customer_id = c.id "
            "LEFT JOIN refund_requests r ON r.order_id = o.id "
            "GROUP BY c.id ORDER BY c.id"
        ).fetchall()


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/chat")
def chat(request: ChatRequest, http_request: Request):
    if not limits.allow_chat(visitor_of(http_request)):
        raise HTTPException(429, "You have reached the message limit for this demo. "
                                 "Please try again later.")
    conversation_id = request.conversation_id or uuid4().hex
    try:
        answer = ask(request.message, request.customer_id, conversation_id)
    except RateLimitError:
        log.warning("AI usage limit reached")
        raise HTTPException(429, "The assistant has reached its AI usage limit, so it cannot "
                                 "reply right now. Please try again later.")
    except Exception:
        # Full details go to the terminal; the customer sees a plain message.
        log.exception("chat failed")
        raise HTTPException(503, "The assistant is unavailable. Please try again.")
    return {"answer": answer, "conversation_id": conversation_id}


@app.get("/admin/refunds", dependencies=[Depends(staff_only)])
def list_pending_refunds():
    return refunds.pending_requests()


def decide_or_404(request_id: int, approve: bool):
    result = refunds.decide(request_id, approve)
    if not result:
        raise HTTPException(404, "No pending refund request with that number.")
    return result


@app.post("/admin/refunds/{request_id}/approve", dependencies=[Depends(staff_only)])
def approve_refund(request_id: int):
    return decide_or_404(request_id, approve=True)


@app.post("/admin/refunds/{request_id}/reject", dependencies=[Depends(staff_only)])
def reject_refund(request_id: int):
    return decide_or_404(request_id, approve=False)


@app.get("/admin/orders", dependencies=[Depends(staff_only)])
def all_orders():
    """Every order with its customer, refund status and what the rules would say."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT o.*, c.name AS customer, c.email, r.status AS refund_status, "
            "       r.reason AS refund_reason, r.created_at AS refund_requested_at, "
            "       r.decided_at AS refund_decided_at "
            "FROM orders o "
            "JOIN customers c ON c.id = o.customer_id "
            "LEFT JOIN refund_requests r ON r.order_id = o.id "
            "ORDER BY o.id"
        ).fetchall()
    for row in rows:
        problem = refunds.why_not_refundable(row, row["refund_status"] is not None, date.today())
        row["refund_check"] = problem or "Allowed"
    return rows


@app.get("/admin/policies", dependencies=[Depends(staff_only)])
def all_policies():
    with connect() as conn:
        return conn.execute("SELECT topic, body FROM policies ORDER BY topic").fetchall()


@app.get("/admin/log", dependencies=[Depends(staff_only)])
def action_log():
    with connect() as conn:
        return conn.execute("SELECT * FROM action_log ORDER BY id DESC LIMIT 100").fetchall()
