"""The web app: it waits for requests and sends back replies."""
import logging
import os
import secrets
from datetime import date
from pathlib import Path
from uuid import uuid4

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse
from fastapi.security import APIKeyHeader
from fastapi.staticfiles import StaticFiles
from groq import RateLimitError
from pydantic import BaseModel, Field

from app import auth, history, limits, refunds
from app.agent import ask, ask_as_staff
from app.ai_key import failure_code
from app.db import connect, log_action

app = FastAPI(title="Customer Support Agent")
log = logging.getLogger(__name__)
staff_header = APIKeyHeader(name="X-Admin-Token", auto_error=False)


@app.middleware("http")
async def always_revalidate(request, call_next):
    """Make the browser check for a newer page instead of reusing a saved copy."""
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-cache"
    return response



class LoginRequest(BaseModel):
    username: str = Field(max_length=200, examples=["Asha Rao"])
    password: str = Field(max_length=200)


class StaffLoginRequest(BaseModel):
    password: str = Field(max_length=200)


class ChatRequest(BaseModel):
    # No customer number here: it comes from the sign-in, never from the request.
    message: str = Field(min_length=1, max_length=1000, examples=["Where is my order 1001?"])
    # Leave out to start a new chat; send back the returned value to continue it.
    conversation_id: str | None = Field(default=None, max_length=64, examples=[None])


class StaffChatRequest(ChatRequest):
    # Staff may choose, and 0 means all customers. The password is checked first.
    customer_id: int = Field(ge=0)


class RefundForm(BaseModel):
    order_id: int = Field(ge=1)
    explanation: str = Field(min_length=3, max_length=500)
    conversation_id: str | None = Field(default=None, max_length=64)


class Decision(BaseModel):
    note: str = Field(default="", max_length=500)


class StaffMessage(BaseModel):
    message: str = Field(min_length=3, max_length=500)


