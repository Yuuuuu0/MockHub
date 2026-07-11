"""FastAPI application factory for the MockHub management and runtime services."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, status
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app import db
from app.config import APP_NAME, APP_VERSION, settings
from app.models import ServiceMeta
from app.routers.management import router as management_router
from app.routers.runtime import SUPPORTED_METHODS, router as runtime_router


ADMIN_PATH = settings.admin_path
MAX_MOCKS = settings.max_mocks


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Initialize the unchanged SQLite schema before accepting requests."""
    await db.initialize_database()
    yield


def create_app() -> FastAPI:
    """Build the FastAPI app and register system routes before the runtime catch-all."""
    application = FastAPI(title=APP_NAME, version=APP_VERSION, lifespan=lifespan)
    application.mount("/static", StaticFiles(directory=str(settings.static_dir)), name="static")

    @application.get("/")
    async def service_index() -> dict[str, str]:
        """Return minimal service identity without exposing management configuration."""
        return {"name": APP_NAME, "version": APP_VERSION}

    @application.get("/api/meta", response_model=ServiceMeta)
    async def service_meta() -> ServiceMeta:
        """Return non-sensitive capabilities required by the management UI."""
        return ServiceMeta(
            name=APP_NAME,
            version=APP_VERSION,
            max_mocks=settings.max_mocks,
            auth_required=settings.admin_token is not None,
            supported_methods=SUPPORTED_METHODS,
        )

    @application.get("/health", include_in_schema=False)
    async def healthcheck() -> dict[str, str]:
        """Return readiness only after confirming the SQLite store is queryable."""
        try:
            await db.healthcheck()
        except Exception as error:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="database unavailable",
            ) from error
        return {"status": "ok"}

    @application.get(settings.admin_path, include_in_schema=False)
    async def admin_page() -> FileResponse:
        """Serve the management workspace with revalidation-friendly cache headers."""
        return FileResponse(
            settings.static_dir / "index.html",
            headers={"Cache-Control": "no-cache"},
        )

    application.include_router(management_router)
    application.include_router(runtime_router)
    return application


app = create_app()
