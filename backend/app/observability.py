"""Optional Sentry reporting + structured logs (Phase 6.5).

Reporting is OFF unless SENTRY_DSN is set (server-side only). A minimal
first-party envelope client is used instead of the full SDK: it keeps
the 2 vCPU / 4 GiB budget, has no session replay, no tracing, no
profiling, and — critically — every event passes through
:func:`redact_event` before it can leave the process.

Redaction policy: no request/response bodies, no authentication or
cookie headers, no form inputs, no query strings (token-bearing or
otherwise), no addresses, no image bytes, no chat content, no emails.
Only the exception type, a scrubbed message, the route path template,
status, environment and the request ID are reported.
"""
from __future__ import annotations

import json
import logging
import re
import urllib.parse
import uuid
from datetime import datetime, timezone

from app.config import Settings

logger = logging.getLogger("velune.observability")

_SENSITIVE_KEY = re.compile(
    r"(password|passwd|secret|token|cookie|authorization|auth|api[_-]?key|"
    r"session|otp|pin|cvv|pan|card|address|email|phone|chat|message|body|"
    r"image|photo|portrait|query|input|form)", re.I)
_TOKEN_LIKE = re.compile(
    r"([A-Za-z0-9_\-]{24,}|[\w.+-]+@[\w-]+\.[\w.]+|"
    r"\b\d{13,19}\b|Bearer\s+\S+|token=\S+)", re.I)
_MAX_STR = 300


def scrub_text(value: str) -> str:
    """Remove token/email/card-like substrings and cap length."""
    return _TOKEN_LIKE.sub("[redacted]", str(value))[:_MAX_STR]


def redact_value(key: str, value):
    if _SENSITIVE_KEY.search(key):
        return "[redacted]"
    if isinstance(value, dict):
        return {k: redact_value(k, v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [redact_value(key, v) for v in value[:20]]
    if isinstance(value, str):
        return scrub_text(value)
    if isinstance(value, (int, float, bool)) or value is None:
        return value
    return scrub_text(str(value))


def redact_event(event: dict) -> dict:
    """Return a copy safe to send: allowlisted top-level shape only."""
    out: dict = {}
    for key in ("event_id", "timestamp", "platform", "level",
                "environment", "release", "logger"):
        if key in event:
            out[key] = redact_value(key, event[key])
    if "exception" in event:
        values = []
        for item in (event["exception"].get("values") or [])[:5]:
            values.append({
                "type": scrub_text(str(item.get("type", "Error")))[:100],
                "value": scrub_text(str(item.get("value", ""))),
            })
        out["exception"] = {"values": values}
    if "request" in event:
        req = event["request"] or {}
        # Path only: query string, headers, cookies and body never leave.
        url = str(req.get("url", ""))
        path = urllib.parse.urlsplit(url).path if url else ""
        out["request"] = {"method": scrub_text(str(req.get("method", "")))[:10],
                          "url": scrub_text(path)}
    if "tags" in event:
        out["tags"] = {k: redact_value(k, v)
                       for k, v in (event["tags"] or {}).items()
                       if k in ("request_id", "route", "status_code",
                                "service")}
    # Deliberately dropped: breadcrumbs, user, contexts, extra, replay,
    # attachments — anything that could carry payloads or PII.
    return out


def build_event(settings: Settings, exc: BaseException, *,
                request_id: str | None, method: str, path: str,
                status_code: int = 500) -> dict:
    return redact_event({
        "event_id": uuid.uuid4().hex,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "platform": "python",
        "level": "error",
        "environment": settings.sentry_environment,
        "logger": "velune.api",
        "exception": {"values": [{"type": type(exc).__name__,
                                  "value": str(exc)}]},
        "request": {"method": method, "url": path},
        "tags": {"request_id": request_id or "", "route": path,
                 "status_code": status_code, "service": "velune-api"},
    })


def _envelope_url(dsn: str) -> tuple[str, str] | None:
    """Parse a Sentry DSN into (envelope URL, public key)."""
    try:
        parts = urllib.parse.urlsplit(dsn)
        project = parts.path.strip("/").split("/")[-1]
        if not parts.hostname or not parts.username or not project.isdigit():
            return None
        scheme = parts.scheme or "https"
        host = parts.hostname + (f":{parts.port}" if parts.port else "")
        return (f"{scheme}://{host}/api/{project}/envelope/",
                parts.username)
    except Exception:
        return None


async def capture_exception(settings: Settings, exc: BaseException, *,
                            request_id: str | None = None, method: str = "",
                            path: str = "", status_code: int = 500,
                            transport=None) -> bool:
    """Report one redacted event. No-op (False) when Sentry is off.

    ``transport`` (tests) is an async callable(url, headers, body).
    Reporting failures are swallowed — monitoring must never break the
    store.
    """
    if not settings.sentry_dsn:
        return False
    parsed = _envelope_url(settings.sentry_dsn)
    if parsed is None:
        logger.warning("SENTRY_DSN is malformed; reporting disabled")
        return False
    url, public_key = parsed
    event = build_event(settings, exc, request_id=request_id,
                        method=method, path=path, status_code=status_code)
    body = "\n".join([
        json.dumps({"event_id": event["event_id"],
                    "sent_at": datetime.now(timezone.utc).isoformat()}),
        json.dumps({"type": "event"}),
        json.dumps(event),
    ]).encode()
    headers = {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": (f"Sentry sentry_version=7, "
                          f"sentry_client=velune/6.5, "
                          f"sentry_key={public_key}"),
    }
    try:
        if transport is not None:
            await transport(url, headers, body)
        else:
            import httpx

            async with httpx.AsyncClient(timeout=5) as client:
                await client.post(url, headers=headers, content=body)
    except Exception:  # noqa: BLE001 - monitoring never breaks shopping
        logger.warning("sentry report failed (suppressed)")
        return False
    return True


# ---------------------------------------------------------- structured logs
class JsonLogFormatter(logging.Formatter):
    """One JSON object per line on stdout (CloudWatch-ready).

    Fields: ts, level, logger, msg (scrubbed), plus request_id/method/
    path/status/duration_ms when supplied via ``extra``. No bodies,
    headers, query strings or addresses are ever attached by callers,
    and the message is scrubbed defensively.
    """

    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "ts": datetime.fromtimestamp(
                record.created, tz=timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "msg": scrub_text(record.getMessage()),
        }
        for field in ("request_id", "method", "path", "status",
                      "duration_ms"):
            value = getattr(record, field, None)
            if value is not None:
                payload[field] = (scrub_text(value)
                                  if isinstance(value, str) else value)
        if record.exc_info and record.exc_info[0] is not None:
            payload["exception"] = record.exc_info[0].__name__
        return json.dumps(payload)


def configure_logging(settings: Settings) -> None:
    if settings.log_format != "json":
        return
    handler = logging.StreamHandler()
    handler.setFormatter(JsonLogFormatter())
    root = logging.getLogger("velune")
    root.handlers = [handler]
    root.setLevel(logging.INFO)
    root.propagate = False
