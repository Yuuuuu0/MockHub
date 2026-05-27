"""
SQLite persistence layer for MockHub.
Stores mock API definitions and provides CRUD operations.
"""

import aiosqlite
import os
from pathlib import Path

DB_DIR = Path(os.environ.get("MOCKHUB_DATA_DIR", "data"))
DB_PATH = DB_DIR / "mockhub.db"
MAX_MOCKS = 100


async def get_db() -> aiosqlite.Connection:
    """Return an aiosqlite connection, creating the table if needed."""
    DB_DIR.mkdir(parents=True, exist_ok=True)
    conn = await aiosqlite.connect(str(DB_PATH))
    conn.row_factory = aiosqlite.Row
    await conn.execute(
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
    await conn.execute("DROP TRIGGER IF EXISTS limit_mocks_count")
    await conn.execute(
        f"""
        CREATE TRIGGER limit_mocks_count
        BEFORE INSERT ON mocks
        WHEN (SELECT COUNT(*) FROM mocks) >= {MAX_MOCKS}
        BEGIN
            SELECT RAISE(ABORT, 'mock api limit reached');
        END;
        """
    )
    await conn.commit()
    return conn


async def list_mocks() -> list[dict]:
    """Return all mock API definitions ordered by name."""
    conn = await get_db()
    try:
        cursor = await conn.execute(
            "SELECT id, name, path, response_body, created_at, updated_at FROM mocks ORDER BY name"
        )
        rows = await cursor.fetchall()
        return [dict(row) for row in rows]
    finally:
        await conn.close()


async def count_mocks() -> int:
    """Return the number of configured mock API definitions."""
    conn = await get_db()
    try:
        cursor = await conn.execute("SELECT COUNT(*) AS total FROM mocks")
        row = await cursor.fetchone()
        return int(row["total"])
    finally:
        await conn.close()


async def get_mock_by_path(path: str) -> dict | None:
    """Find a mock by its route path. Returns None if not found."""
    conn = await get_db()
    try:
        cursor = await conn.execute(
            "SELECT id, name, path, response_body, created_at, updated_at FROM mocks WHERE path = ?",
            (path,),
        )
        row = await cursor.fetchone()
        return dict(row) if row else None
    finally:
        await conn.close()


async def create_mock(name: str, path: str, response_body: str) -> dict:
    """Insert a new mock and return the created record."""
    conn = await get_db()
    try:
        cursor = await conn.execute(
            "INSERT INTO mocks (name, path, response_body) VALUES (?, ?, ?)",
            (name, path, response_body),
        )
        await conn.commit()
        mock_id = cursor.lastrowid
        cursor = await conn.execute("SELECT * FROM mocks WHERE id = ?", (mock_id,))
        return dict(await cursor.fetchone())
    finally:
        await conn.close()


async def update_mock(mock_id: int, name: str, path: str, response_body: str) -> dict | None:
    """Update an existing mock. Returns the updated record or None."""
    conn = await get_db()
    try:
        cursor = await conn.execute(
            "UPDATE mocks SET name = ?, path = ?, response_body = ?, updated_at = datetime('now') WHERE id = ?",
            (name, path, response_body, mock_id),
        )
        await conn.commit()
        if cursor.rowcount == 0:
            return None
        cursor = await conn.execute("SELECT * FROM mocks WHERE id = ?", (mock_id,))
        return dict(await cursor.fetchone())
    finally:
        await conn.close()


async def delete_mock(mock_id: int) -> bool:
    """Delete a mock by id. Returns True if deleted, False if not found."""
    conn = await get_db()
    try:
        cursor = await conn.execute("DELETE FROM mocks WHERE id = ?", (mock_id,))
        await conn.commit()
        return cursor.rowcount > 0
    finally:
        await conn.close()


async def delete_mocks(mock_ids: list[int]) -> int:
    """Delete multiple mocks by id and return the number of deleted rows."""
    if not mock_ids:
        return 0

    conn = await get_db()
    try:
        placeholders = ",".join("?" for _ in mock_ids)
        cursor = await conn.execute(
            f"DELETE FROM mocks WHERE id IN ({placeholders})",
            tuple(mock_ids),
        )
        await conn.commit()
        return cursor.rowcount
    finally:
        await conn.close()
