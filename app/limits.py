"""Simple limits on how often something may happen.

Counts are kept in memory, so they start again when the app restarts, and they
assume the app runs as a single process.
"""
import time
from collections import defaultdict, deque
from threading import Lock

MINUTE, DAY = 60, 24 * 60 * 60


class Limit:
    """Allow `most` events per `seconds` for each key."""

    def __init__(self, most: int, seconds: int):
        self.most, self.seconds = most, seconds
        self.events = defaultdict(deque)
        self.lock = Lock()

    def _recent(self, key: str) -> deque:
        events = self.events[key]
        oldest_allowed = time.monotonic() - self.seconds
        while events and events[0] <= oldest_allowed:
            events.popleft()
        return events

    def full(self, key: str) -> bool:
        with self.lock:
            return len(self._recent(key)) >= self.most

    def add(self, key: str) -> None:
        with self.lock:
            self._recent(key).append(time.monotonic())

    def clear(self) -> None:
        with self.lock:
            self.events.clear()


# Chat messages: per visitor, and for the whole site in case someone fakes addresses.
CHAT_PER_MINUTE = Limit(5, MINUTE)
CHAT_PER_DAY = Limit(30, DAY)
CHAT_SITE_PER_DAY = Limit(200, DAY)
# Wrong staff passwords, and wrong customer sign-ins, per visitor.
WRONG_PASSWORDS = Limit(5, 15 * MINUTE)
WRONG_LOGINS = Limit(5, 15 * MINUTE)


def allow_chat(visitor: str) -> bool:
    """Count one chat message, unless any of the chat limits is already used up."""
    checks = [(CHAT_PER_MINUTE, visitor), (CHAT_PER_DAY, visitor), (CHAT_SITE_PER_DAY, "site")]
    if any(limit.full(key) for limit, key in checks):
        return False
    for limit, key in checks:
        limit.add(key)
    return True


def reset() -> None:
    for limit in (CHAT_PER_MINUTE, CHAT_PER_DAY, CHAT_SITE_PER_DAY, WRONG_PASSWORDS,
                  WRONG_LOGINS):
        limit.clear()
