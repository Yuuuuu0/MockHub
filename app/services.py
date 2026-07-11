"""Business rules for validating and managing mock endpoint definitions."""

import json
from typing import Any

from app import db
from app.config import settings, normalize_url_path
from app.models import MockCreate, MockUpdate


SYSTEM_PATHS = {"/", "/favicon.ico"}
SYSTEM_PREFIXES = {
    "/api/mocks",
    "/api/meta",
    "/health",
    "/static",
    "/docs",
    "/redoc",
    "/openapi.json",
    settings.admin_path,
}


class MockValidationError(ValueError):
    """Raised when a mock payload cannot map to a reachable, valid endpoint."""


class MockNotFoundError(Exception):
    """Raised when a requested mock id does not exist."""


def normalize_route_path(path: str) -> str:
    """Normalize a user-supplied mock route while preserving its internal segments."""
    return normalize_url_path(path)


def _reject_non_standard_json_constant(value: str) -> None:
    """Reject NaN and Infinity values that are accepted by Python but invalid JSON."""
    raise ValueError(f"不支持 JSON 常量 {value}")


def parse_json_document(value: str) -> Any:
    """Parse strict JSON and reject non-standard non-finite number constants."""
    return json.loads(value, parse_constant=_reject_non_standard_json_constant)


def validate_mock_payload(name: str, path: str, response_body: str) -> tuple[str, str, str]:
    """Validate editable fields and return cleaned name, normalized path, and JSON text."""
    clean_name = name.strip()
    route_path = normalize_route_path(path)
    clean_body = response_body.strip()

    if not clean_name:
        raise MockValidationError("API 名称不能为空")
    if route_path == "/":
        raise MockValidationError("请输入有效的路由路径，例如 /api/users")
    segments = route_path.split("/")
    has_invalid_syntax = (
        any(character in route_path for character in "{}?#%\\")
        or "//" in route_path
        or any(segment in {".", ".."} for segment in segments)
        or any(ord(character) < 32 or ord(character) == 127 for character in route_path)
        or any(character.isspace() for character in route_path)
    )
    if has_invalid_syntax:
        raise MockValidationError("路由路径包含不受支持的字符或路径段")
    if route_path in SYSTEM_PATHS:
        raise MockValidationError("路由路径不能使用系统保留路径")
    if any(route_path == prefix or route_path.startswith(prefix + "/") for prefix in SYSTEM_PREFIXES):
        raise MockValidationError("路由路径不能使用系统保留前缀")
    if not clean_body:
        raise MockValidationError("Mock 出参不能为空")

    try:
        parse_json_document(clean_body)
    except (json.JSONDecodeError, ValueError) as error:
        raise MockValidationError("Mock 出参不是合法的 JSON") from error
    return clean_name, route_path, clean_body


async def create_mock(payload: MockCreate) -> dict:
    """Validate and create a mock while the SQLite trigger enforces capacity atomically."""
    name, path, response_body = validate_mock_payload(payload.name, payload.path, payload.response_body)
    return await db.create_mock(name, path, response_body)


async def update_mock(mock_id: int, payload: MockUpdate) -> dict:
    """Validate and update an existing mock, raising a stable not-found error when absent."""
    name, path, response_body = validate_mock_payload(payload.name, payload.path, payload.response_body)
    result = await db.update_mock(mock_id, name, path, response_body)
    if result is None:
        raise MockNotFoundError(mock_id)
    return result


async def delete_mock(mock_id: int) -> None:
    """Delete an existing mock or raise a stable not-found error."""
    if not await db.delete_mock(mock_id):
        raise MockNotFoundError(mock_id)
