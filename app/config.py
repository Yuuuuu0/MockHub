"""MockHub application settings loaded from environment variables."""

from dataclasses import dataclass
import os
from pathlib import Path


APP_NAME = "MockHub"
APP_VERSION = "1.1.0"
DEFAULT_MAX_MOCKS = 100
APP_DIR = Path(__file__).resolve().parent


def normalize_url_path(value: str) -> str:
    """Normalize a configured URL path to one leading slash and no trailing slash."""
    normalized = "/" + value.strip().strip("/")
    return "/" if normalized == "/" else normalized.rstrip("/")


def _read_positive_int(name: str, default: int) -> int:
    """Read a bounded positive integer setting and fail fast on invalid values."""
    raw_value = os.environ.get(name)
    if raw_value is None:
        return default
    try:
        value = int(raw_value)
    except ValueError as error:
        raise RuntimeError(f"{name} 必须是整数") from error
    if not 1 <= value <= 10_000:
        raise RuntimeError(f"{name} 必须在 1 到 10000 之间")
    return value


def _read_admin_path() -> str:
    """Read and validate the management page path without conflicting with system routes."""
    admin_path = normalize_url_path(os.environ.get("MOCKHUB_ADMIN_PATH", "/admin"))
    reserved_prefixes = ("/api", "/static", "/docs", "/redoc", "/openapi.json")
    segments = admin_path.split("/")
    has_invalid_syntax = (
        any(character in admin_path for character in "{}?#%\\")
        or "//" in admin_path
        or any(segment in {".", ".."} for segment in segments)
        or any(ord(character) < 32 or ord(character) == 127 for character in admin_path)
        or any(character.isspace() for character in admin_path)
    )
    if admin_path == "/" or any(
        admin_path == prefix or admin_path.startswith(prefix + "/") for prefix in reserved_prefixes
    ) or has_invalid_syntax:
        raise RuntimeError("MOCKHUB_ADMIN_PATH 与系统路径冲突")
    return admin_path


@dataclass(frozen=True, slots=True)
class Settings:
    """Immutable runtime settings shared by the API, database, and management UI."""

    data_dir: Path
    database_path: Path
    static_dir: Path
    admin_path: str
    admin_token: str | None
    max_mocks: int


def load_settings() -> Settings:
    """Build application settings from environment variables and derived paths."""
    data_dir = Path(os.environ.get("MOCKHUB_DATA_DIR", "data")).expanduser()
    admin_token = os.environ.get("MOCKHUB_ADMIN_TOKEN", "").strip() or None
    return Settings(
        data_dir=data_dir,
        database_path=data_dir / "mockhub.db",
        static_dir=APP_DIR / "static",
        admin_path=_read_admin_path(),
        admin_token=admin_token,
        max_mocks=_read_positive_int("MOCKHUB_MAX_MOCKS", DEFAULT_MAX_MOCKS),
    )


settings = load_settings()
