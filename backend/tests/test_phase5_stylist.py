"""Phase 5.5 catalog-grounded stylist tests.

Local planner is real (seeded catalog, disposable PG+pgvector); Gemini is
mocked — no external call, no real key. Covers the $240+$160+$120=$520
set (under excludes, up to includes), stale stock, unsupported currency,
invented SKU, provider timeout and unavailable API key.
"""
import asyncio
import json
import uuid
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import select

from app import models as m
from app.ai import stylist as st
from app.config import Settings
from app.db import make_session_factory
from app.main import create_app
from app.seed import seed_catalog
from tests.conftest import get_test_url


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
        await seed_catalog(session)
        await session.commit()


def client(factory, settings=None):
    app = create_app(session_factory=factory, settings=settings)
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                             base_url="http://test")


async def ask(factory, message, settings=None, **kw):
    async with client(factory, settings) as c:
        resp = await c.post("/api/v1/ai/stylist",
                            json={"message": message, **kw})
    assert resp.status_code == 200, resp.text
    return resp.json()


def outfit_slugs(outfit):
    return {i["product"]["slug"] for i in outfit["items"]}


# ---------------------------------------------------------------- unit rules
def _cand(slug, role, price):
    return st.Candidate(
        product=SimpleNamespace(id=uuid.uuid4(), slug=slug, name=slug,
                                gender="women", rating_avg=4.5,
                                is_trending=False, is_new=False),
        category_slug=role, role=role,
        variant=SimpleNamespace(sku=slug.upper(), color="Scarlet",
                                size="M"),
        price_minor=price, stock_available=5, occasions=["evening"],
        score=5.0)


def test_520_set_under_excludes_up_to_includes():
    cands = [_cand("blazer", "hero", 24000),
             _cand("trousers", "bottom", 16000),
             _cand("tote", "accessory", 12000)]
    under = st.build_outfits(
        cands, st.extract("blazer trousers tote under $520"))
    assert all(o["total_minor"] < 52000 for o in under)
    assert not any(len(o["items"]) == 3 for o in under)
    upto = st.build_outfits(
        cands, st.extract("blazer trousers tote up to $520"))
    assert any(o["total_minor"] == 52000 and len(o["items"]) == 3
               for o in upto)


def test_extraction_budget_currency_exclusions():
    ex = st.extract("No heels, plum evening for women, size M, under $600")
    assert ex.excluded_categories == ["footwear"]
    assert ex.colors == ["Plum"] and ex.sizes == ["M"]
    assert ex.gender == "women" and ex.occasion == "evening"
    assert (ex.budget_minor, ex.budget_strict, ex.currency) == \
        (60000, True, "USD")
    ex = st.extract("wedding outfit, budget PKR 150,000")
    assert (ex.budget_minor, ex.currency, ex.budget_strict) == \
        (15000000, "PKR", False)
    assert st.extract("evening under 520").budget_without_currency is True


# ----------------------------------------------------------------- API local
@pytest.mark.asyncio
async def test_local_planner_520_set_and_budgets(factory):
    body = await ask(factory, "scarlet blazer trousers tote up to $520")
    assert body["status"] == "ok" and body["mode"] == "local"
    assert body["provider"] == {"enabled": False, "used": False,
                                "fallback_reason": None}
    assert "Catalog planner (local)" in body["message"]
    exact = [o for o in body["outfits"]
             if outfit_slugs(o) == {"sculpted-blazer", "wide-leg-trousers",
                                    "mini-tote"}]
    assert exact and exact[0]["total_minor"] == 52000
    for outfit in body["outfits"]:
        assert outfit["total_minor"] == sum(
            i["price_minor"] for i in outfit["items"]) <= 52000
        assert outfit["currency"] == "USD"
        for item in outfit["items"]:
            assert item["matching_variant_sku"] and item["variant_id"]
            assert item["stock_available"] > 0
            assert item["link"] == f"/products/{item['product']['slug']}"

    body = await ask(factory, "scarlet blazer trousers tote under $520")
    assert body["outfits"]
    assert all(o["total_minor"] < 52000 for o in body["outfits"])
    assert not any(outfit_slugs(o) == {"sculpted-blazer",
                                       "wide-leg-trousers", "mini-tote"}
                   for o in body["outfits"])


@pytest.mark.asyncio
async def test_clarification_unsupported_currency_and_no_fit(factory):
    body = await ask(factory, "help me pick something")
    assert body["status"] == "clarification"
    assert body["clarification_question"] and not body["outfits"]

    body = await ask(factory, "evening outfit under 520")
    assert body["status"] == "clarification"
    assert "currency" in body["clarification_question"].lower()

    body = await ask(factory, "wedding outfit up to PKR 150000")
    assert body["status"] == "no_fit" and not body["outfits"]
    assert "USD" in body["message"] and "never convert" in body["message"]

    body = await ask(factory, "evening outfit under $50")
    assert body["status"] == "no_fit" and not body["outfits"]
    assert any("not raised your budget" in a for a in body["alternatives"])


