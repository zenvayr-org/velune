"""Phase 4 auth endpoints.

Internal sign-in operations (/internal/auth/*) are called ONLY by the
Next.js server with scoped service authentication — never by the browser
and never through the /api/store proxy allowlist. Customer session actions
(/me/logout, /me/password) use the normal assertion principal.
Responses never contain password hashes or raw tokens.
"""
import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import auth as a
from app import models as m
from app import schemas as s
from app.deps import Principal, get_current_principal, get_session, settings_for
from app.errors import ApiError, conflict, unprocessable

router = APIRouter(tags=["auth"])

GENERIC = {"status": "ok",
           "message": "If an account exists for that email, we have sent "
                      "the next step to it."}


def _limiter(request: Request) -> a.RateLimiter:
    limiter = getattr(request.app.state, "rate_limiter", None)
    if limiter is None:
        limiter = a.RateLimiter()
        request.app.state.rate_limiter = limiter
    return limiter


def _service(request: Request, scope: str, subject: str = "") -> str:
    settings = settings_for(request)
    client_ip = a.require_service_auth(request, settings, scope)
    _limiter(request).check(scope, client_ip, subject)
    return client_ip


async def _user_by_email(session: AsyncSession, email: str) -> m.User | None:
    return (await session.execute(
        select(m.User).where(m.User.email == email))).scalar_one_or_none()


async def _send_verification(request: Request, session: AsyncSession,
                             user: m.User) -> None:
    settings = settings_for(request)
    token = await a.issue_token(session, user, "email_verification",
                                a.VERIFY_TOKEN_TTL)
    link = a.app_link(settings, "/account/verify", token)
    await a.send_mail(
        request.app, settings, to=user.email,
        subject="Verify your VÉLUNE email",
        text=(f"Welcome to VÉLUNE, {user.display_name}.\n\n"
              f"Verify your email (link expires in 24 hours):\n{link}\n\n"
              "If you did not create this account, ignore this email."))


async def _session_out(session: AsyncSession, settings, user: m.User) -> dict:
    record = await a.create_session(session, settings, user)
    roles = await a.roles_for(session, user.id)
    return {"user": a.user_out(user, roles), "session_id": str(record.id),
            "session_expires_at": record.expires_at.isoformat()}


@router.post("/internal/auth/register", status_code=202)
async def register(payload: s.RegisterIn, request: Request,
                   session: AsyncSession = Depends(get_session)):
    email = a.normalize_email(payload.email)
    _service(request, "register", email)
    name = " ".join(payload.display_name.split())
    if len(name) < 2:
        raise unprocessable("invalid_name", "Enter your full name.")
    if not a.valid_email(email):
        raise unprocessable("invalid_email", "Enter a valid email address.")
    problem = a.validate_password(payload.password)
    if problem:
        raise unprocessable("weak_password", problem)
    existing = await _user_by_email(session, email)
    if existing is not None:
        # Generic response (no account discovery). A still-unverified
        # account gets a fresh verification link; its password is NOT
        # overwritten by whoever submitted this form.
        if existing.status == "pending_verification" \
                and existing.email_verified_at is None:
            await _send_verification(request, session, existing)
        return GENERIC
    user = m.User(email=email, display_name=name,
                  password_hash=a.hash_password(payload.password),
                  status="pending_verification")
    session.add(user)
    await session.flush()
    await a.ensure_role(session, user, "customer")  # always customer
    await _send_verification(request, session, user)
    return GENERIC


@router.post("/internal/auth/verify-email")
async def verify_email(payload: s.VerifyEmailIn, request: Request,
                       session: AsyncSession = Depends(get_session)):
    _service(request, "verify-email")
    user = await a.consume_token(session, payload.token, "email_verification")
    if user is None:
        raise unprocessable("invalid_token",
                            "This verification link is invalid or has expired.")
    if user.status == "disabled":
        raise ApiError(403, "account_disabled", "This account is disabled.")
    user.email_verified_at = user.email_verified_at or a.now()
    if user.status == "pending_verification":
        user.status = "active"
    await session.flush()
    return {"status": "verified", "email": user.email}


@router.post("/internal/auth/resend-verification", status_code=202)
async def resend_verification(payload: s.ResendVerificationIn, request: Request,
                              session: AsyncSession = Depends(get_session)):
    email = a.normalize_email(payload.email)
    _service(request, "resend-verification", email)
    user = await _user_by_email(session, email)
    if user is not None and user.email_verified_at is None \
            and user.status == "pending_verification":
        await _send_verification(request, session, user)
    return GENERIC


