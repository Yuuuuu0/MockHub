"""Optional token protection for MockHub management APIs."""

import hmac

from fastapi import HTTPException, Request, status

from app.config import settings


def _extract_token(request: Request) -> str:
    """Read an admin token from the dedicated header or a Bearer authorization header."""
    direct_token = request.headers.get("X-MockHub-Token", "").strip()
    if direct_token:
        return direct_token
    authorization = request.headers.get("Authorization", "")
    scheme, _, value = authorization.partition(" ")
    return value.strip() if scheme.lower() == "bearer" else ""


async def require_admin_token(request: Request) -> None:
    """Allow legacy open access unless an admin token is configured, otherwise verify it."""
    if settings.admin_token is None:
        return
    supplied_token = _extract_token(request)
    if not supplied_token or not hmac.compare_digest(supplied_token, settings.admin_token):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="管理令牌无效或缺失",
            headers={"WWW-Authenticate": "Bearer"},
        )
