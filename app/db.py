"""Database connection, table definitions and the action log."""
import os

import psycopg
from dotenv import load_dotenv
from psycopg import sql
from psycopg.rows import dict_row

load_dotenv()

SCHEMA = """
CREATE TABLE IF NOT EXISTS customers (
    id     INTEGER PRIMARY KEY,
    name   TEXT NOT NULL,
    email  TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS orders (
    id            INTEGER PRIMARY KEY,
    customer_id   INTEGER NOT NULL REFERENCES customers (id),
    item          TEXT NOT NULL,
    amount        NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
    status        TEXT NOT NULL CHECK (status IN ('processing', 'shipped', 'delivered')),
    ordered_on    DATE NOT NULL,
    delivered_on  DATE,
    final_sale    BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS policies (
    topic  TEXT PRIMARY KEY,
    body   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS refund_requests (
    id          SERIAL PRIMARY KEY,
    order_id    INTEGER NOT NULL REFERENCES orders (id),
    reason      TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'approved', 'rejected')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at  TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS action_log (
    id           SERIAL PRIMARY KEY,
    at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor        TEXT NOT NULL CHECK (actor IN ('agent', 'staff')),
    action       TEXT NOT NULL,
    customer_id  BIGINT,
    order_id     BIGINT,  -- not a foreign key: wrong order numbers are logged too
    detail       TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS chat_messages (
    id               SERIAL PRIMARY KEY,
    owner            TEXT NOT NULL,
    conversation_id  TEXT NOT NULL,
    role             TEXT NOT NULL CHECK (role IN ('user', 'agent')),
    body             TEXT NOT NULL,
    at               TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_messages_by_owner ON chat_messages (owner, conversation_id);

-- Changes since the first version. Safe to run again, and they keep existing data.
ALTER TABLE refund_requests ADD COLUMN IF NOT EXISTS staff_note TEXT NOT NULL DEFAULT '';
ALTER TABLE refund_requests ADD COLUMN IF NOT EXISTS staff_message TEXT NOT NULL DEFAULT '';
ALTER TABLE refund_requests DROP CONSTRAINT IF EXISTS refund_requests_order_id_key;
-- The database itself refuses a second request while one is waiting or approved.
CREATE UNIQUE INDEX IF NOT EXISTS one_open_refund_per_order
    ON refund_requests (order_id) WHERE status <> 'rejected';
ALTER TABLE action_log DROP CONSTRAINT IF EXISTS action_log_actor_check;
ALTER TABLE action_log ADD CONSTRAINT action_log_actor_check
    CHECK (actor IN ('agent', 'staff', 'customer'));

-- The newest request for each order, and how many there have been.
DROP VIEW IF EXISTS latest_refunds;
CREATE VIEW latest_refunds AS
    SELECT DISTINCT ON (order_id) *, count(*) OVER (PARTITION BY order_id) AS attempts
    FROM refund_requests
    ORDER BY order_id, id DESC;
"""


def connect() -> psycopg.Connection:
    """Open a connection. Rows come back as dictionaries."""
    conn = psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row, connect_timeout=20)
    schema = os.getenv("DB_SCHEMA")
    if schema:
        # The tests use this so they never touch the shop's data. LOCAL lasts for
        # this transaction only, which is safe with Neon's shared connections.
        conn.execute(sql.SQL("SET LOCAL search_path TO {}").format(sql.Identifier(schema)))
    return conn


def create_tables(conn: psycopg.Connection) -> None:
    conn.execute(SCHEMA)


def log_action(conn, actor, action, customer_id=None, order_id=None, detail="") -> None:
    """Record what was done. Uses the caller's transaction, so both save or neither."""
    conn.execute(
        "INSERT INTO action_log (actor, action, customer_id, order_id, detail) "
        "VALUES (%s, %s, %s, %s, %s)",
        (actor, action, customer_id, order_id, detail),
    )
