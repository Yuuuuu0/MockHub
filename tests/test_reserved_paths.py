"""Regression tests for MockHub route validation."""

import os
import tempfile
import unittest

os.environ["MOCKHUB_DATA_DIR"] = tempfile.mkdtemp(prefix="mockhub-test-")

from fastapi import HTTPException

from app import db
from app.main import api_batch_delete_mocks, api_create_mock
from app.models import MockBatchDelete, MockCreate


class ReservedPathTests(unittest.IsolatedAsyncioTestCase):
    """Verify mock routes cannot shadow MockHub's own endpoints."""

    async def asyncSetUp(self):
        """Clear persisted mocks before each test case."""
        mocks = await db.list_mocks()
        await db.delete_mocks([mock["id"] for mock in mocks])

    async def test_create_rejects_management_route_prefix(self):
        """Creating a mock under /api/mocks should fail before persistence."""
        payload = MockCreate(
            name="Bad management route",
            path="/api/mocks/shadow",
            response_body='{"ok": true}',
        )

        with self.assertRaises(HTTPException) as context:
            await api_create_mock(payload)

        self.assertEqual(context.exception.status_code, 400)

    async def test_create_rejects_when_limit_reached(self):
        """Creating the 101st mock should fail."""
        for index in range(100):
            await api_create_mock(
                MockCreate(
                    name=f"Mock {index}",
                    path=f"/mock-{index}",
                    response_body='{"ok": true}',
                )
            )

        with self.assertRaises(HTTPException) as context:
            await api_create_mock(
                MockCreate(
                    name="Overflow",
                    path="/overflow",
                    response_body='{"ok": true}',
                )
            )

        self.assertEqual(context.exception.status_code, 400)

    async def test_batch_delete_removes_selected_mocks(self):
        """Batch delete should remove selected ids and report deleted count."""
        created = []
        for index in range(2):
            created.append(
                await api_create_mock(
                    MockCreate(
                        name=f"Delete {index}",
                        path=f"/delete-{index}",
                        response_body='{"ok": true}',
                    )
                )
            )

        result = await api_batch_delete_mocks(
            MockBatchDelete(ids=[created[0]["id"], created[1]["id"]])
        )

        self.assertEqual(result["deleted_count"], 2)


if __name__ == "__main__":
    unittest.main()
