"""Phase 6.3 (Google + email outbox), 6.4 (Gemini hardening) and 6.5
(Sentry redaction + demo payment boundary) tests.

Everything is local: mail capture or injected fake transports, mocked
Gemini, captured Sentry envelopes. No live send/upload/billable call.
"""
import asyncio
import base64
import hashlib
import hmac
import json
import logging
import time
import uuid
from datetime import timedelta
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import func, select, update

from app import mailer, models as m, observability
from app import auth as auth_core
from app.ai import stylist as st
from app.config import Settings
from app.db import make_session_factory
from app.deps import Principal, get_current_principal
from app.main import create_app
from app.seed import seed_catalog
from tests.conftest import get_test_url

RUN = uuid.uuid4().hex[:8]
SERVICE_SECRET = "test-service-secret"
ADDRESS = {"recipient_name": "Test <Buyer>", "line1": "1 Demo Street",
           "city": "Mardan", "postal_code": "23200",
           "country": "Pakistan", "phone": "03001234567"}


@pytest.fixture(scope="module")
def factory():
    from sqlalchemy.ext.asyncio import create_async_engine
    from sqlalchemy.pool import NullPool

    engine = create_async_engine(get_test_url(), poolclass=NullPool,
                                 connect_args={"statement_cache_size": 0})
    yield make_session_factory(engine)


@pytest.fixture(scope="module", autouse=True)
async def seeded(factory):
    async with factory() as session:
        result = await seed_catalog(session)
        assert not result.invalid
        await session.commit()


def settings(**over):
    base = {"DATABASE_URL": get_test_url(), "MAIL_BACKEND": "capture",
            "MAIL_CAPTURE_FILE": "", "SERVICE_AUTH_SECRET": SERVICE_SECRET,
            "MEDIA_BACKEND": "local"}
    base.update({k.upper(): v for k, v in over.items()})
    return Settings(**base)


def make_client(factory, principal=None, **over):
    app = create_app(session_factory=factory, settings=settings(**over))
    if principal is not None:
        app.dependency_overrides[get_current_principal] = \
            lambda: principal
    client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                               base_url="http://test")
    return app, client


def svc(scope):
    return {"x-velune-service-auth": SERVICE_SECRET,
            "x-velune-service-scope": scope,
            "x-velune-client-ip": "203.0.113.20"}


async def guest_checkout(client, *, key, payment="cod", email=None):
    cart = (await client.post("/api/v1/carts")).json()
    headers = {"X-Guest-Cart-Token": cart["guest_token"]}
    products = (await client.get("/api/v1/products?page_size=1")).json()
    slug = products["items"][0]["slug"]
    detail = (await client.get(f"/api/v1/products/{slug}")).json()
    sku = next(v["sku"] for v in detail["variants"]
               if v["stock_available"] > 0)
    resp = await client.post(f"/api/v1/carts/{cart['id']}/items",
                             json={"sku": sku, "quantity": 1},
                             headers=headers)
    assert resp.status_code == 201, resp.text
    payload = {"cart_id": cart["id"],
               "email": email or f"buyer-{RUN}@example.com",
               "address": ADDRESS, "shipping_method": "standard",
               "payment_method": payment, "currency": "USD"}
    resp = await client.post("/api/v1/checkout", json=payload,
                             headers={**headers, "Idempotency-Key": key})
    return resp, payload, headers


# ------------------------------------------------------------- 6.3 templates
def test_templates_escape_html_and_demo_wording():
    msg = mailer.render_order_confirmation(
        order_number="VL-<b>1</b>",
        items=[{"name": "<script>alert(1)</script>", "color": "Red",
                "size": "M", "quantity": 1, "line_total_minor": 52000}],
        total_minor=52000, currency="USD", payment_method="cod",
        order_link="http://localhost:3000/account")
    assert "<script>" not in msg["html"]
    assert "&lt;script&gt;" in msg["html"]
    for body in (msg["html"], msg["text"]):
        assert "No payment has been collected" in body
        assert "no parcel has been dispatched" in body
        assert "unpaid" in body  # COD never shown as received
    ship = mailer.render_shipping_status(
        order_number="VL-1", status="shipped",
        order_link="http://localhost:3000/account")
    assert "simulated status change" in ship["text"]
    assert "nothing is in transit" in ship["text"]
    verify = mailer.render_verification(
        display_name="<img src=x onerror=1>",
        link="http://localhost:3000/account/verify?token=abc")
    assert "<img" not in verify["html"]


