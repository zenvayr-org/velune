"""Phase 6.1 provider config + 6.2 product-media tests.

Local adapter only — no live Cloudinary upload is performed (credentials
alone never authorize one). Cloudinary signing is verified offline with
fixture settings; the secret must never appear in signed fields or
health output.
"""
import io
import uuid
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from PIL import Image
from sqlalchemy import delete, select

from app import media as media_core
from app import models as m
from app.config import Settings
from app.db import make_session_factory
from app.deps import Principal, get_current_principal
from app.main import create_app
from app.providers import (ProviderState, StartupConfigError, provider_status,
                           validate_startup)
from app.seed import seed_catalog
from tests.conftest import get_test_url

RUN = uuid.uuid4().hex[:8]
IDS = {}


def settings(tmp_path, **over):
    # Settings fields carry env aliases; pass alias names so test values
    # win over backend/.env.
    base = dict(DATABASE_URL=get_test_url(), MEDIA_BACKEND="local",
                MEDIA_LOCAL_DIR=str(tmp_path),
                SERVICE_AUTH_SECRET="test-secret", MEDIA_MAX_BYTES=200_000)
    for key, value in over.items():
        base[key.upper()] = value
    return Settings(**base)


@pytest.fixture(scope="module")
def factory():
    from sqlalchemy.ext.asyncio import create_async_engine
    from sqlalchemy.pool import NullPool

    engine = create_async_engine(get_test_url(), poolclass=NullPool,
                                 connect_args={"statement_cache_size": 0})
    yield make_session_factory(engine)


@pytest.fixture(scope="module", autouse=True)
async def fixtures(factory):
    async with factory() as session:
        await seed_catalog(session)
        await session.commit()
        cat = (await session.execute(select(m.Category).where(
            m.Category.slug == "tailoring"))).scalar_one()
        p = m.Product(slug=f"media-blazer-{RUN}", name="Media Blazer",
                      description="Tailored.", gender="women",
                      category_id=cat.id, price_minor=24000, currency="USD",
                      status="published", rating_avg=4.5, review_count=3)
        session.add(p)
        await session.flush()
        img = m.ProductImage(product_id=p.id, src="https://example.test/old.jpg",
                             alt="old", position=0)
        session.add(img)
        for name in ("admin6", "customer6", "admin6b"):
            user = m.User(email=f"{name}-{RUN}@example.com",
                          display_name=name, status="active")
            session.add(user)
            await session.flush()
            IDS[name] = user.id
        IDS["product"] = (p.id, p.slug)
        await session.flush()
        IDS["old_image"] = img.id
        await session.commit()
    yield
    async with factory() as session:
        await session.execute(delete(m.ProductEmbedding).where(
            m.ProductEmbedding.product_id == IDS["product"][0]))
        await session.execute(delete(m.MediaUploadIntent).where(
            m.MediaUploadIntent.product_id == IDS["product"][0]))
        await session.commit()
        product = await session.get(m.Product, IDS["product"][0])
        if product is not None:
            await session.delete(product)
        await session.execute(delete(m.AdminAuditEvent).where(
            m.AdminAuditEvent.action.like("media.%")))
        await session.commit()


def client_as(factory, tmp_path, user_id=None, role="customer", **over):
    app = create_app(session_factory=factory, settings=settings(tmp_path, **over))
    if user_id is not None:
        app.dependency_overrides[get_current_principal] = lambda: Principal(
            user_id=user_id, roles=frozenset({role}))
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                             base_url="http://test")


def admin(factory, tmp_path, **over):
    return client_as(factory, tmp_path, IDS["admin6"], role="admin", **over)


def jpeg_bytes(w=64, h=80, color=(172, 16, 36)):
    buf = io.BytesIO()
    Image.new("RGB", (w, h), color).save(buf, "JPEG")
    return buf.getvalue()


async def intent_and_upload(factory, tmp_path, *, body=None, **intent_kw):
    slug = IDS["product"][1]
    async with admin(factory, tmp_path) as c:
        resp = await c.post(f"/api/v1/admin/products/{slug}/media/intents",
                            json=intent_kw)
        assert resp.status_code == 201, resp.text
        intent = resp.json()
        up = await c.post(intent["upload"]["upload_url"].replace(
            "/api/store/", "/api/v1/"),
            files={"file": ("photo.jpg", body or jpeg_bytes(), "image/jpeg")})
    return intent, up


# --------------------------------------------------------------- 6.1 tests

