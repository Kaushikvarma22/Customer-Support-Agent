"""Bring an existing database up to date without deleting anything.

    python -m scripts.migrate
"""
from app.db import connect, create_tables
from scripts.seed import POLICIES


def main() -> None:
    with connect() as conn:
        create_tables(conn)
        for topic, body in POLICIES:
            conn.execute("UPDATE policies SET body = %s WHERE topic = %s", (body, topic))
    print("OK  database is up to date")


if __name__ == "__main__":
    main()