@router.post("/internal/auth/verify-credentials")
async def verify_credentials(payload: s.VerifyCredentialsIn, request: Request,
                             session: AsyncSession = Depends(get_session)):
    email = a.normalize_email(payload.email)
    _service(request, "verify-credentials", email)
    user = await _user_by_email(session, email)
    # Dummy-hash verification keeps timing uniform for unknown emails.
    ok = a.verify_password(user.password_hash if user else None, payload.password)
    if user is None or not ok:
        raise ApiError(401, "invalid_credentials",
                       "Email or password is incorrect.")
    if user.status == "disabled":
        raise ApiError(403, "account_disabled", "This account is disabled.")
    if user.email_verified_at is None or user.status != "active":
        raise ApiError(403, "email_not_verified",
                       "Verify your email before signing in.")
    return await _session_out(session, settings_for(request), user)


@router.post("/internal/auth/google")
async def google_exchange(payload: s.GoogleExchangeIn, request: Request,
                          session: AsyncSession = Depends(get_session)):
    """Exchange provider-validated Google claims for a VÉLUNE session.

    No auto-linking: if the Google email matches an existing account that
    is not already linked to this Google subject, return a safe conflict.
    """
    email = a.normalize_email(payload.email)
    _service(request, "google", email)
    if not payload.email_verified:
        raise ApiError(403, "google_email_unverified",
                       "Your Google email is not verified.")
    if not a.valid_email(email):
        raise unprocessable("invalid_email", "Enter a valid email address.")
    identity = (await session.execute(
        select(m.ProviderIdentity).where(
            m.ProviderIdentity.provider == "google",
            m.ProviderIdentity.provider_subject == payload.subject)
    )).scalar_one_or_none()
    if identity is not None:
        user = await session.get(m.User, identity.user_id)
        if user is None or user.status == "disabled":
            raise ApiError(403, "account_disabled", "This account is disabled.")
        return await _session_out(session, settings_for(request), user)
    existing = await _user_by_email(session, email)
    if existing is not None:
        raise conflict(
            "google_link_required",
            "An account with this email already exists. Sign in with your "
            "password first, then link Google from account settings.")
    name = " ".join(payload.display_name.split()) or email.split("@")[0]
    user = m.User(email=email, display_name=name[:100], password_hash=None,
                  email_verified_at=a.now(), status="active")
    session.add(user)
    await session.flush()
    await a.ensure_role(session, user, "customer")
    session.add(m.ProviderIdentity(user_id=user.id, provider="google",
                                   provider_subject=payload.subject,
                                   provider_email=email))
    await session.flush()
    return await _session_out(session, settings_for(request), user)


@router.post("/internal/auth/google/link")
async def google_link(payload: s.GoogleLinkIn, request: Request,
                      session: AsyncSession = Depends(get_session)):
    """Explicit linking: authenticated session + fresh password check."""
    email = a.normalize_email(payload.email)
    _service(request, "google", email)
    if not payload.email_verified:
        raise ApiError(403, "google_email_unverified",
                       "Your Google email is not verified.")
    record = await session.get(m.UserSession, payload.session_id)
    if record is None or record.user_id != payload.user_id \
            or record.revoked_at is not None or record.expires_at <= a.now():
        raise ApiError(401, "unauthorized", "Authentication required.")
    user = await session.get(m.User, payload.user_id)
    if user is None or user.status != "active":
        raise ApiError(403, "account_disabled", "This account is disabled.")
    if user.password_hash is not None:
        if not payload.current_password or not a.verify_password(
                user.password_hash, payload.current_password):
            raise ApiError(401, "invalid_credentials",
                           "Current password is incorrect.")
    identity = (await session.execute(
        select(m.ProviderIdentity).where(
            m.ProviderIdentity.provider == "google",
            m.ProviderIdentity.provider_subject == payload.subject)
    )).scalar_one_or_none()
    if identity is not None:
        if identity.user_id == user.id:
            return {"status": "linked", "email": user.email}
        raise conflict("google_already_linked",
                       "This Google account is linked to another VÉLUNE account.")
    session.add(m.ProviderIdentity(user_id=user.id, provider="google",
                                   provider_subject=payload.subject,
                                   provider_email=email))
    await session.flush()
    return {"status": "linked", "email": user.email}


