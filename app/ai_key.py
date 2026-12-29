"""Tidies the Groq API key and describes AI failures without revealing it."""
import os
import re
import unicodedata

import groq


class MissingKey(RuntimeError):
    pass


def clean_key(raw: str) -> str:
    """Remove what often comes along when a key is pasted: spaces, line breaks,
    invisible characters, quotes, or a leading "GROQ_API_KEY=" or "Bearer"."""
    key = "".join(c for c in raw if unicodedata.category(c) != "Cf").strip()
    key = re.sub(r"^(export\s+)?GROQ_API_KEY\s*[=:]\s*", "", key)
    key = re.sub(r"^Bearer\s+", "", key, flags=re.IGNORECASE)
    return "".join(key.split()).strip("\"'`“”‘’")


def groq_key() -> str:
    key = clean_key(os.getenv("GROQ_API_KEY", ""))
    if not key:
        raise MissingKey("GROQ_API_KEY is not set")
    return key


def failure_code(error: Exception) -> str | None:
    """A short, fixed label for a failed AI call, or None for other errors.

    Only labels and class names are used: the text of some of these errors
    contains the API key.
    """
    if isinstance(error, MissingKey):
        return "key-missing"
    if isinstance(error, groq.AuthenticationError):
        return "key-rejected"
    if isinstance(error, groq.APIConnectionError):
        names, cause = [], error.__cause__
        while cause is not None and len(names) < 4:
            names.append(type(cause).__name__)
            cause = cause.__cause__ or cause.__context__
        return "connection-" + ("-".join(names) or type(error).__name__)
    if isinstance(error, groq.APIStatusError):
        return f"groq-status-{error.status_code}"
    return None
