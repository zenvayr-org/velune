"""Transactional email: templates + persistent outbox (Phase 6.3).

Design
------
* Callers ``enqueue`` an event in the SAME transaction as the business
  change (order placed, status transition, account created). The unique
  ``event_key`` makes repeats no-ops across restarts — a repeated
  checkout produces one order and one confirmation event.
* ``dispatch_event`` / ``process_due`` attempt delivery and record the
  outcome on the row. A delivery failure never rolls back or retries
  the business transaction; the event stays pending with exponential
  backoff until ``MAIL_MAX_ATTEMPTS``, then parks as ``failed``.
  Run ``python -m app.mailer`` (cron/worker) to drain due events.
* Payloads contain identifiers only. Security links are issued fresh at
  dispatch time from the hashed-token store, so no plaintext token is
  ever persisted in a job payload or written to logs.
* Backends: ``capture`` (default; in-memory outbox + optional dev JSONL
  file, no real sending) and ``resend`` (explicit opt-in, server-only
  key, stable ``Idempotency-Key`` = event_key). Credentials alone never
  enable sending: MAIL_BACKEND must be set to ``resend`` explicitly.
* Templates render HTML (every interpolated value escaped) plus a
  plain-text alternative, links only on the allowlisted APP_ORIGIN,
  and demo wording that never claims payment was collected or a parcel
  was dispatched.
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import html
import json
import logging
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app import models as m
from app.config import Settings

logger = logging.getLogger("velune.mail")

KINDS = ("email_verification", "password_reset", "order_confirmation",
         "shipping_status")
DEMO_NOTE = ("This is a VÉLUNE demonstration store. No payment has been "
             "collected and no parcel has been dispatched.")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _money(minor: int, currency: str) -> str:
    return f"{currency} {minor / 100:,.2f}"


# ------------------------------------------------------------------ enqueue
async def enqueue(session: AsyncSession, *, event_key: str, kind: str,
                  recipient: str, payload: dict) -> m.EmailOutbox:
    """Insert the event if absent; return the (possibly existing) row.

    Payload must contain identifiers only — reject token-like keys so a
    plaintext secret can never be persisted by accident.
    """
    if kind not in KINDS:
        raise ValueError(f"unknown email kind: {kind}")
    for key in payload:
        if any(s in key.lower() for s in ("token", "password", "secret")):
            raise ValueError(f"email payload must not contain '{key}'")
    stmt = pg_insert(m.EmailOutbox).values(
        id=uuid.uuid4(), event_key=event_key, kind=kind,
        recipient=recipient, payload=payload, status="pending",
        attempts=0).on_conflict_do_nothing(
            index_elements=["event_key"]).returning(m.EmailOutbox.id)
    inserted = (await session.execute(stmt)).scalar_one_or_none()
    if inserted is not None:
        await session.flush()
        return await session.get(m.EmailOutbox, inserted)
    return (await session.execute(
        select(m.EmailOutbox).where(
            m.EmailOutbox.event_key == event_key))).scalar_one()


# ---------------------------------------------------------------- templates
def _wrap(title: str, body_html: str, body_text: str) -> tuple[str, str]:
    page = (
        "<!doctype html><html><body style=\"font-family:Georgia,serif;"
        "color:#1c1917;background:#faf7f2;padding:32px\">"
        f"<h1 style=\"font-size:24px\">{html.escape(title)}</h1>"
        f"{body_html}"
        f"<p style=\"color:#78716c;font-size:13px\">{html.escape(DEMO_NOTE)}</p>"
        "</body></html>")
    return page, f"{body_text}\n\n{DEMO_NOTE}"


def render_verification(*, display_name: str, link: str) -> dict:
    name = html.escape(display_name)
    href = html.escape(link, quote=True)
    body_html = (f"<p>Welcome to VÉLUNE, {name}.</p>"
                 f"<p><a href=\"{href}\">Verify your email</a> "
                 "(link expires in 24 hours).</p>"
                 "<p>If you did not create this account, ignore this "
                 "email.</p>")
    body_text = (f"Welcome to VÉLUNE, {display_name}.\n\n"
                 f"Verify your email (link expires in 24 hours):\n{link}\n\n"
                 "If you did not create this account, ignore this email.")
    page, text = _wrap("Verify your VÉLUNE email", body_html, body_text)
    return {"subject": "Verify your VÉLUNE email", "html": page, "text": text}


def render_password_reset(*, link: str) -> dict:
    href = html.escape(link, quote=True)
    body_html = (f"<p><a href=\"{href}\">Reset your VÉLUNE password</a> "
                 "(link expires in 1 hour).</p>"
                 "<p>If you did not request this, ignore this email.</p>")
    body_text = (f"Reset your VÉLUNE password (link expires in 1 hour):\n"
                 f"{link}\n\nIf you did not request this, ignore this email.")
    page, text = _wrap("Reset your VÉLUNE password", body_html, body_text)
    return {"subject": "Reset your VÉLUNE password", "html": page,
            "text": text}


def render_order_confirmation(*, order_number: str, items: list[dict],
                              total_minor: int, currency: str,
                              payment_method: str, order_link: str) -> dict:
    rows_html = "".join(
        f"<li>{html.escape(i['name'])} ({html.escape(i['color'])}, "
        f"{html.escape(i['size'])}) × {int(i['quantity'])} — "
        f"{html.escape(_money(i['line_total_minor'], currency))}</li>"
        for i in items)
    rows_text = "\n".join(
        f"- {i['name']} ({i['color']}, {i['size']}) x {i['quantity']} — "
        f"{_money(i['line_total_minor'], currency)}" for i in items)
    method = {"cod": "Cash on delivery (unpaid — pay on delivery in a "
                      "real store; nothing is due in this demo)",
              "easypaisa": "Easypaisa (simulated)",
              "jazzcash": "JazzCash (simulated)",
              "card-demo": "Card (demonstration only)"}.get(
                  payment_method, "Simulated")
    body_html = (
        f"<p>Thank you — your demonstration order "
        f"<strong>{html.escape(order_number)}</strong> is recorded.</p>"
        f"<ul>{rows_html}</ul>"
        f"<p>Total: {html.escape(_money(total_minor, currency))}<br>"
        f"Payment method: {html.escape(method)}</p>"
        f"<p><a href=\"{html.escape(order_link, quote=True)}\">"
        "View your order</a></p>")
    body_text = (
        f"Thank you — your demonstration order {order_number} is "
        f"recorded.\n\n{rows_text}\n\n"
        f"Total: {_money(total_minor, currency)}\n"
        f"Payment method: {method}\n\nView your order: {order_link}")
    page, text = _wrap("Your VÉLUNE demonstration order", body_html, body_text)
    return {"subject": f"VÉLUNE demonstration order {order_number}",
            "html": page, "text": text}


def render_shipping_status(*, order_number: str, status: str,
                           order_link: str) -> dict:
    label = {"shipped": "marked as shipped in the demonstration admin",
             "delivered": "marked as delivered in the demonstration admin",
             }.get(status, f"updated to {status}")
    body_html = (
        f"<p>Your demonstration order "
        f"<strong>{html.escape(order_number)}</strong> was "
        f"{html.escape(label)}.</p>"
        "<p>This is a simulated status change only — no courier is "
        "involved and nothing is in transit.</p>"
        f"<p><a href=\"{html.escape(order_link, quote=True)}\">"
        "View your order</a></p>")
    body_text = (
        f"Your demonstration order {order_number} was {label}.\n\n"
        "This is a simulated status change only — no courier is "
        f"involved and nothing is in transit.\n\nView your order: "
        f"{order_link}")
    page, text = _wrap("VÉLUNE demonstration order update", body_html,
                       body_text)
    return {"subject": f"VÉLUNE demonstration order {order_number} update",
            "html": page, "text": text}


# ----------------------------------------------------------------- dispatch
async def _render(session: AsyncSession, settings: Settings,
                  event: m.EmailOutbox) -> dict | None:
    """Render at dispatch time; None means the event is now moot (skip)."""
    from app import auth as a  # late import: auth imports mailer lazily too

    payload = event.payload or {}
    origin = settings.app_origin.rstrip("/")
    if event.kind in ("email_verification", "password_reset"):
        user = await session.get(m.User, uuid.UUID(payload["user_id"]))
        if user is None or user.status == "disabled":
            return None
        if event.kind == "email_verification":
            if user.email_verified_at is not None:
                return None
            token = await a.issue_token(session, user, "email_verification",
                                        a.VERIFY_TOKEN_TTL)
            link = a.app_link(settings, "/account/verify", token)
            return render_verification(display_name=user.display_name,
                                       link=link)
        if user.status != "active":
            return None
        token = await a.issue_token(session, user, "password_reset",
                                    a.RESET_TOKEN_TTL)
        link = a.app_link(settings, "/account/reset", token)
        return render_password_reset(link=link)
    order = await session.get(m.Order, uuid.UUID(payload["order_id"]))
    if order is None:
        return None
    order_link = f"{origin}/account"
    if event.kind == "order_confirmation":
        items = (await session.execute(
            select(m.OrderItem).where(m.OrderItem.order_id == order.id)
            .order_by(m.OrderItem.product_name_snapshot))).scalars().all()
        payment = (await session.execute(
            select(m.Payment).where(m.Payment.order_id == order.id)
            .order_by(m.Payment.created_at.desc()))).scalars().first()
        return render_order_confirmation(
            order_number=order.order_number,
            items=[{"name": i.product_name_snapshot,
                    "color": i.color_snapshot, "size": i.size_snapshot,
                    "quantity": i.quantity,
                    "line_total_minor": i.line_total_minor} for i in items],
            total_minor=order.total_minor, currency=order.currency,
            payment_method=payment.method if payment else "cod",
            order_link=order_link)
    return render_shipping_status(
        order_number=order.order_number,
        status=str(payload.get("status", order.status)),
        order_link=order_link)


async def _deliver(app, settings: Settings, event: m.EmailOutbox,
                   message: dict, transport=None) -> str | None:
    """Send via the configured backend; return provider message id.

    ``transport`` (tests) is an async callable(settings, event, message)
    returning a provider id or raising. No live send happens unless
    MAIL_BACKEND=resend with a key, or a test injects a fake transport.
    """
    if transport is not None:
        return await transport(settings, event, message)
    injected = getattr(app.state, "mail_transport", None) if app else None
    if injected is not None:
        return await injected(settings, event, message)
    if settings.mail_backend == "resend":
        if not settings.resend_api_key:
            raise RuntimeError("resend_not_configured")
        import httpx

        async with httpx.AsyncClient(
                timeout=settings.provider_timeout_seconds) as client:
            resp = await client.post(
                "https://api.resend.com/emails",
                headers={
                    "Authorization": f"Bearer {settings.resend_api_key}",
                    # Stable across retries/restarts: provider dedupes.
                    "Idempotency-Key": event.event_key,
                },
                json={"from": settings.mail_from, "to": [event.recipient],
                      "subject": message["subject"],
                      "html": message["html"], "text": message["text"]})
            resp.raise_for_status()
            return str(resp.json().get("id") or "") or None
    # Capture (default): local only, never a real send.
    record = {"to": event.recipient, "subject": message["subject"],
              "text": message["text"], "html": message["html"],
              "from": settings.mail_from, "backend": "capture",
              "event_key": event.event_key, "kind": event.kind}
    outbox = getattr(app.state, "mail_outbox", None) if app else None
    if outbox is not None:
        outbox.append(record)
    if settings.mail_capture_file:
        path = Path(settings.mail_capture_file)
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(record) + "\n")
    return None


async def dispatch_event(app, session: AsyncSession, settings: Settings,
                         event: m.EmailOutbox, transport=None) -> str:
    """Attempt one delivery; returns the resulting status.

    Never raises for delivery problems — the business transaction that
    enqueued the event must not be retried because email failed.
    """
    if event.status != "pending":
        return event.status
    if event.next_attempt_at is not None and event.next_attempt_at > _now():
        return "pending"  # backoff not yet due
    try:
        message = await _render(session, settings, event)
        if message is None:
            event.status = "skipped"
            await session.flush()
            return "skipped"
        provider_id = await _deliver(app, settings, event, message,
                                     transport=transport)
    except Exception as exc:  # noqa: BLE001 - recorded, never propagated
        event.attempts += 1
        event.last_error = type(exc).__name__  # class only, no payloads
        if event.attempts >= max(1, settings.mail_max_attempts):
            event.status = "failed"
            event.next_attempt_at = None
        else:
            backoff = min(30 * (2 ** (event.attempts - 1)), 3600)
            event.next_attempt_at = _now() + timedelta(seconds=backoff)
        await session.flush()
        logger.warning("email dispatch failed kind=%s attempts=%s err=%s",
                       event.kind, event.attempts, event.last_error)
        return event.status
    event.attempts += 1
    event.status = "sent"
    event.provider = settings.mail_backend
    event.provider_message_id = provider_id
    event.delivery_status = "sent"
    event.last_error = None
    event.next_attempt_at = None
    event.sent_at = _now()
    await session.flush()
    return "sent"


async def dispatch_by_key(app, session: AsyncSession, settings: Settings,
                          event_key: str, transport=None) -> str | None:
    event = (await session.execute(
        select(m.EmailOutbox).where(
            m.EmailOutbox.event_key == event_key))).scalar_one_or_none()
    if event is None:
        return None
    return await dispatch_event(app, session, settings, event,
                                transport=transport)


async def process_due(app, session: AsyncSession, settings: Settings,
                      *, limit: int = 50, transport=None) -> dict:
    """Drain due pending events (worker/cron entry point)."""
    rows = (await session.execute(
        select(m.EmailOutbox)
        .where(m.EmailOutbox.status == "pending",
               (m.EmailOutbox.next_attempt_at.is_(None))
               | (m.EmailOutbox.next_attempt_at <= _now()))
        .order_by(m.EmailOutbox.created_at).limit(limit))).scalars().all()
    counts: dict[str, int] = {}
    for event in rows:
        result = await dispatch_event(app, session, settings, event,
                                      transport=transport)
        counts[result] = counts.get(result, 0) + 1
    return counts


# ------------------------------------------------------------------ webhook
class WebhookError(Exception):
    pass


def verify_resend_webhook(secret: str, *, svix_id: str, svix_timestamp: str,
                          svix_signature: str, raw_body: bytes,
                          tolerance_seconds: int = 300) -> dict:
    """Verify a Resend (Svix-scheme) webhook over the RAW body.

    Raises WebhookError on any mismatch; returns the parsed event.
    """
    if not (svix_id and svix_timestamp and svix_signature):
        raise WebhookError("missing signature headers")
    try:
        ts = int(svix_timestamp)
    except ValueError:
        raise WebhookError("bad timestamp")
    if abs(time.time() - ts) > tolerance_seconds:
        raise WebhookError("stale timestamp")
    key_b64 = secret.removeprefix("whsec_")
    try:
        key = base64.b64decode(key_b64)
    except Exception:
        raise WebhookError("bad secret format")
    signed = f"{svix_id}.{svix_timestamp}.".encode() + raw_body
    expected = base64.b64encode(
        hmac.new(key, signed, hashlib.sha256).digest()).decode()
    provided = [part.split(",", 1)[1] for part in svix_signature.split()
                if part.startswith("v1,")]
    if not any(hmac.compare_digest(expected, p) for p in provided):
        raise WebhookError("signature mismatch")
    try:
        event = json.loads(raw_body)
    except ValueError:
        raise WebhookError("bad json")
    if not isinstance(event, dict) or "type" not in event:
        raise WebhookError("bad event")
    return event


async def record_webhook(session: AsyncSession, *, provider_event_id: str,
                         event: dict) -> str:
    """Dedupe + apply a verified delivery event. Returns outcome.

    Ownership: the provider message id must match an outbox row we sent;
    unknown ids are recorded but change nothing. Delivery status never
    touches payment/shipment/order status.
    """
    data = event.get("data") or {}
    message_id = str(data.get("email_id") or "") or None
    stmt = pg_insert(m.EmailWebhookEvent).values(
        id=uuid.uuid4(), provider="resend",
        provider_event_id=provider_event_id,
        event_type=str(event["type"])[:100],
        provider_message_id=message_id).on_conflict_do_nothing(
            index_elements=["provider_event_id"]).returning(
                m.EmailWebhookEvent.id)
    inserted = (await session.execute(stmt)).scalar_one_or_none()
    if inserted is None:
        return "duplicate"
    if message_id:
        row = (await session.execute(
            select(m.EmailOutbox).where(
                m.EmailOutbox.provider_message_id == message_id)
        )).scalar_one_or_none()
        if row is None:
            await session.flush()
            return "unknown_message"
        status_map = {"email.delivered": "delivered",
                      "email.bounced": "bounced",
                      "email.complained": "complained",
                      "email.delivery_delayed": "delayed",
                      "email.sent": "sent"}
        if event["type"] in status_map:
            row.delivery_status = status_map[event["type"]]
    await session.flush()
    return "recorded"


async def _main() -> None:  # pragma: no cover - worker entry point
    from app.config import get_settings
    from app.db import make_engine, make_session_factory

    settings = get_settings()
    engine = make_engine(settings.require("database_url"))
    factory = make_session_factory(engine)
    async with factory() as session:
        counts = await process_due(None, session, settings)
        await session.commit()
    await engine.dispose()
    print(json.dumps({"processed": counts}))


if __name__ == "__main__":  # pragma: no cover
    asyncio.run(_main())
