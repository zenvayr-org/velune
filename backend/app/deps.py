"""Authorization boundary (Phase 4) + session dependency.

Protected requests arrive from the Next.js server with a short-lived EdDSA
assertion (Authorization: Bearer ...). FastAPI verifies algorithm, signature,
issuer, audience, expiry, subject and session ID, then checks the
server-side session row (revoked / idle / absolute expiry), the user's
current status, and reads roles from the database - on every request, so
revocation and disablement take effect immediately. Browser-supplied
identity/role headers are rejected; there is no demo login or bypass.
Tests may still inject principals via dependency_overrides only.
"""
import uuid
from collections.abc import AsyncGenerator
from dataclasses import dataclass, field
from datetime import timedelta

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app import auth as auth_core
from app import models as m
from app.config import Settings, get_settings
from app.errors import ApiError, forbidden, unauthorized


@dataclass(frozen=True)
class Principal:
    user_id: uuid.UUID
    roles: frozenset[str] = field(default_factory=lambda: frozenset({"customer"}))
    session_id: uuid.UUID | None = None
    email: str = ""
    display_name: str = ""

    @property
    def is_admin(self) -> bool:
        return "admin" in self.roles


def settings_for(request: Request) -> Settings:
    return getattr(request.app.state, "settings", None) or get_settings()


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


def _reject_browser_identity(request: Request) -> None:
    for header in auth_core.BROWSER_IDENTITY_HEADERS:
        if header in request.headers:
            raise unauthorized()


async def _principal_from_assertion(request: Request,
                                    session: AsyncSession) -> Principal:
    _reject_browser_identity(request)
    header = request.headers.get("authorization", "")
    if not header.startswith("Bearer "):
        raise unauthorized()
    claims = auth_core.verify_assertion(settings_for(request), header[7:].strip())
    try:
        user_id = uuid.UUID(str(claims["sub"]))
        session_id = uuid.UUID(str(claims["sid"]))
    except (ValueError, KeyError):
        raise unauthorized()
    settings = settings_for(request)
    record = await session.get(m.UserSession, session_id)
    if record is None or record.user_id != user_id or record.revoked_at is not None:
        raise unauthorized()
    current = auth_core.now()
    if record.expires_at <= current:
        record.revoked_at = current
        record.revoke_reason = "absolute_expiry"
        await session.flush()
        raise unauthorized()
    if record.last_seen_at + timedelta(seconds=settings.session_idle_seconds) <= current:
        record.revoked_at = current
        record.revoke_reason = "idle_expiry"
        await session.flush()
        raise unauthorized()
    user = await session.get(m.User, user_id)
    if user is None or user.status != "active" or user.email_verified_at is None:
        raise unauthorized()
    if current - record.last_seen_at > timedelta(seconds=60):
        record.last_seen_at = current
        await session.flush()
    roles = await auth_core.roles_for(session, user_id)
    return Principal(user_id=user_id, roles=frozenset(roles or ["customer"]),
                     session_id=session_id, email=user.email,
                     display_name=user.display_name)


async def get_current_principal(
    request: Request,
    session: AsyncSession = Depends(get_session),
) -> Principal:
    return await _principal_from_assertion(request, session)


async def get_optional_principal(
    request: Request,
    session: AsyncSession = Depends(get_session),
) -> Principal | None:
    """Principal if authenticated, else None (guest flows).

    An Authorization header that is present but invalid is a hard 401 -
    never a silent downgrade to guest. When tests override
    get_current_principal, honour that override so cart/checkout tests can
    act as a signed-in customer without a second override.
    """
    override = request.app.dependency_overrides.get(get_current_principal)
    if override is not None:
        result = override()
        if hasattr(result, "__await__"):
            result = await result
        return result
    if "authorization" not in request.headers:
        _reject_browser_identity(request)
        return None
    return await _principal_from_assertion(request, session)


async def require_admin(
    principal: Principal = Depends(get_current_principal),
) -> Principal:
    if not principal.is_admin:
        raise forbidden("Administrator role required.")
    return principal