@router.post("/internal/auth/forgot-password", status_code=202)
async def forgot_password(payload: s.ForgotPasswordIn, request: Request,
                          session: AsyncSession = Depends(get_session)):
    email = a.normalize_email(payload.email)
    _service(request, "forgot-password", email)
    user = await _user_by_email(session, email)
    if user is not None and user.status == "active":
        settings = settings_for(request)
        token = await a.issue_token(session, user, "password_reset",
                                    a.RESET_TOKEN_TTL)
        link = a.app_link(settings, "/account/reset", token)
        await a.send_mail(
            request.app, settings, to=user.email,
            subject="Reset your VÉLUNE password",
            text=(f"Reset your VÉLUNE password (link expires in 1 hour):\n"
                  f"{link}\n\nIf you did not request this, ignore this email."))
    return GENERIC  # generic either way: no account discovery


@router.post("/internal/auth/reset-password")
async def reset_password(payload: s.ResetPasswordIn, request: Request,
                         session: AsyncSession = Depends(get_session)):
    _service(request, "reset-password")
    problem = a.validate_password(payload.new_password)
    if problem:
        raise unprocessable("weak_password", problem)
    user = await a.consume_token(session, payload.token, "password_reset")
    if user is None:
        raise unprocessable("invalid_token",
                            "This reset link is invalid or has expired.")
    if user.status == "disabled":
        raise ApiError(403, "account_disabled", "This account is disabled.")
    user.password_hash = a.hash_password(payload.new_password)
    user.email_verified_at = user.email_verified_at or a.now()
    if user.status == "pending_verification":
        user.status = "active"
    await a.revoke_sessions(session, user.id, "password_reset")
    await session.flush()
    return {"status": "password_reset"}


@router.post("/internal/auth/logout")
async def internal_logout(payload: s.InternalLogoutIn, request: Request,
                          session: AsyncSession = Depends(get_session)):
    _service(request, "logout")
    record = await session.get(m.UserSession, payload.session_id)
    if record is not None and record.revoked_at is None:
        record.revoked_at = a.now()
        record.revoke_reason = "logout"
        await session.flush()
    return {"status": "signed_out"}


@router.post("/internal/auth/session")
async def internal_session(payload: s.InternalLogoutIn, request: Request,
                           session: AsyncSession = Depends(get_session)):
    """Session lookup for the Next.js server (revocation/expiry check)."""
    _service(request, "session")
    record = await session.get(m.UserSession, payload.session_id)
    settings = settings_for(request)
    if record is None or record.revoked_at is not None \
            or record.expires_at <= a.now() \
            or record.last_seen_at.timestamp() + settings.session_idle_seconds \
            <= a.now().timestamp():
        raise ApiError(401, "unauthorized", "Authentication required.")
    user = await session.get(m.User, record.user_id)
    if user is None or user.status != "active":
        raise ApiError(401, "unauthorized", "Authentication required.")
    roles = await a.roles_for(session, user.id)
    return {"user": a.user_out(user, roles),
            "session_expires_at": record.expires_at.isoformat()}


# ------------------------------------------------- customer session actions
@router.post("/me/logout")
async def logout(session: AsyncSession = Depends(get_session),
                 principal: Principal = Depends(get_current_principal)):
    if principal.session_id is not None:
        record = await session.get(m.UserSession, principal.session_id)
        if record is not None and record.revoked_at is None:
            record.revoked_at = a.now()
            record.revoke_reason = "logout"
            await session.flush()
    return {"status": "signed_out"}


@router.post("/me/password")
async def change_password(payload: s.ChangePasswordIn,
                          session: AsyncSession = Depends(get_session),
                          principal: Principal = Depends(get_current_principal)):
    user = await session.get(m.User, principal.user_id)
    if user is None:
        raise ApiError(401, "unauthorized", "Authentication required.")
    if user.password_hash is None:
        raise conflict("no_password_set",
                       "This account signs in with Google. Use password "
                       "recovery to set a password.")
    if not a.verify_password(user.password_hash, payload.current_password):
        raise ApiError(401, "invalid_credentials",
                       "Current password is incorrect.")
    problem = a.validate_password(payload.new_password)
    if problem:
        raise unprocessable("weak_password", problem)
    user.password_hash = a.hash_password(payload.new_password)
    # Security change: revoke every session (including this one) so all
    # devices must sign in again with the new password.
    await a.revoke_sessions(session, user.id, "password_change")
    await session.flush()
    return {"status": "password_changed", "sign_in_again": True}
