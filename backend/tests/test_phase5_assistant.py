"""Phase 5.6 admin product assistant tests.

Disposable PG+pgvector. Deterministic rules/catalog suggestions are real;
Gemini is mocked (default off, no external call). Covers customer
denial, valid draft + sources, duplicate requests, rejection leaving
the catalog untouched, manual correction preserved across retry,
approval committing only approved fields with audit + embeddings
pending + reindex, stale-draft blocking, failed image processing, and
approved changes appearing in storefront search.
"""
import asyncio
import json
import uuid
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import delete, select

from app import models as m
from app.ai import assistant as ast
from app.config import Settings
from app.db import make_session_factory
from app.deps import Principal, get_current_principal
from app.main import create_app
from app.seed import seed_catalog
from tests.conftest import get_test_url

RUN = uuid.uuid4().hex[:8]
IDS = {}


@pytest.fixture(scope="module")
def factory():
    from sqlalchemy.ext.asyncio import create_async_engine
    from sqlalchemy.pool import NullPool

    engine = create_async_engine(get_test_url(), poolclass=NullPool,
                                 connect_args={"statement_cache_size": 0})
    yield make_session_factory(engine)


async def _product(session, slug, *, image_src=None, name=None,
                   description="A tailored evening blazer."):
    cat = (await session.execute(select(m.Category).where(
        m.Category.slug == "tailoring"))).scalar_one_or_none()
    if cat is None:
        cat = m.Category(slug="tailoring", name="Tailoring")
        session.add(cat)
        await session.flush()
    p = m.Product(slug=f"{slug}-{RUN}", name=name or slug.title(),
                  description=description, gender="women",
                  category_id=cat.id, fabric=None, price_minor=24000,
                  currency="USD", status="published", rating_avg=4.5,
                  review_count=10)
    session.add(p)
    await session.flush()
    if image_src:
        session.add(m.ProductImage(product_id=p.id, src=image_src,
                                   alt=slug, position=0))
    v = m.ProductVariant(product_id=p.id, sku=f"{slug}-{RUN}".upper(),
                         size="M", color="Scarlet", color_hex="#ac1024",
                         is_active=True)
    session.add(v)
    await session.flush()
    session.add(m.Inventory(variant_id=v.id, stock_on_hand=5,
                            stock_reserved=0))
    await session.flush()
    IDS[slug] = (p.id, p.slug)
    return p


@pytest.fixture(scope="module", autouse=True)
async def fixtures(factory):
    async with factory() as session:
        await seed_catalog(session)
        await session.commit()
        await _product(session, "assist-blazer", name="Evening Blazer")
        await _product(session, "assist-reject", name="Reject Blazer")
        await _product(session, "assist-stale", name="Stale Blazer")
        await _product(session, "assist-image", name="Image Blazer",
                       image_src="https://untrusted.example/blazer.jpg")
        for name in ("admin56", "customer56"):
            user = m.User(email=f"{name}-{RUN}@example.com",
                          display_name=name, status="active")
            session.add(user)
            await session.flush()
            IDS[name] = user.id
        await session.commit()
    yield
    # Clean up fixtures so shared-catalog regression counts stay exact.
    async with factory() as session:
        for key in ("assist-blazer", "assist-reject", "assist-stale",
                    "assist-image"):
            product = await session.get(m.Product, IDS[key][0])
            if product is not None:
                await session.delete(product)
        await session.execute(delete(m.Tag).where(
            m.Tag.kind == "style",
            m.Tag.slug.in_(("evening", "tailored"))))
        await session.execute(delete(m.AdminAuditEvent).where(
            m.AdminAuditEvent.action.like("product.assistant.%")))
        await session.commit()


def client_as(factory, user_id=None, role="customer", settings=None):
    app = create_app(session_factory=factory, settings=settings)
    if user_id is not None:
        app.dependency_overrides[get_current_principal] = lambda: Principal(
            user_id=user_id, roles=frozenset({role}))
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                             base_url="http://test")


def admin(factory, settings=None):
    return client_as(factory, IDS["admin56"], role="admin",
                     settings=settings)