@pytest.mark.asyncio
async def test_exclusions_size_and_gender(factory):
    body = await ask(factory,
                     "business look for men in midnight, size M, "
                     "no heels, under $700")
    assert body["status"] == "ok"
    for outfit in body["outfits"]:
        for item in outfit["items"]:
            assert item["role"] != "footwear"
            assert item["product"]["gender"] in ("men", "unisex")
            if item["size"].lower() != "one size":
                assert item["size"] == "M"


@pytest.mark.asyncio
async def test_stale_stock_revalidation_drops_outfit(factory):
    async with factory() as session:
        ex = st.extract("scarlet blazer trousers tote up to $520")
        cands = await st.retrieve_candidates(session, ex, "USD")
        rendered = [await st.render_outfit(session, o, "USD", ex)
                    for o in st.build_outfits(cands, ex)]
        assert rendered
        sku = rendered[0]["items"][0]["matching_variant_sku"]
        variant = (await session.execute(select(m.ProductVariant).where(
            m.ProductVariant.sku == sku))).scalar_one()
        inventory = await session.get(m.Inventory, variant.id)
        original = inventory.stock_on_hand
        inventory.stock_on_hand = inventory.stock_reserved  # sold out
        await session.flush()
        kept = await st.revalidate_outfits(session, rendered, ex)
        assert all(sku not in {i["matching_variant_sku"]
                               for i in o["items"]} for o in kept)
        inventory.stock_on_hand = original
        await session.rollback()


# ------------------------------------------------------------ Gemini (mocked)
def gemini_settings(**over):
    values = {"GEMINI_STYLIST_ENABLED": True, "GEMINI_API_KEY": "test-key",
              "GEMINI_TIMEOUT_SECONDS": 2.0,
              "GEMINI_RATE_LIMIT_PER_MINUTE": 1000}
    values.update(over)
    return Settings(**values)


async def run_stylist(factory, settings, factory_fn):
    async with factory() as session:
        return await st.stylist(
            session, settings,
            "scarlet blazer trousers tote up to $520, "
            "email me at person@example.com",
            gemini_client_factory=factory_fn)


@pytest.mark.asyncio
async def test_gemini_mocked_selection_and_privacy(factory):
    seen = {}

    async def fake(payload):
        seen.update(payload)
        option = payload["outfit_options"][0]
        return SimpleNamespace(text=json.dumps({
            "outfit_id": option["outfit_id"],
            "item_skus": [i["sku"] for i in option["items"]],
            "explanation": "A sharp scarlet composition for the evening."}))

    body = await run_stylist(factory, gemini_settings(), fake)
    assert body["mode"] == "gemini" and body["provider"]["used"] is True
    assert "Gemini-assisted" in body["message"]
    assert body["outfits"][0]["total_minor"] == sum(
        i["price_minor"] for i in body["outfits"][0]["items"])
    # Only allowlisted attributes + public candidates leave the server.
    blob = json.dumps(seen)
    assert "person@example.com" not in blob
    assert "email me" not in blob
    assert set(seen) == {"style_attributes", "outfit_options"}


@pytest.mark.asyncio
async def test_gemini_invented_sku_timeout_and_missing_key_fallback(factory):
    async def invented(payload):
        option = payload["outfit_options"][0]
        return SimpleNamespace(text=json.dumps({
            "outfit_id": option["outfit_id"],
            "item_skus": ["INVENTED-SKU-999"],
            "explanation": "Trust me."}))

    body = await run_stylist(factory, gemini_settings(), invented)
    assert body["mode"] == "local_fallback"
    assert body["provider"]["fallback_reason"] == "invalid_response"
    assert body["outfits"]  # local planner still answers

    async def slow(payload):
        await asyncio.sleep(1)
        return SimpleNamespace(text="{}")

    body = await run_stylist(
        factory, gemini_settings(GEMINI_TIMEOUT_SECONDS=0.05), slow)
    assert body["mode"] == "local_fallback"
    assert body["provider"]["fallback_reason"] == "timeout"
    assert body["outfits"]

    async def never_called(payload):  # pragma: no cover - guard
        raise AssertionError("provider must not be called without a key")

    body = await run_stylist(
        factory, gemini_settings(GEMINI_API_KEY=None), never_called)
    assert body["mode"] == "local_fallback"
    assert body["provider"]["fallback_reason"] == "no_api_key"
    assert body["outfits"]
