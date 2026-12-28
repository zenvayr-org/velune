"""Phase 5.3 search tests — disposable PG+pgvector, crafted embeddings and
a deterministic fake encoder (real-model evidence: docs/phase-5.md smoke).
Catalog equivalents: scarlet/red blazer, summer dress, archived blazer."""
import io
import uuid

import httpx
import pytest
from PIL import Image
from sqlalchemy import select

from app import models as m
from app.ai.inference import EmbeddingResult, ModelUnavailableError
from app.db import make_session_factory
from app.main import create_app
from app.seed import seed_catalog
from tests.conftest import get_test_url

RUN = uuid.uuid4().hex[:8]


def vec(dim, *coords):
    v = [0.0] * dim
    for i, c in coords:
        v[i] = c
    norm = sum(x * x for x in v) ** 0.5 or 1.0
    return [x / norm for x in v]


class FakeEngine:
    """Red-ish image -> near e0 (red blazer); 'summer' text -> near e0 text."""

    async def embed_image_async(self, data: bytes):
        img = Image.open(io.BytesIO(data)).convert("RGB").resize((1, 1))
        r, g, b = img.getpixel((0, 0))
        if r > 120 and r > g + 40:      # red garment, any view/shade
            v = vec(768, (0, 1.0), (1, 0.1))
        else:
            v = vec(768, (5, 1.0))
        return EmbeddingResult(tuple(v), 768, "fake", "fake-rev", "image", 0.0)

    async def embed_text_async(self, text: str):
        if "summer" in text.lower():
            v = vec(384, (0, 1.0), (1, 0.1))
        else:
            v = vec(384, (5, 1.0))
        return EmbeddingResult(tuple(v), 384, "fake", "fake-rev", "text", 0.0)


@pytest.fixture(scope="module")
def factory():
    from sqlalchemy.ext.asyncio import create_async_engine
    from sqlalchemy.pool import NullPool

    engine = create_async_engine(get_test_url(), poolclass=NullPool,
                                 connect_args={"statement_cache_size": 0})
    yield make_session_factory(engine)


async def _product(session, category_id, slug, name, price, status="published",
                   size="M", color="Scarlet", stock=5, images=1):
    p = m.Product(slug=slug, name=name, description=name, gender="women",
                  category_id=category_id, price_minor=price, currency="USD",
                  status=status)
    session.add(p)
    await session.flush()
    imgs = []
    for i in range(images):
        img = m.ProductImage(product_id=p.id, src=f"https://img.example/{slug}-{i}.jpg",
                             alt=name, position=i)
        session.add(img)
        imgs.append(img)
    variant = m.ProductVariant(product_id=p.id, sku=f"{slug}-{RUN}".upper(),
                               size=size, color=color, is_active=True)
    session.add(variant)
    await session.flush()
    session.add(m.Inventory(variant_id=variant.id, stock_on_hand=stock,
                            stock_reserved=0))
    await session.flush()
    return p, imgs, variant


def _embedding(product, kind, vector, image=None, variant=None):
    return m.ProductEmbedding(
        product_id=product.id,
        product_image_id=image.id if image else None,
        variant_id=variant.id if variant else None,
        kind=kind, model_id="fake", model_version="fake-rev",
        source_fingerprint=f"fp-{uuid.uuid4().hex}",
        dimension=len(vector), status="ready", is_active=True,
        image_embedding=vector if kind == "image" else None,
        text_embedding=vector if kind == "text" else None)


@pytest.fixture(scope="module", autouse=True)
async def fixtures(factory):
    async with factory() as session:
        await seed_catalog(session)
        await session.commit()
        category = (await session.execute(
            select(m.Category).limit(1))).scalar_one()

        red, red_imgs, red_var = await _product(
            session, category.id, f"red-blazer-{RUN}", "Red blazer", 24000,
            images=2)
        summer, summer_imgs, summer_var = await _product(
            session, category.id, f"summer-dress-{RUN}", "Summer dress",
            18000, color="Ivory")
        archived, arch_imgs, arch_var = await _product(
            session, category.id, f"archived-blazer-{RUN}", "Archived blazer",
            10000, status="archived")
        pricey, pricey_imgs, pricey_var = await _product(
            session, category.id, f"pricey-blazer-{RUN}", "Pricey blazer",
            90000)
        session.add_all([
            # two images of red blazer -> must dedupe to one result
            _embedding(red, "image", vec(768, (0, 1.0)), red_imgs[0], red_var),
            _embedding(red, "image", vec(768, (0, 0.99), (1, 0.14)),
                       red_imgs[1], red_var),
            _embedding(red, "text", vec(384, (0, 0.8), (2, 0.6))),
            _embedding(summer, "image", vec(768, (3, 1.0)),
                       summer_imgs[0], summer_var),
            _embedding(summer, "text", vec(384, (0, 1.0))),
            # archived is the exact nearest neighbour — must be filtered out
            _embedding(archived, "image", vec(768, (0, 1.0), (1, 0.1)),
                       arch_imgs[0], arch_var),
            _embedding(archived, "text", vec(384, (0, 1.0), (1, 0.1))),
            _embedding(pricey, "image", vec(768, (0, 0.95), (1, 0.3)),
                       pricey_imgs[0], pricey_var),
            _embedding(pricey, "text", vec(384, (0, 0.9), (3, 0.4))),
        ])
        await session.commit()
    return {"red": f"red-blazer-{RUN}", "summer": f"summer-dress-{RUN}",
            "archived": f"archived-blazer-{RUN}",
            "pricey": f"pricey-blazer-{RUN}"}