@pytest.mark.asyncio
async def test_enqueue_dedupes_and_rejects_token_payload(factory):
    async with factory() as session:
        key = f"test-dedupe:{RUN}"
        first = await mailer.enqueue(
            session, event_key=key, kind="order_confirmation",
            recipient="a@example.com", payload={"order_id": str(uuid.uuid4())})
        second = await mailer.enqueue(
            session, event_key=key, kind="order_confirmation",
            recipient="a@example.com", payload={"order_id": str(uuid.uuid4())})
        assert first.id == second.id
        with pytest.raises(ValueError):
            await mailer.enqueue(
                session, event_key=f"bad:{RUN}", kind="password_reset",
                recipient="a@example.com", payload={"token": "plaintext"})
        await session.rollback()


@pytest.mark.asyncio
async def test_repeated_checkout_one_order_one_confirmation(factory):
    app, client = make_client(factory)
    async with client:
        resp, payload, headers = await guest_checkout(
            client, key=f"repeat-{RUN}")
        assert resp.status_code == 201, resp.text
        order_id = resp.json()["id"]
        replay = await client.post(
            "/api/v1/checkout", json=payload,
            headers={**headers, "Idempotency-Key": f"repeat-{RUN}"})
        assert replay.status_code == 200
        assert replay.json()["id"] == order_id
    async with factory() as session:
        events = (await session.execute(
            select(m.EmailOutbox).where(
                m.EmailOutbox.event_key ==
                f"order-confirmation:{order_id}"))).scalars().all()
        assert len(events) == 1
        assert events[0].status == "sent"
        assert events[0].payload == {"order_id": order_id}
    captured = [x for x in app.state.mail_outbox
                if x["kind"] == "order_confirmation"]
    assert len(captured) == 1
    assert "demonstration order" in captured[0]["text"]


@pytest.mark.asyncio
async def test_failed_email_leaves_order_intact_and_retries(factory):
    app, client = make_client(factory)
    calls = {"n": 0}

    async def flaky(settings_, event, message):
        calls["n"] += 1
        if calls["n"] == 1:
            raise ConnectionError("provider down")
        return "provider-msg-1"

    app.state.mail_transport = flaky
    async with client:
        resp, _, _ = await guest_checkout(client, key=f"flaky-{RUN}")
        assert resp.status_code == 201, resp.text  # order intact
        order_id = resp.json()["id"]
    async with factory() as session:
        event = (await session.execute(
            select(m.EmailOutbox).where(
                m.EmailOutbox.event_key ==
                f"order-confirmation:{order_id}"))).scalar_one()
        assert event.status == "pending" and event.attempts == 1
        assert event.next_attempt_at is not None  # backoff scheduled
        assert event.last_error == "ConnectionError"
        # Simulate backoff elapsing + a worker restart (fresh app state).
        await session.execute(
            update(m.EmailOutbox).where(m.EmailOutbox.id == event.id)
            .values(next_attempt_at=auth_core.now() - timedelta(seconds=1)))
        await session.commit()
    app2, _ = make_client(factory)
    app2.state.mail_transport = flaky
    async with factory() as session:
        counts = await mailer.process_due(app2, session, settings())
        await session.commit()
        assert counts.get("sent", 0) >= 1
        event = await session.get(m.EmailOutbox, event.id)
        assert event.status == "sent"
        assert event.provider_message_id == "provider-msg-1"
        # Dedupe across restarts: dispatching again sends nothing.
        again = await mailer.dispatch_by_key(
            app2, session, settings(), f"order-confirmation:{order_id}")
        assert again == "sent" and calls["n"] == 2


