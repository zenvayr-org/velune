"""Phase 5.4 colours / outfits / personalized ranking tests.

Disposable PG+pgvector, crafted catalog fixtures. Covers cold-start,
separate-account isolation, no-history, hidden items, stale stock,
duplicate events, tracking preference and colour overrides.
"""
import io
import uuid

import httpx
import pytest
from PIL import Image
from sqlalchemy import func, select

from app import models as m
from app.ai.colors import extract_colors, harmony_score
from app.ai.recommend import hybrid_rank
from app.config import get_settings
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


async def _category(session, slug):
    cat = (await session.execute(select(m.Category).where(
        m.Category.slug == slug))).scalar_one_or_none()
    if cat is None:
        cat = m.Category(slug=slug, name=slug.title())
        session.add(cat)
        await session.flush()
    return cat


async def _product(session, cat_slug, slug, color="Scarlet", hex_="#ac1024",
                   stock=5, status="published", trending=False, gender="women"):
    cat = await _category(session, cat_slug)
    p = m.Product(slug=f"{slug}-{RUN}", name=slug.title(), description=slug,
                  gender=gender, category_id=cat.id, price_minor=20000,
                  currency="USD", status=status, is_trending=trending,
                  rating_avg=4.5, review_count=50)
    session.add(p)
    await session.flush()
    session.add(m.ProductImage(
        product_id=p.id, src=f"https://img.example/{slug}.jpg",
        alt=slug, position=0))
    v = m.ProductVariant(product_id=p.id, sku=f"{slug}-{RUN}".upper(),
                         size="M", color=color, color_hex=hex_, is_active=True)
    session.add(v)
    await session.flush()
    session.add(m.Inventory(variant_id=v.id, stock_on_hand=stock,
                            stock_reserved=0))
    await session.flush()
    IDS[slug] = (p.id, v.id, p.slug)
    return p


async def _user(session, name, tracking=True):
    user = m.User(email=f"{name}-{RUN}@example.com", display_name=name,
                  status="active")
    session.add(user)
    await session.flush()
    session.add(m.UserPreference(
        user_id=user.id, personalization_enabled=tracking))
    await session.flush()
    return user


@pytest.fixture(scope="module", autouse=True)
async def fixtures(factory):
    async with factory() as session:
        await seed_catalog(session)
        await session.commit()
        await _product(session, "tailoring", "rec-blazer")
        await _product(session, "tailoring", "rec-blazer-two", color="Plum",
                       hex_="#74204c")
        await _product(session, "trousers", "rec-trousers", color="Black",
                       hex_="#111111")
        await _product(session, "footwear", "rec-heels", color="Black",
                       hex_="#111111")
        await _product(session, "accessories", "rec-tote", color="Ivory",
                       hex_="#f2ead9")
        await _product(session, "trousers", "rec-hidden-trousers",
                       status="archived")
        await _product(session, "footwear", "rec-soldout-heels", stock=0)
        await _product(session, "knitwear", "rec-knit", color="Camel",
                       hex_="#c19a6b", trending=True)
        IDS["user_a"] = (await _user(session, "alice")).id
        IDS["user_b"] = (await _user(session, "bob")).id
        IDS["user_off"] = (await _user(session, "olga", tracking=False)).id
        IDS["admin"] = (await _user(session, "admin")).id
        # Alice loves the scarlet blazer; Bob has no history at all.
        session.add(m.WishlistItem(user_id=IDS["user_a"],
                                   product_id=IDS["rec-blazer"][0]))
        session.add(m.WishlistItem(user_id=IDS["user_off"],
                                   product_id=IDS["rec-blazer"][0]))
        await session.commit()


def client_as(factory, user_id=None, role="customer"):
    app = create_app(session_factory=factory)
    if user_id is not None:
        app.dependency_overrides[get_current_principal] = lambda: Principal(
            user_id=user_id, roles=frozenset({role}))
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test")


def slugs(resp):
    return [r["product"]["slug"] for r in resp.json()["results"]]


# ------------------------------------------------------------------ colours
def test_color_extraction_avoids_white_backdrop_and_is_deterministic():
    img = Image.new("RGB", (200, 200), (252, 252, 252))   # white studio
    for x in range(60, 140):
        for y in range(40, 170):
            img.putpixel((x, y), (172, 16, 36))            # scarlet garment
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    first = extract_colors(buf.getvalue())
    second = extract_colors(buf.getvalue())
    assert first == second                                  # deterministic
    assert 1 <= len(first) <= 3
    assert abs(sum(c["proportion"] for c in first) - 1.0) < 0.01
    top = first[0]["hex"]
    r, g, b = (int(top[i:i + 2], 16) for i in (1, 3, 5))
    assert r > 120 and r > g + 60                          # scarlet, not white
    assert harmony_score("#111111", "#ac1024") > 0.8       # neutral pairs
    assert harmony_score("#ac1024", "#74204c") > harmony_score("#ac1024", "#20c040")


