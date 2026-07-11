"""Pydantic request and response models exposed by the MockHub API."""

from pydantic import BaseModel, ConfigDict, Field, PositiveInt


class MockPayload(BaseModel):
    """Shared editable fields for a mock endpoint definition."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=200, description="Mock API 名称")
    path: str = Field(..., min_length=1, max_length=500, description="路由路径，如 /api/users")
    response_body: str = Field(default="{}", description="Mock 出参 JSON 字符串")


class MockCreate(MockPayload):
    """Payload for creating a mock endpoint."""


class MockUpdate(MockPayload):
    """Payload for replacing editable fields on a mock endpoint."""


class MockBatchDelete(BaseModel):
    """Payload for deleting multiple mock endpoints by id."""

    model_config = ConfigDict(extra="forbid")

    ids: list[PositiveInt] = Field(
        ...,
        min_length=1,
        max_length=10_000,
        description="要删除的 Mock API ID",
    )


class MockResponse(MockPayload):
    """Persisted mock endpoint returned by management APIs."""

    id: int
    created_at: str
    updated_at: str


class DeleteResponse(BaseModel):
    """Result returned after deleting a single mock endpoint."""

    detail: str


class BatchDeleteResponse(DeleteResponse):
    """Result returned after deleting multiple mock endpoints."""

    deleted_count: int


class ServiceMeta(BaseModel):
    """Public runtime metadata used to initialize the management UI."""

    name: str
    version: str
    max_mocks: int
    auth_required: bool
    supported_methods: list[str]
