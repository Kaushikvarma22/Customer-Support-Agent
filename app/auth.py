"""Customer and staff sign-in.

Demo only: every customer shares one password, set in CUSTOMER_PASSWORD. A real
shop would store a separate, hashed password for each customer.

After signing in, the browser holds a signed cookie. The signature stops anyone
editing it. The signing key comes from the app settings, so a restart or a page
reload leaves a still-valid cookie working.
"""
import hashlib
import hmac
import os
import secrets
import time

from fastapi import HTTPException, Request

COOKIE = "session"
STAFF_COOKIE = "staff"
LASTS = 8 * 60 * 60  # seconds


def password_is_right(password: str) -> bool:
    expected = os.getenv("CUSTOMER_PASSWORD", "")
    # No password configured means nobody gets in.
    return bool(expected) and secrets.compare_digest(password.encode(), expected.encode())


def staff_password_is_right(password: str) -> bool:
    expected = os.getenv("ADMIN_TOKEN", "")
    return bool(expected) and secrets.compare_digest(password.encode(), expected.encode())


def _key() -> bytes:
    # Read at request time: the settings file is loaded after this module is imported.
    secret = os.getenv("SESSION_SECRET", "").strip()
    if not secret:
        secret = os.getenv("CUSTOMER_PASSWORD", "") + "\n" + os.getenv("ADMIN_TOKEN", "")
    return hashlib.sha256(("support-agent:" + secret).encode()).digest()


def _sign(value: str) -> str:
    return hmac.new(_key(), value.encode(), hashlib.sha256).hexdigest()


def _token(value: str, lasts: int) -> str:
    signed = f"{value}.{int(time.time()) + lasts}"
    return f"{signed}.{_sign(signed)}"


def _opened(token: str) -> str | None:
    """The signed value, or None when the cookie is missing, edited or expired."""
    value, _, signature = token.rpartition(".")
    if not value or not secrets.compare_digest(signature.encode(), _sign(value).encode()):
        return None
    name, _, expires = value.rpartition(".")
    if not name or not expires.isdigit() or int(expires) <= time.time():
        return None
    return name


def make_token(customer_id: int, lasts: int = LASTS) -> str:
    return _token(str(customer_id), lasts)


def make_staff_token(lasts: int = LASTS) -> str:
    return _token("staff", lasts)


def signed_in_customer(request: Request) -> int:
    """The customer number from a genuine, unexpired cookie, or a 401 error."""
    name = _opened(request.cookies.get(COOKIE, ""))
    if name and name.isdigit():
        return int(name)
    raise HTTPException(401, "Please sign in.")


def signed_in_staff(request: Request) -> bool:
    return _opened(request.cookies.get(STAFF_COOKIE, "")) == "staff"
