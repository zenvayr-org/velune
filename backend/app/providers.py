"""Phase 6.1 typed provider configuration and status.

Every external provider is in exactly one state:
- ``disabled``    — intentionally off (flag/backend choice); feature has a
                    local/simulated fallback and shopping continues.
- ``incomplete``  — enabled/selected but required settings are missing.
- ``ready``       — configured (not proof a live call was made).
- ``unavailable`` — configured but a runtime check failed (set by callers
                    via :func:`mark_unavailable`, in-memory only).

Status output contains variable *names* and states only — never values,
credentials, or raw upstream errors — so it is safe for health endpoints.
Security-critical misconfiguration (production without auth secrets, a
malformed assertion key, an unknown mail/media backend, a non-simulated
payment mode) fails startup clearly via :func:`validate_startup`.
"""
from __future__ import annotations

import asyncio
import enum
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

from app.config import Settings


class ProviderState(str, enum.Enum):
    DISABLED = "disabled"
    INCOMPLETE = "incomplete"
    READY = "ready"
    UNAVAILABLE = "unavailable"


@dataclass(frozen=True)
class ProviderStatus:
    name: str
    state: ProviderState
    # Names of missing variables only; never values.
    missing: tuple[str, ...] = ()
    detail: str = ""

    def public(self) -> dict:
        return {"state": self.state.value,
                "missing": list(self.missing), "detail": self.detail}


_unavailable: dict[str, str] = {}


def mark_unavailable(name: str, detail: str = "temporarily unavailable") -> None:
    """Record a runtime provider failure (safe detail, no raw errors)."""
    _unavailable[name] = detail


def clear_unavailable(name: str) -> None:
    _unavailable.pop(name, None)


def _status(name: str, state: ProviderState, missing=(), detail="") -> ProviderStatus:
    if state is ProviderState.READY and name in _unavailable:
        return ProviderStatus(name, ProviderState.UNAVAILABLE, (), _unavailable[name])
    return ProviderStatus(name, state, tuple(missing), detail)


def provider_status(settings: Settings) -> dict[str, ProviderStatus]:
    """Consolidated provider matrix (6.1). Pure function of settings."""
    out: dict[str, ProviderStatus] = {}

    # Database (Neon in dev/prod, disposable PG in tests).
    out["database"] = _status(
        "database",
        ProviderState.READY if settings.database_url else ProviderState.INCOMPLETE,
        () if settings.database_url else ("DATABASE_URL",))

    # Auth assertion verification (security-critical).
    auth_missing = [n for n, v in (
        ("ASSERTION_PUBLIC_KEY", settings.assertion_public_key),
        ("SERVICE_AUTH_SECRET", settings.service_auth_secret)) if not v]
    out["auth"] = _status(
        "auth",
        ProviderState.INCOMPLETE if auth_missing else ProviderState.READY,
        auth_missing)

    # Media (6.2): local adapter is a deliberate disabled-external state.
    if settings.media_backend == "local":
        out["media"] = _status("media", ProviderState.DISABLED,
                               detail="local adapter; no external uploads")
    elif settings.media_backend == "cloudinary":
        missing = [n for n, v in (
            ("CLOUDINARY_CLOUD_NAME", settings.cloudinary_cloud_name),
            ("CLOUDINARY_API_KEY", settings.cloudinary_api_key),
            ("CLOUDINARY_API_SECRET", settings.cloudinary_api_secret)) if not v]
        out["media"] = _status(
            "media",
            ProviderState.INCOMPLETE if missing else ProviderState.READY,
            missing, "cloudinary signed uploads")
    else:
        out["media"] = _status("media", ProviderState.INCOMPLETE,
                               detail="unknown MEDIA_BACKEND")

    # Mail: capture is local-only; resend needs its key.
    if settings.mail_backend == "capture":
        out["mail"] = _status("mail", ProviderState.DISABLED,
                              detail="local capture; no real sending")
    elif settings.mail_backend == "resend":
        missing = () if settings.resend_api_key else ("RESEND_API_KEY",)
        detail = "resend" + ("" if settings.resend_webhook_secret
                             else " (webhook off: RESEND_WEBHOOK_SECRET)")
        out["mail"] = _status(
            "mail",
            ProviderState.INCOMPLETE if missing else ProviderState.READY,
            missing, detail)
    else:
        out["mail"] = _status("mail", ProviderState.INCOMPLETE,
                              detail="unknown MAIL_BACKEND")

    # Gemini: two independent server-only flags, default off.
    gemini_on = settings.gemini_stylist_enabled or settings.gemini_admin_enabled
    if not gemini_on:
        out["gemini"] = _status("gemini", ProviderState.DISABLED,
                                detail="local catalog planner")
    elif not settings.gemini_api_key:
        out["gemini"] = _status("gemini", ProviderState.INCOMPLETE,
                                ("GEMINI_API_KEY",))
    else:
        out["gemini"] = _status("gemini", ProviderState.READY,
                                detail=settings.gemini_model)

    # Local AI models are optional at startup; search degrades honestly.
    out["ai_models"] = _status(
        "ai_models", ProviderState.READY,
        detail="lazy ONNX; missing weights report unavailable per request")

    out["monitoring"] = _status(
        "monitoring",
        ProviderState.READY if settings.sentry_dsn else ProviderState.DISABLED,
        detail="sentry" if settings.sentry_dsn else "off by default locally")

    # Payments/shipping are simulated by policy, never a live provider.
    out["payments"] = _status("payments", ProviderState.DISABLED,
                              detail=f"mode={settings.payment_mode}")
    out["shipping"] = _status("shipping", ProviderState.DISABLED,
                              detail=f"mode={settings.shipping_mode}")
    return out