@pytest.mark.asyncio
async def test_verification_capture_no_plaintext_token_in_payload(factory):
    app, client = make_client(factory)
    email = f"verify-{RUN}@example.com"
    async with client:
        resp = await client.post(
            "/api/v1/internal/auth/register", headers=svc("register"),
            json={"display_name": "Verify <b>Me</b>", "email": email,
                  "password": "VeluneTest123"})
        assert resp.status_code == 202, resp.text
    captured = [x for x in app.state.mail_outbox if x["to"] == email]
    assert len(captured) == 1
    assert "/account/verify?token=" in captured[0]["text"]
    assert "<b>Me</b>" not in captured[0]["html"]
    async with factory() as session:
        event = (await session.execute(
            select(m.EmailOutbox).where(
                m.EmailOutbox.recipient == email))).scalar_one()
        assert set(event.payload) == {"user_id"}  # identifiers only
        blob = json.dumps(event.payload)
        assert "token" not in blob


@pytest.mark.asyncio
async def test_invalid_and_expired_tokens_rejected(factory):
    app, client = make_client(factory)
    email = f"expire-{RUN}@example.com"
    async with client:
        await client.post("/api/v1/internal/auth/register",
                          headers=svc("register"),
                          json={"display_name": "Expire Me", "email": email,
                                "password": "VeluneTest123"})
        bad = await client.post("/api/v1/internal/auth/verify-email",
                                headers=svc("verify-email"),
                                json={"token": "not-a-real-token"})
        assert bad.status_code == 422
        import re
        token = re.search(r"token=([^\s]+)",
                          app.state.mail_outbox[-1]["text"]).group(1)
        async with factory() as session:
            await session.execute(
                update(m.AuthToken).values(
                    expires_at=auth_core.now() - timedelta(hours=1))
                .where(m.AuthToken.token_hash ==
                       auth_core.hash_token(token)))
            await session.commit()
        expired = await client.post("/api/v1/internal/auth/verify-email",
                                    headers=svc("verify-email"),
                                    json={"token": token})
        assert expired.status_code == 422


# --------------------------------------------------------------- 6.3 webhook
def signed_webhook(secret_b64: str, event: dict, event_id: str):
    raw = json.dumps(event).encode()
    ts = str(int(time.time()))
    sig = base64.b64encode(hmac.new(
        base64.b64decode(secret_b64),
        f"{event_id}.{ts}.".encode() + raw, hashlib.sha256).digest()
    ).decode()
    headers = {"svix-id": event_id, "svix-timestamp": ts,
               "svix-signature": f"v1,{sig}",
               "content-type": "application/json"}
    return raw, headers


@pytest.mark.asyncio
async def test_resend_webhook_verify_dedupe_ownership(factory):
    secret_b64 = base64.b64encode(b"test-webhook-secret-0123456789").decode()
    app, client = make_client(
        factory, resend_webhook_secret=f"whsec_{secret_b64}")
    # Seed a sent outbox row with a provider message id.
    async with factory() as session:
        event = await mailer.enqueue(
            session, event_key=f"webhook-seed:{RUN}",
            kind="order_confirmation", recipient="a@example.com",
            payload={"order_id": str(uuid.uuid4())})
        event.status = "sent"
        event.provider_message_id = f"msg-{RUN}"
        await session.commit()
    body = {"type": "email.delivered",
            "data": {"email_id": f"msg-{RUN}"}}
    raw, headers = signed_webhook(secret_b64, body, f"evt-{RUN}")
    async with client:
        resp = await client.post("/api/v1/webhooks/resend",
                                 content=raw, headers=headers)
        assert resp.status_code == 200 and resp.json()["status"] == "recorded"
        dup = await client.post("/api/v1/webhooks/resend",
                                content=raw, headers=headers)
        assert dup.json()["status"] == "duplicate"
        forged_raw, forged_headers = signed_webhook(
            base64.b64encode(b"wrong-secret").decode(), body, f"evt2-{RUN}")
        forged = await client.post("/api/v1/webhooks/resend",
                                   content=forged_raw, headers=forged_headers)
        assert forged.status_code == 401
        unknown_raw, unknown_headers = signed_webhook(
            secret_b64, {"type": "email.delivered",
                         "data": {"email_id": "msg-unknown"}},
            f"evt3-{RUN}")
        unknown = await client.post("/api/v1/webhooks/resend",
                                    content=unknown_raw,
                                    headers=unknown_headers)
        assert unknown.json()["status"] == "unknown_message"
    async with factory() as session:
        row = (await session.execute(
            select(m.EmailOutbox).where(
                m.EmailOutbox.event_key == f"webhook-seed:{RUN}")
        )).scalar_one()
        assert row.delivery_status == "delivered"
    # Unconfigured webhook is disabled, not open.
    _, client2 = make_client(factory)
    async with client2:
        resp = await client2.post("/api/v1/webhooks/resend",
                                  content=raw, headers=headers)
        assert resp.status_code == 503


