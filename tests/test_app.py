"""Integration and regression tests for MockHub's HTTP and SQLite behavior."""

import asyncio
import os
import sqlite3
import tempfile
import unittest
from unittest.mock import patch


TEST_DATA_DIR = tempfile.TemporaryDirectory(prefix="mockhub-test-")
os.environ["MOCKHUB_DATA_DIR"] = TEST_DATA_DIR.name
os.environ["MOCKHUB_ADMIN_PATH"] = "/test-admin"
os.environ["MOCKHUB_ADMIN_TOKEN"] = "test-token"

import httpx

from app import db
from app.config import _read_admin_path, settings
from app.main import app


AUTH_HEADERS = {"X-MockHub-Token": "test-token"}


class MockHubHttpTests(unittest.IsolatedAsyncioTestCase):
    """Exercise real ASGI routing, serialization, authentication, and persistence contracts."""

    async def asyncSetUp(self) -> None:
        """Create an isolated ASGI client and clear mocks before each test."""
        transport = httpx.ASGITransport(app=app)
        self.client = httpx.AsyncClient(transport=transport, base_url="http://testserver")
        mocks = await db.list_mocks()
        await db.delete_mocks([mock["id"] for mock in mocks])

    async def asyncTearDown(self) -> None:
        """Close the ASGI client after each test."""
        await self.client.aclose()

    async def create_mock(
        self,
        *,
        name: str = "用户列表",
        path: str = "/api/users",
        response_body: str = '{"ok": true}',
    ) -> httpx.Response:
        """Create one mock through the authenticated management API for test setup."""
        return await self.client.post(
            "/api/mocks",
            headers=AUTH_HEADERS,
            json={"name": name, "path": path, "response_body": response_body},
        )

    async def test_metadata_is_public_and_management_requires_token(self) -> None:
        """Expose safe UI metadata while rejecting missing or invalid admin tokens."""
        meta_response = await self.client.get("/api/meta")
        anonymous_response = await self.client.get("/api/mocks")
        invalid_response = await self.client.get(
            "/api/mocks",
            headers={"Authorization": "Bearer wrong-token"},
        )

        self.assertEqual(meta_response.status_code, 200)
        self.assertTrue(meta_response.json()["auth_required"])
        self.assertEqual(meta_response.json()["max_mocks"], settings.max_mocks)
        self.assertEqual(anonymous_response.status_code, 401)
        self.assertEqual(invalid_response.status_code, 401)

    async def test_management_workspace_and_static_assets_are_served(self) -> None:
        """Serve the refactored workspace, ES module entrypoint, styles, and favicon."""
        page, script, style, favicon = await asyncio.gather(
            self.client.get("/test-admin"),
            self.client.get("/static/scripts/main.js"),
            self.client.get("/static/styles/app.css"),
            self.client.get("/static/assets/favicon.svg"),
        )

        self.assertEqual(page.status_code, 200)
        self.assertIn("MockHub · API 工作台", page.text)
        self.assertEqual(script.status_code, 200)
        self.assertIn("initializeApplication", script.text)
        self.assertEqual(style.status_code, 200)
        self.assertEqual(favicon.status_code, 200)

    async def test_crud_runtime_methods_and_trailing_slash_fallback(self) -> None:
        """Cover CRUD plus all runtime methods and canonical trailing-slash lookup."""
        created_response = await self.create_mock(path="/edge/", response_body='{"value": 1}')
        self.assertEqual(created_response.status_code, 201)
        created = created_response.json()
        self.assertEqual(created["path"], "/edge")

        list_response = await self.client.get("/api/mocks", headers=AUTH_HEADERS)
        self.assertEqual(list_response.status_code, 200)
        self.assertEqual(len(list_response.json()), 1)

        for method in ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"]:
            runtime_response = await self.client.request(method, "/edge/")
            self.assertEqual(runtime_response.status_code, 200, method)
            self.assertEqual(runtime_response.json(), {"value": 1}, method)

        head_response = await self.client.head("/edge/")
        self.assertEqual(head_response.status_code, 200)
        self.assertEqual(head_response.content, b"")

        update_response = await self.client.put(
            f"/api/mocks/{created['id']}",
            headers=AUTH_HEADERS,
            json={"name": "边界接口", "path": "/edge", "response_body": "[1, 2, 3]"},
        )
        self.assertEqual(update_response.status_code, 200)
        self.assertEqual(update_response.json()["name"], "边界接口")

        delete_response = await self.client.delete(
            f"/api/mocks/{created['id']}",
            headers=AUTH_HEADERS,
        )
        self.assertEqual(delete_response.status_code, 200)
        self.assertEqual((await self.client.get("/edge")).status_code, 404)

    async def test_rejects_non_standard_json_and_invalid_paths(self) -> None:
        """Reject non-finite JSON numbers and unreachable or reserved route syntax."""
        invalid_json = await self.create_mock(path="/nan", response_body='{"value": NaN}')
        self.assertEqual(invalid_json.status_code, 400)

        invalid_paths = [
            "/api/mocks/shadow",
            "/api/meta/child",
            "/docs/oauth2-redirect",
            "/test-admin/child",
            "/path?query=1",
            "/path#fragment",
            "/path/{id}",
            "/path//child",
            "/path/../child",
            "/encoded%2Fpath",
        ]
        for index, invalid_path in enumerate(invalid_paths):
            response = await self.create_mock(name=f"invalid-{index}", path=invalid_path)
            self.assertEqual(response.status_code, 400, invalid_path)

    async def test_duplicate_not_found_and_batch_delete_contracts(self) -> None:
        """Return stable conflict/not-found statuses and deduplicate batch ids."""
        first = (await self.create_mock(name="A", path="/duplicate")).json()
        second = (await self.create_mock(name="B", path="/batch")).json()
        duplicate = await self.create_mock(name="C", path="/duplicate")
        missing_update = await self.client.put(
            "/api/mocks/999999",
            headers=AUTH_HEADERS,
            json={"name": "Missing", "path": "/missing", "response_body": "{}"},
        )
        batch = await self.client.request(
            "DELETE",
            "/api/mocks",
            headers=AUTH_HEADERS,
            json={"ids": [first["id"], first["id"], second["id"]]},
        )

        self.assertEqual(duplicate.status_code, 409)
        self.assertEqual(missing_update.status_code, 404)
        self.assertEqual(batch.status_code, 200)
        self.assertEqual(batch.json()["deleted_count"], 2)

    async def test_capacity_is_atomic_under_concurrent_creates(self) -> None:
        """Allow exactly the configured capacity when creates race concurrently."""
        async def create(index: int) -> int:
            response = await self.create_mock(name=f"Mock {index}", path=f"/mock-{index}")
            return response.status_code

        statuses = await asyncio.gather(*(create(index) for index in range(settings.max_mocks + 10)))
        self.assertEqual(statuses.count(201), settings.max_mocks)
        self.assertEqual(statuses.count(400), 10)

    async def test_parallel_reads_do_not_run_competing_schema_ddl(self) -> None:
        """Serve concurrent list requests without trigger races or database errors."""
        await self.create_mock()
        responses = await asyncio.gather(
            *(self.client.get("/api/mocks", headers=AUTH_HEADERS) for _ in range(100))
        )
        self.assertTrue(all(response.status_code == 200 for response in responses))

    async def test_healthcheck_queries_the_database(self) -> None:
        """Report ready only after a real database query succeeds."""
        response = await self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})

    async def test_historical_invalid_json_returns_explicit_server_error(self) -> None:
        """Keep legacy rows intact while surfacing invalid stored JSON without serialization crashes."""
        await db.create_mock("Legacy", "/legacy-invalid", '{"value": NaN}')
        response = await self.client.get("/legacy-invalid")
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.json(), {"error": "Mock response_body is invalid JSON"})

    async def test_database_schema_stays_compatible_with_version_one(self) -> None:
        """Keep the original table columns and user version unchanged during initialization."""
        await db.initialize_database()
        connection = sqlite3.connect(settings.database_path)
        try:
            columns = [row[1] for row in connection.execute("PRAGMA table_info(mocks)").fetchall()]
            user_version = connection.execute("PRAGMA user_version").fetchone()[0]
        finally:
            connection.close()

        self.assertEqual(
            columns,
            ["id", "name", "path", "response_body", "created_at", "updated_at"],
        )
        self.assertEqual(user_version, 0)


class ConfigurationTests(unittest.TestCase):
    """Validate fail-fast handling for unsafe management page paths."""

    def test_admin_path_rejects_route_templates_and_system_conflicts(self) -> None:
        """Reject values that FastAPI could interpret dynamically or route elsewhere."""
        invalid_values = ["/", "/api/mocks", "/static/admin", "/docs", "/{tenant}", "/a/../b"]
        for value in invalid_values:
            with self.subTest(value=value), patch.dict(os.environ, {"MOCKHUB_ADMIN_PATH": value}):
                with self.assertRaises(RuntimeError):
                    _read_admin_path()


if __name__ == "__main__":
    unittest.main()
