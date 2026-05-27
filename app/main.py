"""
MockHub — 轻量级 Mock API 管理系统。

提供 Web 管理页面（SPA）和 Mock API 服务。
管理接口前缀为 /api/mocks，业务 mock 通过动态路由匹配。
"""

import json
import os
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, HTMLResponse, FileResponse
from fastapi.staticfiles import StaticFiles

from app.models import MockBatchDelete, MockCreate, MockUpdate
from app import db

STATIC_DIR = Path(__file__).parent / "static"
MAX_MOCKS = 100


def normalize_route_path(path: str) -> str:
    """Normalize a route path so it starts with a single slash and has no trailing slash."""
    normalized = "/" + path.strip().strip("/")
    return "/" if normalized == "/" else normalized.rstrip("/")


ADMIN_PATH = normalize_route_path(os.environ.get("MOCKHUB_ADMIN_PATH", "/admin"))
RESERVED_PATHS = {"/", ADMIN_PATH, "/docs", "/redoc", "/openapi.json", "/favicon.ico"}
RESERVED_PREFIXES = {"/api/mocks", "/static"}

app = FastAPI(title="MockHub", version="1.0.0")

# ---- Static files for the SPA management page ----
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/")
async def index():
    """Return service metadata without exposing the management UI."""
    return {"name": "MockHub", "version": "1.0.0"}


@app.get(ADMIN_PATH, response_class=HTMLResponse)
async def admin_page():
    """Serve the single-page management UI."""
    return FileResponse(str(STATIC_DIR / "index.html"))


# ---- Management API ----


def validate_mock_payload(name: str, path: str, response_body: str) -> str:
    """Validate a mock payload and return its normalized route path."""
    route_path = normalize_route_path(path)
    if not name.strip():
        raise HTTPException(status_code=400, detail="API 名称不能为空")
    if route_path in RESERVED_PATHS:
        raise HTTPException(status_code=400, detail="路由路径不能使用系统保留路径")
    if any(route_path == prefix or route_path.startswith(prefix + "/") for prefix in RESERVED_PREFIXES):
        raise HTTPException(status_code=400, detail="路由路径不能使用系统保留前缀")
    try:
        json.loads(response_body)
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="response_body 不是合法的 JSON")
    return route_path

@app.get("/api/mocks")
async def api_list_mocks():
    """List all configured mock APIs."""
    return await db.list_mocks()


@app.post("/api/mocks", status_code=201)
async def api_create_mock(payload: MockCreate):
    """Create a new mock API definition."""
    route_path = validate_mock_payload(payload.name, payload.path, payload.response_body)
    if await db.count_mocks() >= MAX_MOCKS:
        raise HTTPException(status_code=400, detail=f"最多只能创建 {MAX_MOCKS} 个 Mock API")

    try:
        return await db.create_mock(payload.name.strip(), route_path, payload.response_body)
    except Exception as e:
        if "mock api limit reached" in str(e):
            raise HTTPException(status_code=400, detail=f"最多只能创建 {MAX_MOCKS} 个 Mock API")
        if "UNIQUE" in str(e):
            raise HTTPException(status_code=409, detail=f"路由路径 '{route_path}' 已存在")
        raise HTTPException(status_code=500, detail=str(e))


@app.put("/api/mocks/{mock_id}")
async def api_update_mock(mock_id: int, payload: MockUpdate):
    """Update an existing mock API definition."""
    route_path = validate_mock_payload(payload.name, payload.path, payload.response_body)

    try:
        result = await db.update_mock(mock_id, payload.name.strip(), route_path, payload.response_body)
    except Exception as e:
        if "UNIQUE" in str(e):
            raise HTTPException(status_code=409, detail=f"路由路径 '{route_path}' 已存在")
        raise HTTPException(status_code=500, detail=str(e))

    if result is None:
        raise HTTPException(status_code=404, detail=f"Mock id={mock_id} 不存在")
    return result


@app.delete("/api/mocks/{mock_id}")
async def api_delete_mock(mock_id: int):
    """Delete a mock API definition."""
    deleted = await db.delete_mock(mock_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Mock id={mock_id} 不存在")
    return {"detail": "ok"}


@app.delete("/api/mocks")
async def api_batch_delete_mocks(payload: MockBatchDelete):
    """Delete multiple mock API definitions by id."""
    unique_ids = sorted(set(payload.ids))
    deleted_count = await db.delete_mocks(unique_ids)
    return {"detail": "ok", "deleted_count": deleted_count}


# ---- Dynamic Mock Router (catch-all) ----
# Registered last so management routes take priority.


@app.api_route("/{path:path}", methods=["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "HEAD"])
async def mock_handler(path: str, request: Request):
    """
    Catch-all route that matches configured mock paths.
    Returns the stored JSON response body for any matching mock.
    """
    route_path = "/" + path if not path.startswith("/") else path
    mock = await db.get_mock_by_path(route_path)
    if mock is None:
        raise HTTPException(status_code=404, detail=f"No mock found for: {route_path}")

    try:
        body = json.loads(mock["response_body"])
    except json.JSONDecodeError:
        body = {"error": "Mock response_body is invalid JSON"}

    return JSONResponse(content=body)
