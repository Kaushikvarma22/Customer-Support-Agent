"""Customer sign-in.

Demo only: every customer shares one password, set in CUSTOMER_PASSWORD. A real
shop would store a separate, hashed password for each customer.

After signing in, the browser holds a signed cookie naming the customer. The
signature stops anyone editing it to become someone else.
"""
import hashlib
import hmac
import os
import secrets
import time

from fastapi import HTTPException, Request

COOKIE = "session"
LASTS = 8 * 60 * 60  # seconds
# A new key each time the app starts, so a restart signs everyone out.
KEY = secrets.token_bytes(32)


def password_is_right(password: str) -> bool:
    expected = os.getenv("CUSTOMER_PASSWORD", "")
    # No password configured means nobody gets in.
    return bool(expected) and secrets.compare_digest(password.encode(), expected.encode())


def _sign(value: str) -> str:
    return hmac.new(KEY, value.encode(), hashlib.sha256).hexdigest()


def make_token(customer_id: int, lasts: int = LASTS) -> str:
    value = f"{customer_id}.{int(time.time()) + lasts}"
    return f"{value}.{_sign(value)}"


def signed_in_customer(request: Request) -> int:
    """The customer number from a genuine, unexpired cookie, or a 401 error."""
    token = request.cookies.get(COOKIE, "")
    value, _, signature = token.rpartition(".")
    if value and secrets.compare_digest(signature.encode(), _sign(value).encode()):
        customer_id, expires = value.split(".")
        if int(expires) > time.time():
            return int(customer_id)
    raise HTTPException(401, "Please sign in.")