class StartupConfigError(RuntimeError):
    """Invalid security-critical configuration; startup must fail clearly."""


def validate_startup(settings: Settings) -> None:
    """Fail clearly on invalid security-critical settings only.

    Missing optional provider keys (Gemini, Sentry, Cloudinary, Resend)
    never stop shopping; they surface as disabled/incomplete instead.
    """
    problems: list[str] = []
    if settings.media_backend not in ("local", "cloudinary"):
        problems.append("MEDIA_BACKEND must be 'local' or 'cloudinary'")
    if settings.mail_backend not in ("capture", "resend"):
        problems.append("MAIL_BACKEND must be 'capture' or 'resend'")
    if settings.payment_mode != "simulated":
        problems.append("PAYMENT_MODE must stay 'simulated' (no live gateway "
                        "is authorized)")
    if settings.shipping_mode != "simulated":
        problems.append("SHIPPING_MODE must stay 'simulated'")
    if settings.log_format not in ("text", "json"):
        problems.append("LOG_FORMAT must be 'text' or 'json'")
    if settings.assertion_public_key:
        key = settings.assertion_public_key.replace("\\n", "\n")
        if "BEGIN PUBLIC KEY" not in key:
            problems.append("ASSERTION_PUBLIC_KEY is not a PEM public key")
    if settings.app_env == "production":
        for name, value in (
                ("DATABASE_URL", settings.database_url),
                ("ASSERTION_PUBLIC_KEY", settings.assertion_public_key),
                ("SERVICE_AUTH_SECRET", settings.service_auth_secret)):
            if not value:
                problems.append(f"{name} is required in production")
        if settings.media_backend == "cloudinary":
            for name, value in (
                    ("CLOUDINARY_CLOUD_NAME", settings.cloudinary_cloud_name),
                    ("CLOUDINARY_API_KEY", settings.cloudinary_api_key),
                    ("CLOUDINARY_API_SECRET", settings.cloudinary_api_secret)):
                if not value:
                    problems.append(f"{name} is required when "
                                    "MEDIA_BACKEND=cloudinary in production")
    if problems:
        raise StartupConfigError(
            "Invalid configuration: " + "; ".join(problems))


async def bounded_retry[T](operation: Callable[[], Awaitable[T]], *,
                           settings: Settings, safe: bool,
                           timeout: float | None = None) -> T:
    """Finite timeout + bounded retries, only for safe operations.

    ``safe`` must be True only for idempotent reads/verification; unsafe
    writes are attempted exactly once. Backoff is short and capped.
    """
    attempts = 1 + max(0, settings.provider_max_retries) if safe else 1
    limit = timeout or settings.provider_timeout_seconds
    last: Exception | None = None
    for attempt in range(attempts):
        try:
            return await asyncio.wait_for(operation(), timeout=limit)
        except Exception as exc:  # noqa: BLE001 - re-raised after bounds
            last = exc
            if attempt + 1 < attempts:
                await asyncio.sleep(min(0.25 * (2 ** attempt), 2.0))
    assert last is not None
    raise last