def test_hybrid_weights_redistribute_missing_signals():
    weights = get_settings().ranking_weights
    assert weights == {"visual": 0.30, "history": 0.30, "semantic": 0.20,
                       "color": 0.10, "popularity": 0.10}

    class P:
        def __init__(self, slug):
            self.id, self.slug = uuid.uuid4(), slug
    candidates = [
        {"product": P("a"), "signals": {"history": 1.0, "popularity": 0.0}},
        {"product": P("b"), "signals": {"visual": 1.0, "semantic": 1.0,
                                        "color": 1.0, "popularity": 1.0,
                                        "history": 0.5}},
        {"product": P("c"), "signals": {"visual": 0.0, "semantic": 0.0,
                                        "color": 0.0, "popularity": 0.0,
                                        "history": 0.0}},
    ]
    ranked = hybrid_rank(candidates, weights)
    assert ranked[0]["product"].slug == "b"
    assert ranked[1]["score"] > 0        # missing visual did not zero it
    assert "visual" not in ranked[1]["signals_used"]


# ----------------------------------------------------------- complete look
async def test_complete_the_look_complementary_available_only(factory):
    async with client_as(factory) as client:
        resp = await client.get(
            f"/api/v1/ai/complete-the-look/{IDS['rec-blazer'][2]}?limit=12")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["mode"] == "complete_the_look"
    got = slugs(resp)
    assert IDS["rec-blazer"][2] not in got                  # source excluded
    assert IDS["rec-blazer-two"][2] not in got              # same category out
    assert IDS["rec-hidden-trousers"][2] not in got         # hidden out
    assert IDS["rec-soldout-heels"][2] not in got           # stale stock out
    roles = {r["role"] for r in body["results"]}
    assert {"Trousers", "Footwear", "Accessories"} <= roles
    assert len(got) == len(set(got))                        # deduped
    first_roles = [r["role"] for r in body["results"][:3]]
    assert len(set(first_roles)) == 3                       # outfit variety


# ------------------------------------------------------------- personalized
async def test_cold_start_guest_curated_and_user_id_rejected(factory):
    async with client_as(factory) as client:
        resp = await client.get("/api/v1/ai/recommendations?limit=8")
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["mode"] == "curated" and body["personalized"] is False
        assert body["total"] > 0
        assert IDS["rec-hidden-trousers"][2] not in slugs(resp)
        assert IDS["rec-soldout-heels"][2] not in slugs(resp)
        categories = [r["product"]["category"]["slug"]
                      for r in body["results"][:4]]
        assert len(set(categories)) >= 3                    # varied fallback
        bad = await client.get(
            f"/api/v1/ai/recommendations?user_id={IDS['user_a']}")
        assert bad.status_code == 422                       # never arbitrary id


async def test_separate_accounts_isolation(factory):
    async with client_as(factory, IDS["user_a"]) as client:
        a = await client.get("/api/v1/ai/recommendations?limit=8")
    async with client_as(factory, IDS["user_b"]) as client:
        b = await client.get("/api/v1/ai/recommendations?limit=8")
    assert a.json()["mode"] == "personalized"
    assert a.json()["personalized"] is True
    # Bob has no history: Alice's wishlist cannot personalize his feed.
    assert b.json()["mode"] == "curated"
    assert b.json()["personalized"] is False


async def test_tracking_preference_respected(factory):
    async with client_as(factory, IDS["user_off"]) as client:
        resp = await client.get("/api/v1/ai/recommendations?limit=8")
        assert resp.json()["mode"] == "curated"
        assert resp.json()["tracking_enabled"] is False
        event = await client.post("/api/v1/ai/events", json={
            "event_type": "view", "product_slug": IDS["rec-knit"][2],
            "client_event_id": f"off-{RUN}"})
        assert event.json() == {"recorded": False, "duplicate": False,
                                "tracking_enabled": False}


