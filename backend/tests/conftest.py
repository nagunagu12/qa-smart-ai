"""Shared test configuration.

Business-rule tests run as an authenticated Admin so they keep testing module behaviour.
Security tests mark themselves with ``pytestmark = pytest.mark.real_auth`` to exercise the real
session cookie, CSRF and role checks end to end.
"""
import os
import uuid
from urllib.parse import urlsplit, urlunsplit

import pytest

from backend.app.main import app
from backend.app.security import Principal, current_principal


TEST_ADMIN = Principal(
    user_id=0,
    email="synthetic.admin@example.test",
    display_name="Synthetic Admin",
    role="Admin",
    must_change_password=False,
    token_hash="test-session",
    csrf_token="test-csrf",
    workspace_id=1,
    workspace_name="Default workspace",
    workspace_storage="main",
    workspace_role="Manager",
)


def pytest_configure(config):
    config.addinivalue_line("markers", "real_auth: run with real authentication (no Admin override)")
    config.addinivalue_line("markers", "sqlite_only: inspects SQLite files directly; skipped on PostgreSQL")
    config.addinivalue_line("markers", "postgres_only: needs a PostgreSQL server")


# PostgreSQL runs: set QA_SMART_AI_TEST_DATABASE_URL to a server URL whose user may create databases.
# Every test then gets its own new, empty database, dropped afterwards. Nothing else is touched.
TEST_SERVER_URL = os.environ.get("QA_SMART_AI_TEST_DATABASE_URL", "").strip()


def pytest_collection_modifyitems(config, items):
    for item in items:
        if TEST_SERVER_URL and item.get_closest_marker("sqlite_only"):
            item.add_marker(pytest.mark.skip(reason="SQLite-specific; PostgreSQL equivalent covered separately"))
        if not TEST_SERVER_URL and item.get_closest_marker("postgres_only"):
            item.add_marker(pytest.mark.skip(reason="set QA_SMART_AI_TEST_DATABASE_URL to run PostgreSQL tests"))


def control_db():
    """Connection to the account (control) data, on whichever database the test runs."""
    from backend.app.database import control_connection_scope

    return control_connection_scope()


def workspace_db(storage: str = "main"):
    """Connection to one workspace's QA data, on whichever database the test runs."""
    from backend.app.database import connection_scope, workspace_database_path

    return connection_scope(workspace_database_path(storage))


def database_text(sqlite_path) -> str:
    """Every stored value as text: the SQLite file's dump, or all rows of all PostgreSQL schemas."""
    from backend.app.database import database_url, is_postgres

    if not is_postgres():
        import sqlite3

        connection = sqlite3.connect(sqlite_path)
        try:
            return "\n".join(connection.iterdump())
        finally:
            connection.close()
    import psycopg

    lines = []
    with psycopg.connect(database_url(), autocommit=True) as connection:
        tables = connection.execute(
            "SELECT table_schema, table_name FROM information_schema.tables "
            "WHERE table_schema NOT IN ('pg_catalog', 'information_schema')").fetchall()
        for schema, table in tables:
            lines += [repr(row) for row in connection.execute(f'SELECT * FROM "{schema}"."{table}"')]
    return "\n".join(lines)


@pytest.fixture(scope="session")
def _postgres_test_database():
    """One new database for the whole run (dropped at the end); emptied before every test."""
    if not TEST_SERVER_URL:
        yield None
        return
    import psycopg

    name = f"qa_test_{uuid.uuid4().hex[:16]}"
    with psycopg.connect(TEST_SERVER_URL, autocommit=True) as admin:
        admin.execute(f'CREATE DATABASE "{name}"')
    try:
        yield urlunsplit(urlsplit(TEST_SERVER_URL)._replace(path=f"/{name}"))
    finally:
        from backend.app import pg

        pg.close_pools()
        with psycopg.connect(TEST_SERVER_URL, autocommit=True) as admin:
            admin.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')


def _reset_postgres(url: str) -> None:
    """Drop every schema and forget everything cached about it, so each test starts empty."""
    import psycopg

    from backend.app import auth_store, pg, reports_store

    pg.close_pools()
    auth_store._initialized.clear()
    auth_store.clear_session_cache()
    reports_store._initialized_sources.clear()
    with psycopg.connect(url, autocommit=True) as connection:
        schemas = [row[0] for row in connection.execute(
            "SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' "
            "AND nspname <> 'information_schema'")]
        for schema in schemas:
            connection.execute(f'DROP SCHEMA "{schema}" CASCADE')
        connection.execute("CREATE SCHEMA public")


@pytest.fixture(autouse=True)
def _isolated_postgres_database(monkeypatch, _postgres_test_database):
    if not _postgres_test_database:
        monkeypatch.delenv("QA_SMART_AI_DATABASE_URL", raising=False)  # never reach a real database
        yield
        return
    _reset_postgres(_postgres_test_database)
    monkeypatch.setenv("QA_SMART_AI_DATABASE_URL", _postgres_test_database)
    monkeypatch.setenv("QA_SMART_AI_PG_POOL_MIN", "2")  # pools are reopened for every test
    yield


@pytest.fixture(autouse=True)
def _authenticated_as_admin(request):
    if request.node.get_closest_marker("real_auth"):
        app.dependency_overrides.pop(current_principal, None)
        yield
        return
    app.dependency_overrides[current_principal] = lambda: TEST_ADMIN
    yield
    app.dependency_overrides.pop(current_principal, None)
