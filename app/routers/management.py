"""Management CRUD endpoints for mock definitions."""

from typing import NoReturn

from fastapi import APIRouter, Depends, HTTPException, Path, status

from app import db, services
from app.config import settings
from app.models import (
    BatchDeleteResponse,
    DeleteResponse,
    MockBatchDelete,
    MockCreate,
    MockResponse,
    MockUpdate,
)
from app.security import require_admin_token


router = APIRouter(
    prefix="/api/mocks",
    tags=["management"],
    dependencies=[Depends(require_admin_token)],
)


def _raise_http_error(error: Exception, mock_id: int | None = None) -> NoReturn:
    """Convert stable business and repository errors into management API responses."""
    if isinstance(error, services.MockValidationError):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(error)) from error
    if isinstance(error, db.MockLimitReachedError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"最多只能创建 {settings.max_mocks} 个 Mock API",
        ) from error
    if isinstance(error, db.DuplicatePathError):
        duplicate_path = error.args[0] if error.args else ""
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"路由路径 '{duplicate_path}' 已存在",
        ) from error
    if isinstance(error, services.MockNotFoundError):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Mock id={mock_id} 不存在",
        ) from error
    raise error


@router.get("", response_model=list[MockResponse])
async def list_mock_endpoints() -> list[dict]:
    """Return every configured mock endpoint for the management workspace."""
    return await db.list_mocks()


@router.post("", response_model=MockResponse, status_code=status.HTTP_201_CREATED)
async def create_mock_endpoint(payload: MockCreate) -> dict:
    """Create one validated mock endpoint and return its persisted record."""
    try:
        return await services.create_mock(payload)
    except (services.MockValidationError, db.MockLimitReachedError, db.DuplicatePathError) as error:
        _raise_http_error(error)


@router.put("/{mock_id}", response_model=MockResponse)
async def update_mock_endpoint(payload: MockUpdate, mock_id: int = Path(gt=0)) -> dict:
    """Replace editable fields on one mock endpoint identified by its positive id."""
    try:
        return await services.update_mock(mock_id, payload)
    except (services.MockValidationError, services.MockNotFoundError, db.DuplicatePathError) as error:
        _raise_http_error(error, mock_id)


@router.delete("/{mock_id}", response_model=DeleteResponse)
async def delete_mock_endpoint(mock_id: int = Path(gt=0)) -> dict:
    """Delete one mock endpoint and return a compact success result."""
    try:
        await services.delete_mock(mock_id)
    except services.MockNotFoundError as error:
        _raise_http_error(error, mock_id)
    return {"detail": "ok"}


@router.delete("", response_model=BatchDeleteResponse)
async def batch_delete_mock_endpoints(payload: MockBatchDelete) -> dict:
    """Delete unique selected mock ids in one transaction and report the affected count."""
    deleted_count = await db.delete_mocks(payload.ids)
    return {"detail": "ok", "deleted_count": deleted_count}