async def test_duplicate_events_recorded_once_and_guest_isolated(factory):
    payload = {"event_type": "view", "product_slug": IDS["rec-knit"][2],
               "client_event_id": f"dup-{RUN}"}
    async with client_as(factory) as client:
        headers = {"x-guest-session": f"guest-one-{RUN}"}
        first = await client.post("/api/v1/ai/events", json=payload,
                                  headers=headers)
        second = await client.post("/api/v1/ai/events", json=payload,
                                   headers=headers)
        assert first.json()["recorded"] is True
        assert second.json() == {"recorded": False, "duplicate": True,
                                 "tracking_enabled": True}
        # Same event id under another guest is a separate, isolated history.
        other = await client.post(
            "/api/v1/ai/events", json=payload,
            headers={"x-guest-session": f"guest-two-{RUN}"})
        assert other.json()["recorded"] is True
        feed_two = await client.get(
            "/api/v1/ai/recommendations?limit=8",
            headers={"x-guest-session": f"guest-two-{RUN}"})
        feed_none = await client.get("/api/v1/ai/recommendations?limit=8")
        assert feed_two.json()["personalized"] is True
        assert feed_none.json()["mode"] == "curated"
    async with factory() as session:
        count = (await session.execute(select(func.count()).select_from(
            m.Interaction).where(
            m.Interaction.client_event_id == f"dup-{RUN}"))).scalar_one()
    assert count == 2       # one per guest owner, duplicates dropped


async def test_stale_stock_and_hidden_invalidate_feed_and_saved(factory):
    async with client_as(factory, IDS["user_a"]) as client:
        before = await client.get("/api/v1/ai/recommendations?limit=48")
        assert IDS["rec-knit"][2] in slugs(before)
    async with factory() as session:
        variant = await session.get(m.ProductVariant, IDS["rec-knit"][1])
        inventory = await session.get(m.Inventory, variant.id)
        inventory.stock_on_hand = 0                          # stale stock
        product = await session.get(m.Product, IDS["rec-tote"][0])
        product.status = "archived"                          # hidden
        await session.commit()
    async with client_as(factory, IDS["user_a"]) as client:
        after = await client.get("/api/v1/ai/recommendations?limit=48")
    assert IDS["rec-knit"][2] not in slugs(after)
    assert IDS["rec-tote"][2] not in slugs(after)
    async with factory() as session:
        saved = (await session.execute(select(m.SavedRecommendation).where(
            m.SavedRecommendation.user_id == IDS["user_a"]))).scalars().all()
        saved_ids = {r.product_id for r in saved}
    assert IDS["rec-knit"][0] not in saved_ids               # invalidated
    assert IDS["rec-tote"][0] not in saved_ids
    # Restore for other tests / reruns.
    async with factory() as session:
        inventory = await session.get(m.Inventory, IDS["rec-knit"][1])
        inventory.stock_on_hand = 5
        product = await session.get(m.Product, IDS["rec-tote"][0])
        product.status = "published"
        await session.commit()


# ---------------------------------------------------------------- overrides
async def test_color_override_wins_and_customer_denied(factory):
    slug = IDS["rec-blazer"][2]
    async with client_as(factory) as client:
        colors = await client.get(f"/api/v1/ai/products/{slug}/colors")
        assert colors.status_code == 200
        assert colors.json()["colors"][0]["source"] == "swatch"
        assert colors.json()["colors"][0]["hex"] == "#ac1024"
    async with client_as(factory, IDS["user_a"]) as client:
        denied = await client.put(f"/api/v1/ai/admin/products/{slug}/colors",
                                  json={"colors": [{
                                      "hex": "#123456", "name": "Ink",
                                      "proportion": 1.0,
                                      "source": "admin_override"}]})
        assert denied.status_code == 403
    async with client_as(factory, IDS["admin"], role="admin") as client:
        put = await client.put(f"/api/v1/ai/admin/products/{slug}/colors",
                               json={"colors": [{
                                   "hex": "#123456", "name": "Ink",
                                   "proportion": 1.0,
                                   "source": "admin_override"}]})
        assert put.status_code == 200, put.text
        assert put.json()["colors"][0]["hex"] == "#123456"
        assert put.json()["colors"][0]["source"] == "admin_override"
        cleared = await client.delete(
            f"/api/v1/ai/admin/products/{slug}/colors")
        assert cleared.json()["colors"][0]["source"] == "swatch"
        # Extraction stores K-Means colours; swatch still takes precedence.
        img = Image.new("RGB", (120, 120), (250, 250, 250))
        for x in range(35, 85):
            for y in range(20, 105):
                img.putpixel((x, y), (20, 60, 160))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        extracted = await client.post(
            f"/api/v1/ai/admin/products/{slug}/colors/extract",
            files={"file": ("photo.png", buf.getvalue(), "image/png")})
        assert extracted.status_code == 200, extracted.text
    async with factory() as session:
        rows = (await session.execute(select(m.ProductColor).where(
            m.ProductColor.product_id == IDS["rec-blazer"][0],
            m.ProductColor.source == "extracted"))).scalars().all()
    assert rows and rows[0].extraction_version == "kmeans-v1"
    r, g, b = (int(rows[0].hex[i:i + 2], 16) for i in (1, 3, 5))
    assert b > r + 40                                        # blue garment