def client(factory, monkeypatch, engine=None):
    import app.routers.ai as ai_router
    monkeypatch.setattr(ai_router, "get_engine",
                        lambda: engine or FakeEngine())
    app = create_app(session_factory=factory)
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                             base_url="http://test")


def jpeg(color, size=(64, 64), stripe=False):
    img = Image.new("RGB", size, color)
    if stripe:  # a different view: same red garment, different framing
        for x in range(size[0] // 2):
            for y in range(size[1]):
                img.putpixel((x, y), (240, 235, 225))
    out = io.BytesIO()
    img.save(out, format="JPEG")
    return out.getvalue()


async def test_visual_red_blazer_dedupes_and_excludes_archived(
        factory, fixtures, monkeypatch):
    async with client(factory, monkeypatch) as c:
        r = await c.post("/api/v1/ai/visual-search",
                         files={"file": ("red.jpg", jpeg((190, 20, 30)),
                                         "image/jpeg")})
    assert r.status_code == 200, r.text
    slugs = [x["product"]["slug"] for x in r.json()["results"]]
    assert slugs[0] == fixtures["red"]
    assert slugs.count(fixtures["red"]) == 1          # deduped by best image
    assert fixtures["archived"] not in slugs          # archived filtered
    first = r.json()["results"][0]
    assert first["link"] == f"/products/{fixtures['red']}"
    assert first["matching_variant_sku"]
    assert first["thumbnail"]["src"]
    assert "similarity" not in r.text and "score" not in r.text


async def test_visual_different_view_same_garment(factory, fixtures,
                                                  monkeypatch):
    async with client(factory, monkeypatch) as c:
        r = await c.post("/api/v1/ai/visual-search",
                         files={"file": ("view2.jpg",
                                         jpeg((170, 30, 40), (96, 48),
                                              stripe=True), "image/jpeg")})
    assert r.status_code == 200, r.text
    assert r.json()["results"][0]["product"]["slug"] == fixtures["red"]


async def test_semantic_summer_query(factory, fixtures, monkeypatch):
    async with client(factory, monkeypatch) as c:
        r = await c.post("/api/v1/ai/semantic-search",
                         json={"query": "light summer dress for holidays"})
    assert r.status_code == 200, r.text
    slugs = [x["product"]["slug"] for x in r.json()["results"]]
    assert slugs[0] == fixtures["summer"]
    assert fixtures["archived"] not in slugs


async def test_filters_unavailable_size_and_price_ceiling(
        factory, fixtures, monkeypatch):
    async with client(factory, monkeypatch) as c:
        r = await c.post("/api/v1/ai/semantic-search", json={
            "query": "summer", "filters": {"size": "XXL"}})
        assert r.status_code == 200 and r.json()["results"] == []
        r = await c.post("/api/v1/ai/visual-search",
                         files={"file": ("red.jpg", jpeg((190, 20, 30)),
                                         "image/jpeg")},
                         data={"max_price_minor": "30000"})
    slugs = [x["product"]["slug"] for x in r.json()["results"]]
    assert fixtures["red"] in slugs
    assert fixtures["pricey"] not in slugs            # price ceiling applied


async def test_malformed_image_and_missing_model(factory, monkeypatch):
    async with client(factory, monkeypatch) as c:
        r = await c.post("/api/v1/ai/visual-search",
                         files={"file": ("x.jpg", b"not an image",
                                         "image/jpeg")})
        assert r.status_code == 422
        assert r.json()["error"]["code"] == "invalid_image"

    class Missing:
        async def embed_text_async(self, text):
            raise ModelUnavailableError("missing")

        async def embed_image_async(self, data):
            raise ModelUnavailableError("missing")

    async with client(factory, monkeypatch, engine=Missing()) as c:
        r = await c.post("/api/v1/ai/semantic-search",
                         json={"query": "summer dress"})
        assert r.status_code == 503
        assert r.json()["error"]["code"] == "ai_unavailable"
        r = await c.post("/api/v1/ai/visual-search",
                         files={"file": ("red.jpg", jpeg((190, 20, 30)),
                                         "image/jpeg")})
        assert r.status_code == 503
        # shopping still works without models
        r = await c.get("/api/v1/products?page_size=1")
        assert r.status_code == 200


async def test_similar_excludes_source_and_archived(factory, fixtures,
                                                    monkeypatch):
    async with client(factory, monkeypatch) as c:
        r = await c.get(f"/api/v1/ai/similar/{fixtures['red']}")
        assert r.status_code == 200, r.text
        slugs = [x["product"]["slug"] for x in r.json()["results"]]
        assert fixtures["red"] not in slugs
        assert fixtures["archived"] not in slugs
        assert slugs[0] == fixtures["summer"]
        r = await c.get("/api/v1/ai/similar/no-such-product")
        assert r.status_code == 404
