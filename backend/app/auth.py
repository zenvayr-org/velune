"""Phase 4 authentication core (FastAPI side).

Trust boundary
--------------
* The browser only ever talks to Next.js (Auth.js encrypted HttpOnly cookie).
* Next.js server -> FastAPI protected calls carry a short-lived (60 s)
  EdDSA assertion minted with ASSERTION_PRIVATE_KEY (Next.js server only);
  FastAPI verifies it with ASSERTION_PUBLIC_KEY and then checks the
  server-side session row (revocation / idle / absolute expiry) and reads
  roles from the database on every request. The assertion is never sent to
  the browser, and browser-supplied identity headers are rejected.
* Pre-session sign-in operations (register, verify, credential check,
  Google exchange, recovery) use narrowly scoped service authentication:
  a shared SERVICE_AUTH_SECRET plus a per-endpoint scope header, fixed
  upstream paths only (no general proxy).
* FastAPI is the only service that reads/writes Neon and owns password
  verification (Argon2id), canonical users, roles and revocation.

Secret rotation: generate a new Ed25519 keypair, deploy the new public key
to FastAPI (ASSERTION_PUBLIC_KEY) and the new private key to the Next.js
server (ASSERTION_PRIVATE_KEY) together — assertions live 60 s, so no
overlap window is needed beyond one deploy. Rotate SERVICE_AUTH_SECRET and
AUTH_SECRET the same way (AUTH_SECRET rotation signs everyone out).
"""
import hashlib
import hmac
import json
import re
import secrets
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from pathlib import Path

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app import models as m
from app.config import Settings
from app.errors import ApiError

_hasher = PasswordHasher()  # Argon2id, library defaults (OWASP-aligned)
# Verified against when the account/hash is missing, so response timing does
# not reveal whether an email is registered.
_DUMMY_HASH = _hasher.hash("velune-dummy-password-for-timing")

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
VERIFY_TOKEN_TTL = timedelta(hours=24)
RESET_TOKEN_TTL = timedelta(hours=1)

# Headers a browser must never use to assert identity/roles.
BROWSER_IDENTITY_HEADERS = (
    "x-user-id", "x-velune-user-id", "x-user-role", "x-role",
    "x-velune-role", "x-velune-principal",
)


def now() -> datetime:
    return datetime.now(timezone.utc)


def normalize_email(email: str) -> str:
    return email.strip().lower()


def valid_email(email: str) -> bool:
    return len(email) <= 320 and bool(EMAIL_RE.match(email))


def validate_password(password: str) -> str | None:
    """Return an error message, or None when acceptable."""
    if len(password) < 10:
        return "Use at least 10 characters."
    if len(password) > 128:
        return "Use at most 128 characters."
    if not any(c.isalpha() for c in password) or not any(c.isdigit() for c in password):
        return "Use a mix of letters and numbers."
    return None


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    try:
        return _hasher.verify(password_hash or _DUMMY_HASH, password)
    except VerifyMismatchError:
        return False
    except Exception:
        return False


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def new_token() -> str:
    return secrets.token_urlsafe(32)


# --------------------------------------------------------------------- mail
async def send_mail(app, settings: Settings, *, to: str, subject: str,
                    text: str) -> None:
    """Dev capture by default; Resend only when explicitly configured.

    Automated tests always run with MAIL_BACKEND=capture, so no real
    message is ever sent from a test.
    """
    message = {"to": to, "subject": subject, "text": text,
               "from": settings.mail_from, "backend": settings.mail_backend}
    outbox = getattr(app.state, "mail_outbox", None)
    if outbox is not None:
        outbox.append(message)
    if settings.mail_backend == "resend" and settings.resend_api_key:
        import httpx

        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {settings.resend_api_key}"},
                json={"from": settings.mail_from, "to": [to],
                      "subject": subject, "text": text})
            resp.raise_for_status()
        return
    if settings.mail_capture_file:
        path = Path(settings.mail_capture_file)
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(message) + "\n")


def app_link(settings: Settings, path: str, token: str) -> str:
    """Build a link on the allowlisted application origin only."""
    origin = settings.app_origin.rstrip("/")
    return f"{origin}{path}?token={token}"


# --------------------------------------------------------------- rate limit
class RateLimiter:
    """In-memory sliding-window limiter (single dev instance).

    Production/multi-instance deployments should move this to Redis; the
    limits and keys stay the same. Keys never contain raw emails/passwords.
    """

    LIMITS = {  # scope -> (max attempts, window seconds)
        "register": (10, 3600),
        "verify-credentials": (20, 900),
        "google": (30, 900),
        "resend-verification": (5, 3600),
        "forgot-password": (5, 3600),
        "verify-email": (20, 3600),
        "reset-password": (10, 3600),
    }

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self.limits = dict(self.LIMITS)

    def check(self, scope: str, client_ip: str, subject: str = "") -> None:
        limit, window = self.limits.get(scope, (30, 900))
        digest = hashlib.sha256(subject.encode()).hexdigest()[:16] if subject else "-"
        key = f"{scope}:{client_ip}:{digest}"
        cutoff = time.monotonic() - window
        hits = self._hits[key]
        while hits and hits[0] < cutoff:
            hits.popleft()
        if len(hits) >= limit:
            raise ApiError(429, "rate_limited",
                           "Too many attempts. Please wait and try again.")
        hits.append(time.monotonic())