def test_provider_states_disabled_incomplete_ready(tmp_path):
    s = settings(tmp_path)
    states = provider_status(s)
    assert states["media"].state is ProviderState.DISABLED  # local adapter
    assert states["mail"].state is ProviderState.DISABLED  # capture
    assert states["gemini"].state is ProviderState.DISABLED
    assert states["payments"].state is ProviderState.DISABLED

    partial = settings(tmp_path, media_backend="cloudinary",
                       cloudinary_cloud_name="demo")
    media = provider_status(partial)["media"]
    assert media.state is ProviderState.INCOMPLETE
    assert set(media.missing) == {"CLOUDINARY_API_KEY",
                                  "CLOUDINARY_API_SECRET"}

    ready = settings(tmp_path, media_backend="cloudinary",
                     cloudinary_cloud_name="demo", cloudinary_api_key="k",
                     cloudinary_api_secret="s")
    assert provider_status(ready)["media"].state is ProviderState.READY

    gemini = settings(tmp_path, gemini_stylist_enabled=True)
    assert provider_status(gemini)["gemini"].state is ProviderState.INCOMPLETE


def test_startup_validation_security_critical_only(tmp_path):
    # Missing optional keys must not stop shopping.
    validate_startup(settings(tmp_path))
    with pytest.raises(StartupConfigError):
        validate_startup(settings(tmp_path, payment_mode="live"))
    with pytest.raises(StartupConfigError):
        validate_startup(settings(tmp_path, media_backend="s3"))
    with pytest.raises(StartupConfigError):
        validate_startup(settings(tmp_path, app_env="production",
                                  database_url="",
                                  assertion_public_key="",
                                  service_auth_secret=""))
    with pytest.raises(StartupConfigError):
        validate_startup(settings(tmp_path, assertion_public_key="not-a-pem"))


@pytest.mark.asyncio
async def test_health_exposes_states_not_secrets(factory, tmp_path):
    async with admin(factory, tmp_path, media_backend="cloudinary",
                     cloudinary_cloud_name="demo", cloudinary_api_key="KEY123",
                     cloudinary_api_secret="SECRET123") as c:
        resp = await c.get("/health")
    assert resp.status_code == 200
    assert resp.json()["providers"]["media"]["state"] == "ready"
    assert "SECRET123" not in resp.text and "KEY123" not in resp.text


def test_cloudinary_signing_scoped_no_secret(tmp_path):
    s = settings(tmp_path, media_backend="cloudinary",
                 cloudinary_cloud_name="demo", cloudinary_api_key="KEY123",
                 cloudinary_api_secret="SECRET123")
    signed = media_core.sign_upload_params(s, "velune/products/x/abc",
                                           timestamp=1700000000)
    fields = signed["fields"]
    assert fields["public_id"] == "velune/products/x/abc"
    assert fields["overwrite"] == "false"
    assert "SECRET123" not in str(signed)
    assert signed["upload_url"].endswith("/demo/image/upload")
    # Response signature verification round-trip + forgery rejection.
    import hashlib
    good = hashlib.sha1(
        f"public_id=velune/products/x/abc&version=42SECRET123".encode()
    ).hexdigest()
    assert media_core.verify_response_signature(
        s, public_id="velune/products/x/abc", version=42, signature=good)
    assert not media_core.verify_response_signature(
        s, public_id="velune/products/x/abc", version=43, signature=good)


# --------------------------------------------------------------- 6.2 tests

@pytest.mark.asyncio
async def test_unauthorized_upload_denied(factory, tmp_path):
    slug = IDS["product"][1]
    async with client_as(factory, tmp_path, IDS["customer6"]) as c:
        resp = await c.post(f"/api/v1/admin/products/{slug}/media/intents",
                            json={})
        assert resp.status_code == 403
    async with client_as(factory, tmp_path) as c:
        resp = await c.post(f"/api/v1/admin/products/{slug}/media/intents",
                            json={})
        assert resp.status_code == 401


@pytest.mark.asyncio
async def test_valid_upload_finalize_and_duplicate(factory, tmp_path):
    slug = IDS["product"][1]
    intent, up = await intent_and_upload(factory, tmp_path, alt="New blazer")
    assert up.status_code == 200, up.text
    payload = {k: up.json()[k] for k in
               ("public_id", "version", "signature", "format", "bytes",
                "width", "height")}
    async with admin(factory, tmp_path) as c:
        fin = await c.post(
            f"/api/v1/admin/products/{slug}/media/intents/"
            f"{intent['intent_id']}/finalize", json=payload)
        assert fin.status_code == 200, fin.text
        image = fin.json()["image"]
        assert image["provider"] == "local"
        assert image["public_id"] == intent["public_id"]
        assert image["width"] == 64 and image["format"] == "jpg"
        assert image["position"] == 1  # appended after existing primary
        # Duplicate finalize returns the existing record.
        again = await c.post(
            f"/api/v1/admin/products/{slug}/media/intents/"
            f"{intent['intent_id']}/finalize", json=payload)
        assert again.status_code == 200
        assert again.json()["duplicate"] is True
        assert again.json()["image"]["id"] == image["id"]
        listing = await c.get(f"/api/v1/admin/products/{slug}/media")
        assert len(listing.json()["images"]) == 2
    IDS["new_image"] = uuid.UUID(image["id"])


