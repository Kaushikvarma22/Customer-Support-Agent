"""Saved chat conversations.

Every conversation belongs to one owner, such as "customer:1" or "staff:0". All
reads filter by owner, so one person cannot open another's chats.
"""
from app.db import connect


def save(owner: str, conversation_id: str, question: str, answer: str) -> None:
    with connect() as conn:
        for role, body in (("user", question), ("agent", answer)):
            conn.execute(
                "INSERT INTO chat_messages (owner, conversation_id, role, body) "
                "VALUES (%s, %s, %s, %s)",
                (owner, conversation_id, role, body),
            )


def conversations(owner: str) -> list[dict]:
    """This owner's chats, the most recently used first. The title is the first question."""
    with connect() as conn:
        return conn.execute(
            "SELECT conversation_id AS id, left((array_agg(body ORDER BY id))[1], 60) AS title, "
            "       max(at) AS last_at "
            "FROM chat_messages WHERE owner = %s "
            "GROUP BY conversation_id ORDER BY max(id) DESC LIMIT 30",
            (owner,),
        ).fetchall()


def messages(owner: str, conversation_id: str) -> list[dict]:
    with connect() as conn:
        return conn.execute(
            "SELECT role, body, at FROM chat_messages "
            "WHERE owner = %s AND conversation_id = %s ORDER BY id",
            (owner, conversation_id),
        ).fetchall()