# ------------------------------------------------------------ service auth
def require_service_auth(request, settings: Settings, scope: str) -> str:
    """Authenticate a Next.js-server internal call; return the client IP.

    The browser IP is only trusted here because the caller proved it is our
    own Next.js server (shared secret + exact scope for this endpoint).
    """
    if not settings.service_auth_secret:
        raise ApiError(503, "auth_not_configured",
                       "Authentication is not configured on this server.")
    provided = request.headers.get("x-velune-service-auth", "")
    provided_scope = request.headers.get("x-velune-service-scope", "")
    if not hmac.compare_digest(provided, settings.service_auth_secret) \
            or provided_scope != scope:
        raise ApiError(401, "service_unauthorized", "Service authentication failed.")
    return request.headers.get("x-velune-client-ip", "unknown")[:64]


# ------------------------------------------------------------------ users
async def roles_for(session: AsyncSession, user_id: uuid.UUID) -> list[str]:
    rows = (await session.execute(
        select(m.Role.name).join(m.UserRole)
        .where(m.UserRole.user_id == user_id))).scalars().all()
    return sorted(rows)


async def ensure_role(session: AsyncSession, user: m.User, role_name: str,
                      granted_by: uuid.UUID | None = None) -> None:
    role = (await session.execute(
        select(m.Role).where(m.Role.name == role_name))).scalar_one_or_none()
    if role is None:
        role = m.Role(name=role_name)
        session.add(role)
        await session.flush()
    existing = await session.get(m.UserRole, (user.id, role.id))
    if existing is None:
        session.add(m.UserRole(user_id=user.id, role_id=role.id,
                               granted_by=granted_by))
        await session.flush()


def user_out(user: m.User, roles: list[str]) -> dict:
    return {"id": str(user.id), "email": user.email,
            "display_name": user.display_name, "status": user.status,
            "email_verified": user.email_verified_at is not None,
            "roles": roles}


async def create_session(session: AsyncSession, settings: Settings,
                         user: m.User) -> m.UserSession:
    record = m.UserSession(
        user_id=user.id, last_seen_at=now(),
        expires_at=now() + timedelta(seconds=settings.session_absolute_seconds))
    session.add(record)
    await session.flush()
    return record


async def revoke_sessions(session: AsyncSession, user_id: uuid.UUID,
                          reason: str,
                          except_session_id: uuid.UUID | None = None) -> int:
    stmt = (update(m.UserSession)
            .where(m.UserSession.user_id == user_id,
                   m.UserSession.revoked_at.is_(None))
            .values(revoked_at=now(), revoke_reason=reason[:100]))
    if except_session_id is not None:
        stmt = stmt.where(m.UserSession.id != except_session_id)
    result = await session.execute(stmt)
    return result.rowcount or 0


async def issue_token(session: AsyncSession, user: m.User, purpose: str,
                      ttl: timedelta) -> str:
    """Invalidate previous tokens of this purpose, then issue a fresh one.

    Only the SHA-256 hash is stored; the raw token goes in the email link.
    """
    await session.execute(
        update(m.AuthToken)
        .where(m.AuthToken.user_id == user.id, m.AuthToken.purpose == purpose,
               m.AuthToken.consumed_at.is_(None))
        .values(consumed_at=now()))
    token = new_token()
    session.add(m.AuthToken(user_id=user.id, purpose=purpose,
                            token_hash=hash_token(token),
                            expires_at=now() + ttl))
    await session.flush()
    return token


async def consume_token(session: AsyncSession, token: str,
                        purpose: str) -> m.User | None:
    """Atomically consume a single-use token; return its user or None."""
    row = (await session.execute(
        update(m.AuthToken)
        .where(m.AuthToken.token_hash == hash_token(token),
               m.AuthToken.purpose == purpose,
               m.AuthToken.consumed_at.is_(None),
               m.AuthToken.expires_at > now())
        .values(consumed_at=now())
        .returning(m.AuthToken.user_id))).first()
    if row is None:
        return None
    return await session.get(m.User, row[0])


# --------------------------------------------------------------- assertion
def verify_assertion(settings: Settings, token: str) -> dict:
    """Verify the Next.js server-to-server assertion (EdDSA only)."""
    if not settings.assertion_public_key:
        raise ApiError(503, "auth_not_configured",
                       "Authentication is not configured on this server.")
    public_key = settings.assertion_public_key.replace("\\n", "\n")
    try:
        claims = jwt.decode(
            token, public_key, algorithms=["EdDSA"],
            audience=settings.assertion_audience,
            issuer=settings.assertion_issuer,
            options={"require": ["exp", "iat", "iss", "aud", "sub", "sid"]})
    except jwt.PyJWTError:
        raise ApiError(401, "unauthorized", "Authentication required.")
    return claims