@pytest.mark.asyncio
async def test_invalid_and_oversize_rejected_intent_retryable(factory, tmp_path):
    slug = IDS["product"][1]
    intent, up = await intent_and_upload(factory, tmp_path,
                                         body=b"not an image at all")
    assert up.status_code == 422
    # Intent stays pending: a valid retry on the same intent succeeds.
    async with admin(factory, tmp_path) as c:
        retry = await c.post(
            intent["upload"]["upload_url"].replace("/api/store/", "/api/v1/"),
            files={"file": ("photo.jpg", jpeg_bytes(), "image/jpeg")})
        assert retry.status_code == 200, retry.text
    # Oversize (> MEDIA_MAX_BYTES=200_000 in test settings).
    big = jpeg_bytes(2000, 2000)
    if len(big) <= 200_000:  # pad with noise-like trailing bytes is invalid;
        big = big + b"\x00" * (200_001 - len(big))  # size gate fires first
    _, up2 = await intent_and_upload(factory, tmp_path, body=big)
    assert up2.status_code == 413


@pytest.mark.asyncio
async def test_forged_expired_and_other_admin_finalize_rejected(factory, tmp_path):
    slug = IDS["product"][1]
    intent, up = await intent_and_upload(factory, tmp_path)
    assert up.status_code == 200
    payload = {k: up.json()[k] for k in
               ("public_id", "version", "signature", "format", "bytes",
                "width", "height")}
    async with admin(factory, tmp_path) as c:
        forged = await c.post(
            f"/api/v1/admin/products/{slug}/media/intents/"
            f"{intent['intent_id']}/finalize",
            json={**payload, "signature": "0" * 64})
        assert forged.status_code == 422
        mismatch = await c.post(
            f"/api/v1/admin/products/{slug}/media/intents/"
            f"{intent['intent_id']}/finalize",
            json={**payload, "width": 9999})
        assert mismatch.status_code == 422
    # Another admin cannot finalize someone else's intent.
    async with client_as(factory, tmp_path, IDS["admin6b"], role="admin") as c:
        other = await c.post(
            f"/api/v1/admin/products/{slug}/media/intents/"
            f"{intent['intent_id']}/finalize", json=payload)
        assert other.status_code == 403
    # Expire it: finalize must refuse and keep existing images.
    async with factory() as session:
        row = await session.get(m.MediaUploadIntent,
                                uuid.UUID(intent["intent_id"]))
        row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        await session.commit()
    async with admin(factory, tmp_path) as c:
        expired = await c.post(
            f"/api/v1/admin/products/{slug}/media/intents/"
            f"{intent['intent_id']}/finalize", json=payload)
        assert expired.status_code == 410


@pytest.mark.asyncio
async def test_replacement_failure_keeps_original_then_succeeds(factory, tmp_path):
    slug = IDS["product"][1]
    # Failed replacement upload: original stays.
    intent, up = await intent_and_upload(
        factory, tmp_path, body=b"broken",
        replace_image_id=str(IDS["old_image"]))
    assert up.status_code == 422
    async with admin(factory, tmp_path) as c:
        listing = await c.get(f"/api/v1/admin/products/{slug}/media")
        srcs = [i["src"] for i in listing.json()["images"]]
        assert "https://example.test/old.jpg" in srcs
    # Successful replacement swaps in place (same position/id).
    intent2, up2 = await intent_and_upload(
        factory, tmp_path, replace_image_id=str(IDS["old_image"]),
        alt="Replaced")
    assert up2.status_code == 200
    payload = {k: up2.json()[k] for k in
               ("public_id", "version", "signature", "format", "bytes",
                "width", "height")}
    async with admin(factory, tmp_path) as c:
        fin = await c.post(
            f"/api/v1/admin/products/{slug}/media/intents/"
            f"{intent2['intent_id']}/finalize", json=payload)
        assert fin.status_code == 200, fin.text
        assert fin.json()["image"]["id"] == str(IDS["old_image"])
        assert fin.json()["image"]["position"] == 0
        assert fin.json()["image"]["alt"] == "Replaced"


@pytest.mark.asyncio
async def test_order_primary_and_storefront_visibility(factory, tmp_path):
    slug = IDS["product"][1]
    async with admin(factory, tmp_path) as c:
        listing = (await c.get(f"/api/v1/admin/products/{slug}/media")).json()
        ids = [i["id"] for i in listing["images"]]
        assert len(ids) == 2
        reordered = await c.put(f"/api/v1/admin/products/{slug}/media/order",
                                json={"image_ids": list(reversed(ids))})
        assert reordered.status_code == 200, reordered.text
        assert reordered.json()["images"][0]["id"] == ids[1]
        assert reordered.json()["images"][0]["is_primary"] is True
        bad = await c.put(f"/api/v1/admin/products/{slug}/media/order",
                          json={"image_ids": ids[:1]})
        assert bad.status_code == 422
    # Storefront catalog sees the same images after refresh.
    async with client_as(factory, tmp_path) as c:
        resp = await c.get(f"/api/v1/products/{slug}")
        assert resp.status_code == 200
        assert len(resp.json()["images"]) == 2
        assert resp.json()["images"][0]["public_id"] is not None
