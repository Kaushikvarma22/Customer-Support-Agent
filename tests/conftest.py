"""Shared test setup. Tests use their own database schema, never the shop's data."""
import os

import pytest
from dotenv import load_dotenv

load_dotenv()
TEST_SCHEMA = "test_support"
os.environ["DB_SCHEMA"] = TEST_SCHEMA
os.environ["ADMIN_TOKEN"] = "test-staff-password"
os.environ["CUSTOMER_PASSWORD"] = "test-customer-password"

from app import limits  # noqa: E402  (must come after the settings above)
from app.db import connect  # noqa: E402
from scripts import seed  # noqa: E402

STAFF = {"X-Admin-Token": os.environ["ADMIN_TOKEN"]}


@pytest.fixture(autouse=True)
def fresh_limits():
    """One test's requests must not count against the next one."""
    limits.reset()


@pytest.fixture
def db():
    """A fresh copy of the made-up data for one test."""
    with connect() as conn:
        conn.execute(f"CREATE SCHEMA IF NOT EXISTS {TEST_SCHEMA}")
        current = conn.execute("SELECT current_schema() AS s").fetchone()["s"]
        # Safety stop: seeding deletes tables, so be certain where we are.
        assert current == TEST_SCHEMA, "refusing to reset data outside the test schema"
    seed.main()


def query(statement, *values):
    with connect() as conn:
        return conn.execute(statement, values).fetchall()
