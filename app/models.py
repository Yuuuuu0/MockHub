"""Pydantic models for MockHub request/response validation."""

from pydantic import BaseModel, Field


class MockCreate(BaseModel):
    """Payload for creating a new mock API."""
    name: str = Field(..., min_length=1, max_length=200, description="Mock API 名称")
    path: str = Field(..., min_length=1, max_length=500, description="路由路径，如 /api/users")
    response_body: str = Field(default="{}", description="Mock 出参（JSON 字符串）")


class MockUpdate(BaseModel):
    """Payload for updating an existing mock API."""
    name: str = Field(..., min_length=1, max_length=200)
    path: str = Field(..., min_length=1, max_length=500)
    response_body: str = Field(default="{}")


class MockBatchDelete(BaseModel):
    """Payload for deleting multiple mock APIs."""
    ids: list[int] = Field(..., min_length=1, max_length=100, description="要删除的 Mock API ID 列表")


class MockResponse(BaseModel):
    """Response shape for a mock API record."""
    id: int
    name: str
    path: str
    response_body: str
    created_at: str
    updated_at: str