async def make_draft(factory, slug_key="assist-blazer", settings=None):
    slug = IDS[slug_key][1]
    async with admin(factory, settings) as c:
        resp = await c.post(
            f"/api/v1/ai/admin/products/{slug}/assistant/drafts", json={})
    assert resp.status_code == 200, resp.text
    return resp.json()


# ------------------------------------------------------------------- tests
@pytest.mark.asyncio
async def test_customer_and_anonymous_denied(factory):
    slug = IDS["assist-blazer"][1]
    async with client_as(factory, IDS["customer56"]) as c:
        resp = await c.post(
            f"/api/v1/ai/admin/products/{slug}/assistant/drafts", json={})
        assert resp.status_code == 403
        resp = await c.get(
            f"/api/v1/ai/admin/products/{slug}/assistant/drafts")
        assert resp.status_code == 403
    async with client_as(factory) as c:
        resp = await c.post(
            f"/api/v1/ai/admin/products/{slug}/assistant/drafts", json={})
        assert resp.status_code == 401


@pytest.mark.asyncio
async def test_valid_draft_sources_and_duplicate(factory):
    draft = await make_draft(factory)
    assert draft["status"] == "ready"
    by_key = {s["key"]: s for s in draft["suggestions"]}
    assert set(by_key) == {"title", "description", "tags", "colors",
                           "category"}
    assert by_key["title"]["source"] == "rules"  # Gemini default off
    assert by_key["colors"]["source"] == "catalog"  # approved swatches
    assert by_key["colors"]["value"][0]["hex"] == "#ac1024"
    assert "evening" in by_key["tags"]["value"]
    assert "tailored" in by_key["tags"]["value"]
    assert by_key["category"]["value"]["slug"] == "tailoring"
    assert draft["progress"]["provider"]["zero_shot_labels"] == \
        "manual_curated"
    # No invented fabric/price/stock/size claims anywhere.
    blob = json.dumps(draft["suggestions"]).lower()
    for banned in ("$", "in stock", "100%", "authentic"):
        assert banned not in blob
    # Duplicate request returns the same open draft.
    again = await make_draft(factory)
    assert again["id"] == draft["id"] and again["duplicate"] is True
    # Resumable: listed after the fact.
    slug = IDS["assist-blazer"][1]
    async with admin(factory) as c:
        listed = await c.get(
            f"/api/v1/ai/admin/products/{slug}/assistant/drafts")
    assert listed.status_code == 200
    assert draft["id"] in {d["id"] for d in listed.json()}


@pytest.mark.asyncio
async def test_rejection_untouched_and_manual_correction_preserved(factory):
    draft = await make_draft(factory, "assist-reject")
    slug = IDS["assist-reject"][1]
    async with admin(factory) as c:
        # Manual correction, then retry: edit must survive regeneration.
        resp = await c.patch(
            f"/api/v1/ai/admin/assistant/drafts/{draft['id']}"
            "/suggestions/title",
            json={"action": "edit", "value": "Hand Corrected Blazer"})
        assert resp.status_code == 200, resp.text
        title = {s["key"]: s for s in resp.json()["suggestions"]}["title"]
        assert title["status"] == "edited" and title["source"] == "manual"
        resp = await c.post(
            f"/api/v1/ai/admin/assistant/drafts/{draft['id']}/retry")
        assert resp.status_code == 200, resp.text
        title = {s["key"]: s for s in resp.json()["suggestions"]}["title"]
        assert title["edited_value"] == "Hand Corrected Blazer"
        # Invented-claim edit and non-curated tag are rejected.
        resp = await c.patch(
            f"/api/v1/ai/admin/assistant/drafts/{draft['id']}"
            "/suggestions/description",
            json={"action": "edit", "value": "Only $99, in stock now"})
        assert resp.status_code == 422
        resp = await c.patch(
            f"/api/v1/ai/admin/assistant/drafts/{draft['id']}"
            "/suggestions/tags",
            json={"action": "edit", "value": ["not-curated"]})
        assert resp.status_code == 422
        # Reject whole draft: catalog untouched.
        resp = await c.post(
            f"/api/v1/ai/admin/assistant/drafts/{draft['id']}/reject")
        assert resp.status_code == 200
        assert resp.json()["status"] == "rejected"
        product = await c.get(f"/api/v1/products/{slug}")
    assert product.json()["name"] == "Reject Blazer"


