"""Pydantic settings. Secrets come from backend/.env (git-ignored), never code."""
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env", env_file_encoding="utf-8", extra="ignore"
    )

    app_env: str = Field(default="development", alias="APP_ENV")
    # Pooled Neon URL for normal app requests (backend-only).
    database_url: str | None = Field(default=None, alias="DATABASE_URL")
    # Direct (non-pooled) URL for Alembic migrations.
    migration_database_url: str | None = Field(default=None, alias="MIGRATION_DATABASE_URL")
    # Disposable database for tests; tests refuse to run without it.
    test_database_url: str | None = Field(default=None, alias="TEST_DATABASE_URL")

    def require(self, name: str) -> str:
        value = getattr(self, name)
        if not value:
            raise RuntimeError(f"Missing required environment variable for '{name}' (see backend/.env.example)")
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()
