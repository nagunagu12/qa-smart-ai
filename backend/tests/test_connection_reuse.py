"""Per-thread connection reuse must keep the semantics of opening and closing connections."""
import threading

import pytest
pytestmark = pytest.mark.sqlite_only  # SQLite connection reuse, file locking and legacy schemas

from backend.app import database


@pytest.fixture
def db_path(tmp_path, monkeypatch):
    path = tmp_path / "pool.sqlite3"
    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(path))
    first = database.get_connection()
    first.execute("CREATE TABLE items (value TEXT)")
    first.commit()
    first.close()
    return path


def test_closed_connection_is_reused_in_the_same_thread(db_path):
    first = database.get_connection()
    first.close()
    second = database.get_connection()
    try:
        assert second is first
    finally:
        second.close()


def test_uncommitted_changes_are_discarded_when_a_connection_is_returned(db_path):
    writer = database.get_connection()
    writer.execute("INSERT INTO items VALUES ('uncommitted')")
    assert writer.in_transaction
    writer.close()  # same contract as a real close: uncommitted work is rolled back

    reader = database.get_connection()
    try:
        assert not reader.in_transaction
        assert reader.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 0
    finally:
        reader.close()


def test_nested_checkouts_get_distinct_connections(db_path):
    outer = database.get_connection()
    inner = database.get_connection()
    try:
        assert inner is not outer
    finally:
        inner.close()
        outer.close()


def test_connections_are_never_shared_between_threads(db_path):
    main = database.get_connection()
    main.close()
    seen = []

    def worker():
        connection = database.get_connection()
        seen.append(connection)
        connection.execute("SELECT 1").fetchone()  # would raise if created in another thread
        connection.close()

    thread = threading.Thread(target=worker)
    thread.start()
    thread.join()
    assert seen and seen[0] is not main


def test_foreign_keys_are_enforced_on_every_checkout(db_path):
    connection = database.get_connection()
    connection.execute("PRAGMA foreign_keys = OFF")
    connection.close()
    again = database.get_connection()
    try:
        assert again.execute("PRAGMA foreign_keys").fetchone()[0] == 1
    finally:
        again.close()


def test_a_different_database_path_gets_its_own_connection(db_path, tmp_path, monkeypatch):
    first = database.get_connection()
    first.close()
    monkeypatch.setenv("QA_SMART_AI_DATABASE_PATH", str(tmp_path / "other.sqlite3"))
    other = database.get_connection()
    try:
        assert other is not first
        assert other.execute("SELECT name FROM sqlite_master WHERE name = 'items'").fetchone() is None
    finally:
        other.close()