@pytest.mark.asyncio
async def test_approval_commits_approved_only_audit_reindex_search(factory):
    draft = await make_draft(factory)  # duplicate-safe open draft
    slug = IDS["assist-blazer"][1]
    unique = f"Zorblax{RUN}"
    async with factory() as session:  # pre-existing ready text embedding
        session.add(m.ProductEmbedding(
            product_id=IDS["assist-blazer"][0], kind="text",
            model_id="sentence-transformers/all-MiniLM-L6-v2",
            model_version="test", source_fingerprint="old",
            dimension=384, text_embedding=[0.01] * 384,
            status="ready", is_active=True))
        await session.commit()
    async with admin(factory) as c:
        resp = await c.patch(
            f"/api/v1/ai/admin/assistant/drafts/{draft['id']}"
            "/suggestions/title",
            json={"action": "edit", "value": f"{unique} Evening Blazer"})
        assert resp.status_code == 200, resp.text
        resp = await c.patch(
            f"/api/v1/ai/admin/assistant/drafts/{draft['id']}"
            "/suggestions/tags", json={"action": "approve"})
        assert resp.status_code == 200
        resp = await c.patch(
            f"/api/v1/ai/admin/assistant/drafts/{draft['id']}"
            "/suggestions/description", json={"action": "reject"})
        assert resp.status_code == 200
        resp = await c.post(
            f"/api/v1/ai/admin/assistant/drafts/{draft['id']}/approve")
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["status"] == "approved"
        assert set(body["applied"]) == {"title", "tags"}  # rejected excluded
        assert body["reindex_status"] in ("pending", "running", "ready",
                                          "failed")
        # Duplicate approval is idempotent (no double commit).
        again = await c.post(
            f"/api/v1/ai/admin/assistant/drafts/{draft['id']}/approve")
        assert again.status_code == 200
        assert again.json()["applied"] == body["applied"]
        # Approved change appears in storefront search.
        found = await c.get("/api/v1/search", params={"q": unique})
        assert slug in {i["slug"] for i in found.json()["items"]}
        product = await c.get(f"/api/v1/products/{slug}")
        assert product.json()["name"] == f"{unique} Evening Blazer"
        assert product.json()["description"] == \
            "A tailored evening blazer."  # rejected suggestion not applied
    async with factory() as session:
        audit = (await session.execute(select(m.AdminAuditEvent).where(
            m.AdminAuditEvent.action == "product.assistant.approve",
            m.AdminAuditEvent.entity_id == slug))).scalars().all()
        assert len(audit) == 1  # duplicate approval wrote no second event
        assert audit[0].actor_user_id == IDS["admin56"]
        tags = (await session.execute(
            select(m.Tag.slug).join(m.ProductTag)
            .where(m.ProductTag.product_id == IDS["assist-blazer"][0])
        )).scalars().all()
        assert "evening" in tags
    # Reindex trigger: poll until terminal; embeddings must not stay
    # ready-with-old-fingerprint.
    for _ in range(30):
        async with admin(factory) as c:
            resp = await c.get(f"/api/v1/ai/admin/assistant/drafts/{draft['id']}")
        if resp.json()["reindex_status"] in ("ready", "failed"):
            break
        await asyncio.sleep(0.5)
    assert resp.json()["reindex_status"] in ("ready", "failed")
    async with factory() as session:
        rows = (await session.execute(select(m.ProductEmbedding).where(
            m.ProductEmbedding.product_id == IDS["assist-blazer"][0],
            m.ProductEmbedding.kind == "text"))).scalars().all()
        # Old vector is never searchable again (pending, then staled by
        # the reindexer's single-active-revision rule).
        assert rows and all(not (r.source_fingerprint == "old" and
                                 r.status == "ready" and r.is_active)
                            for r in rows)