# ----------------------------------------------------------------- 6.3 google
@pytest.mark.asyncio
async def test_google_conflict_unverified_new_and_revocation(factory):
    app, client = make_client(factory)
    existing_email = f"google-existing-{RUN}@example.com"
    async with factory() as session:
        user = m.User(email=existing_email, display_name="Existing",
                      password_hash=auth_core.hash_password("VeluneTest123"),
                      email_verified_at=auth_core.now(), status="active")
        session.add(user)
        await session.commit()
    async with client:
        # Email match never auto-links.
        conflict = await client.post(
            "/api/v1/internal/auth/google", headers=svc("google"),
            json={"subject": f"sub-{RUN}", "email": existing_email,
                  "email_verified": True, "display_name": "Existing"})
        assert conflict.status_code == 409
        assert conflict.json()["error"]["code"] == "google_link_required"
        unverified = await client.post(
            "/api/v1/internal/auth/google", headers=svc("google"),
            json={"subject": f"sub2-{RUN}",
                  "email": f"google-new-{RUN}@example.com",
                  "email_verified": False, "display_name": "New"})
        assert unverified.status_code == 403
        created = await client.post(
            "/api/v1/internal/auth/google", headers=svc("google"),
            json={"subject": f"sub3-{RUN}",
                  "email": f"google-new-{RUN}@example.com",
                  "email_verified": True, "display_name": "New Person"})
        assert created.status_code == 200, created.text
        session_id = created.json()["session_id"]
        # Same subject again -> same canonical user.
        again = await client.post(
            "/api/v1/internal/auth/google", headers=svc("google"),
            json={"subject": f"sub3-{RUN}",
                  "email": f"google-new-{RUN}@example.com",
                  "email_verified": True, "display_name": "New Person"})
        assert again.json()["user"]["id"] == created.json()["user"]["id"]
        # Sign-out revokes the server session.
        out = await client.post("/api/v1/internal/auth/logout",
                                headers=svc("logout"),
                                json={"session_id": session_id})
        assert out.status_code == 200
        check = await client.post("/api/v1/internal/auth/session",
                                  headers=svc("session"),
                                  json={"session_id": session_id})
        assert check.status_code == 401


# ------------------------------------------------------------------ 6.4 gemini
def gemini_settings(**over):
    values = {"gemini_stylist_enabled": True, "gemini_api_key": "test-key",
              "gemini_timeout_seconds": 2.0,
              "gemini_rate_limit_per_minute": 1000}
    values.update(over)
    return settings(**values)


async def run_stylist(factory, cfg, fake):
    async with factory() as session:
        return await st.stylist(
            session, cfg,
            "scarlet blazer trousers tote up to $520, "
            "email me at person@example.com, 1 Demo Street",
            gemini_client_factory=fake)


@pytest.mark.asyncio
async def test_gemini_disabled_and_payload_sanitized(factory):
    body = await run_stylist(factory, settings(), None)
    assert body["mode"] == "local" and body["outfits"]

    seen = {}

    async def fake(payload):
        seen.update(payload)
        option = payload["outfit_options"][0]
        return SimpleNamespace(text=json.dumps({
            "outfit_id": option["outfit_id"],
            "item_skus": [i["sku"] for i in option["items"]],
            "explanation": "A sharp scarlet composition."}))

    body = await run_stylist(factory, gemini_settings(), fake)
    assert body["mode"] == "gemini"
    blob = json.dumps(seen)
    for forbidden in ("person@example.com", "Demo Street", "email me",
                      "address", "chat", "order", "session", "token"):
        assert forbidden not in blob
    assert set(seen) == {"style_attributes", "outfit_options"}
    # Sanitizer drops injected keys even if a caller adds them.
    dirty = st.sanitize_gemini_payload(
        {"style_attributes": {"occasion": "evening",
                              "email": "x@example.com"},
         "chat_history": ["hello"], "outfit_options": []})
    assert dirty == {"style_attributes": {"occasion": "evening"},
                     "outfit_options": []}


