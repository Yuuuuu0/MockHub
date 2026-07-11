"""SQLite repository for MockHub mock endpoint definitions."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
import sqlite3

import aiosqlite

from app.config import settings


DB_DIR = settings.data_dir
DB_PATH = settings.database_path
MAX_MOCKS = settings.max_mocks

_initialized = False


class DuplicatePathError(Exception):
    """Raised when a mock endpoint path already exists."""


class MockLimitReachedError(Exception):
    """Raised when inserting a mock would exceed the configured capacity."""


async def _open_connection() -> aiosqlite.Connection:
    """Open a configured SQLite connection with row mapping and a write wait timeout."""
    connection = await aiosqlite.connect(str(DB_PATH))
    try:
        connection.row_factory = aiosqlite.Row
        await connection.execute("PRAGMA busy_timeout = 5000")
        return connection
    except Exception:
        await connection.close()
        raise


async def initialize_database() -> None:
    """Create the existing schema and capacity trigger once without changing stored rows."""
    global _initialized
    if _initialized:
        return

    DB_DIR.mkdir(parents=True, exist_ok=True)
    connection = await _open_connection()
    try:
        await connection.execute("PRAGMA journal_mode = WAL")
        await connection.execute(
            """
            CREATE TABLE IF NOT EXISTS mocks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                path TEXT NOT NULL UNIQUE,
                response_body TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            )
            """
        )
        cursor = await connection.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'limit_mocks_count'"
        )
        trigger_row = await cursor.fetchone()
        expected_limit_clause = f">= {MAX_MOCKS}"
        if trigger_row and expected_limit_clause not in (trigger_row["sql"] or ""):
            await connection.execute("DROP TRIGGER limit_mocks_count")
        await connection.execute(
            f"""
            CREATE TRIGGER IF NOT EXISTS limit_mocks_count
            BEFORE INSERT ON mocks
            WHEN (SELECT COUNT(*) FROM mocks) >= {MAX_MOCKS}
            BEGIN
                SELECT RAISE(ABORT, 'mock api limit reached');
            END;
            """
        )
        await connection.commit()
        _initialized = True
    finally:
        await connection.close()


async def healthcheck() -> bool:
    """Verify that the database is reachable and the mocks table can be queried."""
    async with _connection() as connection:
        cursor = await connection.execute("SELECT 1 FROM mocks LIMIT 1")
        await cursor.fetchone()
        return True


@asynccontextmanager
async def _connection() -> AsyncIterator[aiosqlite.Connection]:
    """Yield a short-lived initialized database connection and always close it."""
    await initialize_database()
    connection = await _open_connection()
    try:
        yield connection
    finally:
        await connection.close()


def _translate_integrity_error(error: sqlite3.IntegrityError, path: str) -> Exception:
    """Translate SQLite constraint messages into stable repository exceptions."""
    message = str(error)
    if "mock api limit reached" in message:
        return MockLimitReachedError()
    if "UNIQUE constraint failed: mocks.path" in message:
        return DuplicatePathError(path)
    return error


async def list_mocks() -> list[dict]:
    """Return all mock definitions ordered predictably by name and id."""
    async with _connection() as connection:
        cursor = await connection.execute(
            """
            SELECT id, name, path, response_body, created_at, updated_at
            FROM mocks
            ORDER BY name COLLATE NOCASE, id
            """
        )
        rows = await cursor.fetchall()
        return [dict(row) for row in rows]


async def count_mocks() -> int:
    """Return the current number of persisted mock definitions."""
    async with _connection() as connection:
        cursor = await connection.execute("SELECT COUNT(*) AS total FROM mocks")
        row = await cursor.fetchone()
        return int(row["total"])


async def get_mock_by_path(path: str) -> dict | None:
    """Return the mock matching an exact normalized route path, or None."""
    async with _connection() as connection:
        cursor = await connection.execute(
            """
            SELECT id, name, path, response_body, created_at, updated_at
            FROM mocks
            WHERE path = ?
            """,
            (path,),
        )
        row = await cursor.fetchone()
        return dict(row) if row else None


async def create_mock(name: str, path: str, response_body: str) -> dict:
    """Insert a mock definition and return its persisted representation."""
    async with _connection() as connection:
        try:
            cursor = await connection.execute(
                "INSERT INTO mocks (name, path, response_body) VALUES (?, ?, ?)",
                (name, path, response_body),
            )
            await connection.commit()
        except sqlite3.IntegrityError as error:
            await connection.rollback()
            raise _translate_integrity_error(error, path) from error

        mock_id = cursor.lastrowid
        cursor = await connection.execute(
            """
            SELECT id, name, path, response_body, created_at, updated_at
            FROM mocks
            WHERE id = ?
            """,
            (mock_id,),
        )
        return dict(await cursor.fetchone())


async def update_mock(mock_id: int, name: str, path: str, response_body: str) -> dict | None:
    """Update a mock definition and return it, or None when the id is absent."""
    async with _connection() as connection:
        try:
            cursor = await connection.execute(
                """
                UPDATE mocks
                SET name = ?, path = ?, response_body = ?, updated_at = datetime('now')
                WHERE id = ?
                """,
                (name, path, response_body, mock_id),
            )
            await connection.commit()
        except sqlite3.IntegrityError as error:
            await connection.rollback()
            raise _translate_integrity_error(error, path) from error

        if cursor.rowcount == 0:
            return None
        cursor = await connection.execute(
            """
            SELECT id, name, path, response_body, created_at, updated_at
            FROM mocks
            WHERE id = ?
            """,
            (mock_id,),
        )
        return dict(await cursor.fetchone())


async def delete_mock(mock_id: int) -> bool:
    """Delete one mock by id and report whether a row was removed."""
    async with _connection() as connection:
        cursor = await connection.execute("DELETE FROM mocks WHERE id = ?", (mock_id,))
        await connection.commit()
        return cursor.rowcount > 0


async def delete_mocks(mock_ids: list[int]) -> int:
    """Delete unique mock ids in one statement and return the removed row count."""
    unique_ids = sorted(set(mock_ids))
    if not unique_ids:
        return 0

    async with _connection() as connection:
        placeholders = ",".join("?" for _ in unique_ids)
        cursor = await connection.execute(
            f"DELETE FROM mocks WHERE id IN ({placeholders})",
            tuple(unique_ids),
        )
        await connection.commit()
        return cursor.rowcount