@pytest.mark.asyncio
async def test_stale_draft_approval_blocked(factory):
    draft = await make_draft(factory, "assist-stale")
    slug = IDS["assist-stale"][1]
    async with admin(factory) as c:
        resp = await c.patch(
            f"/api/v1/ai/admin/assistant/drafts/{draft['id']}"
            "/suggestions/title", json={"action": "approve"})
        assert resp.status_code == 200
        # Source product changes after draft generation.
        resp = await c.patch(f"/api/v1/admin/products/{slug}",
                             json={"name": "Changed Elsewhere Blazer"})
        assert resp.status_code == 200, resp.text
        resp = await c.post(
            f"/api/v1/ai/admin/assistant/drafts/{draft['id']}/approve")
        assert resp.status_code == 409
        assert resp.json()["error"]["code"] == "stale_draft"
        product = await c.get(f"/api/v1/products/{slug}")
        assert product.json()["name"] == "Changed Elsewhere Blazer"
        # Retry regenerates against the new source and unblocks review.
        resp = await c.post(
            f"/api/v1/ai/admin/assistant/drafts/{draft['id']}/retry")
        assert resp.status_code == 200
        assert resp.json()["status"] == "ready"


@pytest.mark.asyncio
async def test_failed_image_partial_then_retry(factory):
    draft = await make_draft(factory, "assist-image")
    assert draft["status"] == "partial_failed"
    assert draft["progress"]["retryable"] is True
    assert draft["progress"]["image_error"]
    colors = {s["key"]: s for s in draft["suggestions"]}["colors"]
    assert colors["source"] == "catalog"  # swatch fallback, no fabrication
    # Fix the source (remove broken image), retry succeeds.
    async with factory() as session:
        images = (await session.execute(select(m.ProductImage).where(
            m.ProductImage.product_id == IDS["assist-image"][0])
        )).scalars().all()
        for img in images:
            await session.delete(img)
        await session.commit()
    async with admin(factory) as c:
        resp = await c.post(
            f"/api/v1/ai/admin/assistant/drafts/{draft['id']}/retry")
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "ready"
    assert resp.json()["progress"]["image_error"] is None


def _fake_gemini(text):
    def factory(settings):
        client = SimpleNamespace(models=SimpleNamespace(
            generate_content=lambda **kw: SimpleNamespace(text=text)))
        return client, None
    return factory


@pytest.mark.asyncio
async def test_gemini_wording_mocked_and_invented_discarded(factory):
    settings = Settings(GEMINI_ADMIN_ENABLED=True, GEMINI_API_KEY="test-key")
    async with factory() as session:
        product = await ast.get_product(session, IDS["assist-reject"][1])
        good = json.dumps({"title": "Scarlet Evening Blazer",
                           "description": "A tailored evening blazer in "
                                          "Scarlet."})
        suggestions, progress = await ast.generate_suggestions(
            session, product, settings,
            gemini_client_factory=_fake_gemini(good))
        title = {s["key"]: s for s in suggestions}["title"]
        assert title["source"] == "model"
        assert progress["provider"]["gemini_used"] is True
        invented = json.dumps({"title": "Blazer $99",
                               "description": "100% silk, in stock."})
        suggestions, progress = await ast.generate_suggestions(
            session, product, settings,
            gemini_client_factory=_fake_gemini(invented))
        title = {s["key"]: s for s in suggestions}["title"]
        assert title["source"] == "rules"  # invented claims discarded
        assert progress["provider"]["gemini_used"] is False
    # Payload privacy: no price/stock/size/customer fields are sent.
    payload = ast.gemini_payload(product, {"category": None, "tags": [],
                                           "variant_colors": ["Scarlet"]})
    assert not ({"price_minor", "stock", "sizes", "email"} & set(payload))


def test_validate_wording_rules():
    assert ast.validate_wording("Scarlet tailored blazer", "")
    assert not ast.validate_wording("Now $240", "")
    assert ast.validate_wording("Now $240", "approved $240")
    assert not ast.validate_wording("100% wool", "wool")