@pytest.mark.asyncio
async def test_gemini_refusal_quota_malformed_fallback(factory):
    async def refusal(payload):
        return SimpleNamespace(
            text="", prompt_feedback=SimpleNamespace(
                block_reason="SAFETY"), candidates=[])

    body = await run_stylist(factory, gemini_settings(), refusal)
    assert body["mode"] == "local_fallback"
    assert body["provider"]["fallback_reason"] == "provider_refusal"
    assert body["outfits"]

    async def quota(payload):
        raise RuntimeError("429 RESOURCE_EXHAUSTED quota")

    body = await run_stylist(factory, gemini_settings(), quota)
    assert body["provider"]["fallback_reason"] == "quota_exhausted"
    assert body["outfits"]

    async def malformed(payload):
        return SimpleNamespace(text="not json at all")

    body = await run_stylist(factory, gemini_settings(), malformed)
    assert body["provider"]["fallback_reason"] == "invalid_response"
    assert body["outfits"]


@pytest.mark.asyncio
async def test_gemini_expired_price_budget_revalidation(factory):
    """Price moves past budget during the provider call -> local fallback
    with the original in-budget outfits, never stale totals."""
    async def price_moves(payload):
        option = payload["outfit_options"][0]
        async with factory() as session:
            skus = [i["sku"] for i in option["items"]]
            variants = (await session.execute(
                select(m.ProductVariant).where(
                    m.ProductVariant.sku.in_(skus)))).scalars().all()
            for v in variants:
                v.price_minor = 999_00  # way past the $520 budget
            await session.commit()
        return SimpleNamespace(text=json.dumps({
            "outfit_id": option["outfit_id"],
            "item_skus": [i["sku"] for i in option["items"]],
            "explanation": "Lovely."}))

    try:
        body = await run_stylist(factory, gemini_settings(), price_moves)
        assert body["mode"] == "local_fallback"
        assert body["outfits"]  # local result restored, no crash
    finally:
        async with factory() as session:
            await session.execute(
                update(m.ProductVariant)
                .where(m.ProductVariant.price_minor == 999_00)
                .values(price_minor=None))
            await session.commit()
    # Catalog + checkout still function with Gemini misbehaving/off.
    app, client = make_client(factory)
    async with client:
        assert (await client.get("/api/v1/products")).status_code == 200
        resp, _, _ = await guest_checkout(client, key=f"after-gemini-{RUN}")
        assert resp.status_code == 201, resp.text


# ------------------------------------------------------------------- 6.5 sentry
@pytest.mark.asyncio
async def test_sentry_disabled_and_redacted_capture():
    cfg = settings()
    assert await observability.capture_exception(
        cfg, RuntimeError("boom")) is False  # off by default

    captured = {}

    async def transport(url, headers, body):
        captured.update(url=url, headers=headers, body=body)

    cfg = settings(sentry_dsn="https://publickey@o0.ingest.sentry.io/42",
                   sentry_environment="test")
    ok = await observability.capture_exception(
        cfg,
        RuntimeError("failed for person@example.com token=supersecret123 "
                     "card 4111111111111111"),
        request_id="rid-123", method="POST",
        path="/api/v1/checkout?token=supersecret123",
        transport=transport)
    assert ok is True
    assert captured["url"].endswith("/api/42/envelope/")
    blob = captured["body"].decode()
    for forbidden in ("person@example.com", "supersecret123",
                      "4111111111111111", "token=", "cookie", "password"):
        assert forbidden not in blob
    event = json.loads(blob.splitlines()[2])
    assert event["tags"]["request_id"] == "rid-123"
    assert event["request"] == {"method": "POST",
                                "url": "/api/v1/checkout"}
    assert "breadcrumbs" not in event and "user" not in event