def visitor_of(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def cookie_flags(request: Request) -> dict:
    return {"httponly": True, "samesite": "strict", "secure": request.url.scheme == "https", "path": "/"}


def staff_only(request: Request, token: str | None = Depends(staff_header)) -> None:
    visitor = visitor_of(request)
    # Checked before the password, so a blocked guesser learns nothing more.
    if limits.WRONG_PASSWORDS.full(visitor):
        raise HTTPException(429, "Too many wrong passwords. Try again in 15 minutes.")
    # A signed cookie keeps the staff member signed in after the page is reloaded.
    if auth.signed_in_staff(request):
        return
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


@app.post("/login")
def login(details: LoginRequest, request: Request, response: Response):
    visitor = visitor_of(request)
    if limits.WRONG_LOGINS.full(visitor):
        raise HTTPException(429, "Too many wrong attempts. Try again in 15 minutes.")
    customer = None
    if auth.password_is_right(details.password):
        with connect() as conn:
            # The username is the customer's name; capitals and extra spaces are ignored.
            matches = conn.execute(
                "SELECT id FROM customers WHERE lower(name) = %s",
                (" ".join(details.username.split()).lower(),),
            ).fetchall()
            # Two customers with one name could not be told apart, so neither gets in.
            customer = matches[0] if len(matches) == 1 else None
    if not customer:
        limits.WRONG_LOGINS.add(visitor)
        # The same message either way, so it does not reveal which names exist.
        raise HTTPException(401, "Wrong username or password.")
    response.set_cookie(
        auth.COOKIE, auth.make_token(customer["id"]), max_age=auth.LASTS, **cookie_flags(request),
    )
    return {"status": "signed in"}


@app.post("/logout")
def logout(request: Request, response: Response):
    response.delete_cookie(auth.COOKIE, **cookie_flags(request))
    return {"status": "signed out"}


@app.post("/staff/login")
def staff_login(details: StaffLoginRequest, request: Request, response: Response):
    visitor = visitor_of(request)
    if limits.WRONG_PASSWORDS.full(visitor):
        raise HTTPException(429, "Too many wrong passwords. Try again in 15 minutes.")
    if not auth.staff_password_is_right(details.password):
        limits.WRONG_PASSWORDS.add(visitor)
        raise HTTPException(401, "Staff password required.")
    response.set_cookie(
        auth.STAFF_COOKIE, auth.make_staff_token(), max_age=auth.LASTS, **cookie_flags(request),
    )
    return {"status": "signed in"}


@app.post("/staff/logout")
def staff_logout(request: Request, response: Response):
    response.delete_cookie(auth.STAFF_COOKIE, **cookie_flags(request))
    return {"status": "signed out"}


@app.get("/me")
def my_account(customer_id: int = Depends(auth.signed_in_customer)):
    """The signed-in customer's name and orders, and nobody else's."""
    with connect() as conn:
        customer = conn.execute(
            "SELECT name FROM customers WHERE id = %s", (customer_id,)
        ).fetchone()
        if not customer:
            raise HTTPException(401, "Please sign in.")
        orders = conn.execute(
            "SELECT o.id, o.item, o.amount, o.status, o.ordered_on, o.delivered_on, "
            "       o.final_sale, r.status AS refund_status, r.reason AS refund_reason, "
            "       r.staff_note, r.staff_message, r.attempts "
            "FROM orders o LEFT JOIN latest_refunds r ON r.order_id = o.id "
            "WHERE o.customer_id = %s ORDER BY o.ordered_on DESC, o.id",
            (customer_id,),
        ).fetchall()
    for order in orders:
        order["refund_problem"] = refunds.why_not_refundable(
            order, order["refund_status"], order["attempts"], date.today())
    return {"name": customer["name"], "orders": orders}


@app.post("/refunds")
def request_refund(form: RefundForm, customer_id: int = Depends(auth.signed_in_customer)):
    """The refund form: the same rules as the chat, without using the AI."""
    message = refunds.request_refund(customer_id, form.order_id, form.explanation,
                                     actor="customer")
    return saved_reply(customer_id, form, message)


@app.post("/refunds/details")
def add_refund_details(form: RefundForm, customer_id: int = Depends(auth.signed_in_customer)):
    result = refunds.add_details(customer_id, form.order_id, form.explanation)
    if result == "missing":
        raise HTTPException(404, "There is no waiting refund request for that order.")
    if result == "full":
        raise HTTPException(409, "You can send staff up to 6 messages about this request.")
    return saved_reply(customer_id, form,
                       "Your message was saved. Staff will see it with your request.")


def saved_reply(customer_id: int, form: RefundForm, message: str) -> dict:
    conversation_id = form.conversation_id or uuid4().hex
    history.save(f"customer:{customer_id}", conversation_id,
                 f"Order {form.order_id}: {form.explanation}", message)
    return {"message": message, "conversation_id": conversation_id}


@app.get("/chats")
def my_chats(customer_id: int = Depends(auth.signed_in_customer)):
    return history.conversations(f"customer:{customer_id}")


@app.get("/chats/{conversation_id}")
def my_chat(conversation_id: str, customer_id: int = Depends(auth.signed_in_customer)):
    return history.messages(f"customer:{customer_id}", conversation_id)


@app.get("/admin/chats", dependencies=[Depends(staff_only)])
def staff_chats(customer_id: int):
    return history.conversations(f"staff:{customer_id}")


@app.get("/admin/chats/{conversation_id}", dependencies=[Depends(staff_only)])
def staff_saved_chat(conversation_id: str, customer_id: int):
    return history.messages(f"staff:{customer_id}", conversation_id)


@app.get("/health")
def health():
    return {"status": "ok"}


def answer_chat(ask_agent, request: ChatRequest, http_request: Request, customer_id: int,
                owner: str):
    """Apply the limits, ask the agent and turn failures into plain messages."""
    if not limits.allow_chat(visitor_of(http_request)):
        raise HTTPException(429, "You have reached the message limit for this demo. "
                                 "Please try again later.")
    conversation_id = request.conversation_id or uuid4().hex
    try:
        answer = ask_agent(request.message, customer_id, conversation_id)
    except RateLimitError:
        log.warning("AI usage limit reached")
        raise HTTPException(429, "The assistant has reached its AI usage limit, so it cannot "
                                 "reply right now. Please try again later.")
    except Exception as error:
        # Details go to the terminal; the customer sees a plain message.
        code = failure_code(error)
        if code:
            # No traceback here: it can contain the API key.
            log.error("chat failed: %s", code)
        else:
            log.exception("chat failed")
        raise HTTPException(503, "The assistant is unavailable. Please try again.",
                            headers={"X-Error-Code": code or "internal"})
    history.save(owner, conversation_id, request.message, answer)
    return {"answer": answer, "conversation_id": conversation_id}


@app.post("/chat")
def chat(request: ChatRequest, http_request: Request,
         customer_id: int = Depends(auth.signed_in_customer)):
    return answer_chat(ask, request, http_request, customer_id, f"customer:{customer_id}")


@app.post("/admin/chat", dependencies=[Depends(staff_only)])
def staff_chat(request: StaffChatRequest, http_request: Request):
    with connect() as conn:
        if request.customer_id and not conn.execute(
                "SELECT 1 FROM customers WHERE id = %s", (request.customer_id,)).fetchone():
            raise HTTPException(404, "No customer with that number.")
        log_action(conn, "staff", "asked_assistant", request.customer_id or None)
    return answer_chat(ask_as_staff, request, http_request, request.customer_id,
                       f"staff:{request.customer_id}")


@app.get("/admin/refunds", dependencies=[Depends(staff_only)])
def list_pending_refunds():
    return refunds.pending_requests()


def decide_or_404(request_id: int, approve: bool, decision: Decision | None):
    result = refunds.decide(request_id, approve, decision.note if decision else "")
    if not result:
        raise HTTPException(404, "No pending refund request with that number.")
    return result


@app.post("/admin/refunds/{request_id}/message", dependencies=[Depends(staff_only)])
def message_customer(request_id: int, body: StaffMessage):
    if not refunds.message_customer(request_id, body.message.strip()):
        raise HTTPException(409, "A message can be sent once, and only while the request is waiting.")
    return {"status": "sent"}


@app.post("/admin/refunds/{request_id}/approve", dependencies=[Depends(staff_only)])
def approve_refund(request_id: int, decision: Decision | None = None):
    return decide_or_404(request_id, True, decision)


@app.post("/admin/refunds/{request_id}/reject", dependencies=[Depends(staff_only)])
def reject_refund(request_id: int, decision: Decision | None = None):
    return decide_or_404(request_id, False, decision)


@app.get("/admin/orders", dependencies=[Depends(staff_only)])
def all_orders():
    """Every order with its customer, refund status and what the rules would say."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT o.*, c.name AS customer, c.email, r.status AS refund_status, "
            "       r.reason AS refund_reason, r.created_at AS refund_requested_at, "
            "       r.decided_at AS refund_decided_at, r.staff_note, r.staff_message, r.attempts "
            "FROM orders o "
            "JOIN customers c ON c.id = o.customer_id "
            "LEFT JOIN latest_refunds r ON r.order_id = o.id "
            "ORDER BY o.id"
        ).fetchall()
    for row in rows:
        problem = refunds.why_not_refundable(row, row["refund_status"], row["attempts"], date.today())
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
