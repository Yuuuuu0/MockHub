"""Catch-all runtime router that serves configured mock JSON responses."""

import logging

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse

from app import db
from app.services import normalize_route_path, parse_json_document


logger = logging.getLogger(__name__)
router = APIRouter(tags=["runtime"])
SUPPORTED_METHODS = ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "HEAD"]


@router.api_route("/{path:path}", methods=SUPPORTED_METHODS)
async def serve_mock_response(path: str) -> JSONResponse:
    """Resolve a request path to a stored mock and return its parsed JSON for any supported method."""
    exact_path = "/" + path if not path.startswith("/") else path
    route_path = normalize_route_path(exact_path)
    mock = await db.get_mock_by_path(exact_path)
    if mock is None and route_path != exact_path:
        mock = await db.get_mock_by_path(route_path)
    if mock is None:
        raise HTTPException(status_code=404, detail=f"No mock found for: {route_path}")

    try:
        body = parse_json_document(mock["response_body"])
    except (ValueError, TypeError):
        logger.warning("Mock id=%s contains invalid historical JSON", mock["id"])
        return JSONResponse(
            status_code=500,
            content={"error": "Mock response_body is invalid JSON"},
        )
    return JSONResponse(content=body)