def test_json_log_formatter_redacts():
    formatter = observability.JsonLogFormatter()
    record = logging.LogRecord(
        "velune.api", logging.INFO, __file__, 1,
        "POST /x?token=supersecret123 for person@example.com", (),
        None)
    record.request_id = "rid-9"
    record.method = "POST"
    record.path = "/api/v1/checkout"
    record.status = 201
    record.duration_ms = 12
    payload = json.loads(formatter.format(record))
    assert payload["request_id"] == "rid-9"
    assert payload["status"] == 201
    assert "supersecret123" not in payload["msg"]
    assert "person@example.com" not in payload["msg"]


# ---------------------------------------------------------- 6.5 payment boundary
@pytest.mark.asyncio
async def test_demo_payment_boundary_and_analytics(factory):
    app, client = make_client(factory)
    async with client:
        # Card/wallet credential fields are rejected outright.
        cart = (await client.post("/api/v1/carts")).json()
        headers = {"X-Guest-Cart-Token": cart["guest_token"]}
        bad = await client.post(
            "/api/v1/checkout",
            json={"cart_id": cart["id"], "email": "a@example.com",
                  "address": ADDRESS, "payment_method": "card-demo",
                  "card_number": "4111111111111111", "cvv": "123"},
            headers={**headers, "Idempotency-Key": f"bad-{RUN}"})
        assert bad.status_code == 422
        # COD confirms the demo order but stays unpaid.
        resp, _, headers = await guest_checkout(
            client, key=f"cod-{RUN}", payment="cod")
        assert resp.status_code == 201, resp.text
        order = resp.json()
        assert order["payment"]["is_simulated"] is True
        sim = await client.post(
            f"/api/v1/orders/{order['id']}/payments/simulate",
            json={"outcome": "cod"}, headers=headers)
        assert sim.status_code == 200, sim.text
        assert sim.json()["status"] == "confirmed"
        assert sim.json()["payment"]["status"] == "pending"  # unpaid
    # Analytics: simulated figures separate, real revenue zero.
    async with factory() as session:
        admin_user = m.User(email=f"admin65-{RUN}@example.com",
                            display_name="Admin", status="active",
                            email_verified_at=auth_core.now())
        session.add(admin_user)
        await session.commit()
        admin_id = admin_user.id
    _, admin_client = make_client(
        factory, Principal(user_id=admin_id, roles=frozenset({"admin"})))
    async with admin_client:
        resp = await admin_client.get("/api/v1/admin/analytics/summary")
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["real_revenue_minor"] == 0
        assert body["payments_simulated"] is True
        assert body["simulated_revenue_minor"] == body["revenue_minor"] > 0


@pytest.mark.asyncio
async def test_shipping_status_email_on_transition(factory):
    app, client = make_client(factory)
    async with client:
        resp, _, headers = await guest_checkout(
            client, key=f"ship-{RUN}", payment="cod")
        order_id = resp.json()["id"]
        await client.post(f"/api/v1/orders/{order_id}/payments/simulate",
                          json={"outcome": "cod"}, headers=headers)
    async with factory() as session:
        admin_user = m.User(email=f"adminship-{RUN}@example.com",
                            display_name="Admin", status="active",
                            email_verified_at=auth_core.now())
        session.add(admin_user)
        await session.commit()
        admin_id = admin_user.id
    app2, admin_client = make_client(
        factory, Principal(user_id=admin_id, roles=frozenset({"admin"})))
    async with admin_client:
        for status in ("processing", "shipped"):
            resp = await admin_client.post(
                f"/api/v1/admin/orders/{order_id}/transition",
                json={"status": status})
            assert resp.status_code == 200, resp.text
    captured = [x for x in app2.state.mail_outbox
                if x["kind"] == "shipping_status"]
    assert len(captured) == 1
    assert "simulated status change" in captured[0]["text"]
    async with factory() as session:
        count = (await session.execute(
            select(func.count()).select_from(m.EmailOutbox).where(
                m.EmailOutbox.event_key ==
                f"order-shipping:{order_id}:shipped"))).scalar_one()
        assert count == 1
