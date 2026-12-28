"""Authorization boundary (Phase 3) + session dependency.

No live authentication exists until Phase 4 (Auth.js + server-to-server
assertion verified here). Until then get_current_principal ALWAYS raises
401: there is no demo login, magic header, hardcoded admin or bypass flag.
Tests inject principals via FastAPI dependency_overrides only.
"""
import uuid
from collections.abc import AsyncGenerator
from dataclasses import dataclass, field

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import ApiError, forbidden, unauthorized


@dataclass(frozen=True)
class Principal:
    user_id: uuid.UUID
    roles: frozenset[str] = field(default_factory=lambda: frozenset({"customer"}))

    @property
    def is_admin(self) -> bool:
        return "admin" in self.roles


async def get_session(request: Request) -> AsyncGenerator[AsyncSession, None]:
    factory = getattr(request.app.state, "session_factory", None)
    if factory is None:
        raise ApiError(503, "database_not_configured",
                       "Database is not configured on this server.")
    async with factory() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


async def get_current_principal() -> Principal:
    # Phase 4 replaces this with assertion verification (issuer/audience/
    # expiry/subject/session/revocation). Never trust browser headers.
    raise unauthorized()


async def get_optional_principal(request: Request) -> Principal | None:
    """Principal if authenticated, else None (guest flows).

    In production this is always None until Phase 4. When tests override
    get_current_principal, honour that override so cart/checkout tests can
    act as a signed-in customer without a second override.
    """
    override = request.app.dependency_overrides.get(get_current_principal)
    if override is not None:
        result = override()
        if hasattr(result, "__await__"):
            result = await result
        return result
    return None


async def require_admin(
    principal: Principal = Depends(get_current_principal),
) -> Principal:
    if not principal.is_admin:
        raise forbidden("Administrator role required.")
    return principal
