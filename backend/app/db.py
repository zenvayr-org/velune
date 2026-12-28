"""Async engine/session factory.

Neon: app traffic uses the pooled DATABASE_URL; Alembic uses the direct
MIGRATION_DATABASE_URL. TLS verification is preserved (ssl=require in the URL,
which asyncpg honours with certificate verification). Pool is bounded and
pool_pre_ping guards against Neon suspend/resume dropping idle connections.
"""
from collections.abc import AsyncGenerator

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)


def make_engine(url: str) -> AsyncEngine:
    return create_async_engine(
        url,
        pool_size=5,
        max_overflow=5,
        pool_timeout=30,
        pool_recycle=300,
        pool_pre_ping=True,
        # Required behind Neon's PgBouncer pooler (transaction mode).
        connect_args={"statement_cache_size": 0},
    )


def make_session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False)


async def session_scope(
    factory: async_sessionmaker[AsyncSession],
) -> AsyncGenerator[AsyncSession, None]:
    """Yield a session; commit on success, roll back on error, always close."""
    async with factory() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
