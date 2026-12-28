"""Phase 5.2 indexing tests — disposable TEST_DATABASE_URL, fake encoder
(deterministic vectors; real-model evidence is the documented pilot run)."""
import hashlib

import pytest
from sqlalchemy import func, select

from app import models as m
from app.ai.indexing import (
    fetch_image, index_catalog, mark_embeddings_pending, searchable_description,
    stale_embeddings,
)
from app.ai.inference import EmbeddingResult
from app.db import make_engine, make_session_factory
from tests.conftest import get_test_url


class FakeEngine:
    def __init__(self):
        self.text_calls = 0
        self.image_calls = 0

    def _vec(self, seed: bytes, dim: int):
        h = hashlib.sha256(seed).digest()
        raw = [((h[i % len(h)] / 255.0) - 0.5) for i in range(dim)]
        norm = sum(v * v for v in raw) ** 0.5 or 1.0
        return tuple(v / norm for v in raw)

    def embed_text(self, text):
        self.text_calls += 1
        return EmbeddingResult(self._vec(text.encode(), 384), 384,
                               "fake", "fake-rev", "text", 0.0)

    def embed_image(self, data):
        self.image_calls += 1
        return EmbeddingResult(self._vec(data, 768), 768,
                               "fake", "fake-rev", "image", 0.0)


async def fake_fetch(url, client=None):
    return b"fake-image:" + url.encode()


@pytest.fixture()
async def session():
    engine = make_engine(get_test_url())
    async with make_session_factory(engine)() as s:
        yield s
    await engine.dispose()


def test_searchable_description_approved_fields_only():
    p = m.Product(name="Sculpted blazer", gender="women", fabric="Wool blend",
                  description="Strong shoulder.", price_minor=24000)
    text = searchable_description(p, "Tailoring", ["The Tailoring Edit"],
                                  ["evening"], ["Scarlet"], ["M"])
    assert "Sculpted blazer" in text and "Wool blend" in text
    assert "Scarlet" in text and "evening" in text
    assert "240" not in text and "$" not in text  # price stays a SQL filter


async def test_fetch_rejects_untrusted_host():
    with pytest.raises(ValueError, match="untrusted"):
        await fetch_image("https://evil.example.com/x.png")
    with pytest.raises(ValueError, match="untrusted"):
        await fetch_image("http://res.cloudinary.com/x.png")


async def test_index_pilot_twice_and_fixture_change(session):
    engine = FakeEngine()
    first = await index_catalog(session, limit=3, engine=engine, fetch=fake_fetch)
    assert first.failed == 0 and first.text_ready == 3 and first.image_ready >= 3
    rows = (await session.execute(select(func.count()).select_from(m.ProductEmbedding)
            .where(m.ProductEmbedding.is_active))).scalar_one()
    assert rows == first.text_ready + first.image_ready

    second = await index_catalog(session, limit=3, resume=True,
                                 engine=engine, fetch=fake_fetch)
    assert second.encoded_text == 0 and second.encoded_images == 0
    assert second.skipped_unchanged == rows  # no duplicates, all skipped
    assert (await session.execute(select(func.count()).select_from(m.ProductEmbedding)
            .where(m.ProductEmbedding.is_active))).scalar_one() == rows

    # Change one disposable description: only that text row regenerates.
    product = (await session.execute(select(m.Product)
               .where(m.Product.status == "published")
               .order_by(m.Product.slug).limit(1))).scalar_one()
    original = product.description
    product.description = original + " Fixture change."
    await session.commit()
    third = await index_catalog(session, limit=3, resume=True,
                                engine=engine, fetch=fake_fetch)
    assert third.encoded_text == 1 and third.encoded_images == 0
    product.description = original
    await session.commit()
    fourth = await index_catalog(session, limit=3, resume=True,
                                 engine=engine, fetch=fake_fetch)
    assert fourth.encoded_text == 1


async def test_single_active_revision_and_pending_stale(session):
    # A row from an old revision must be staled by the next run.
    product = (await session.execute(select(m.Product)
               .where(m.Product.status == "published")
               .order_by(m.Product.slug).limit(1))).scalar_one()
    old = m.ProductEmbedding(
        product_id=product.id, kind="text", model_id="old/model",
        model_version="old-rev", source_fingerprint="x", dimension=384,
        text_embedding=[0.01] * 384, status="ready", is_active=True)
    session.add(old)
    await session.commit()
    await index_catalog(session, limit=3, engine=FakeEngine(), fetch=fake_fetch)
    await session.refresh(old)
    assert old.status == "stale" and not old.is_active
    revisions = (await session.execute(
        select(func.count(func.distinct(m.ProductEmbedding.model_version)))
        .where(m.ProductEmbedding.kind == "text",
               m.ProductEmbedding.is_active))).scalar_one()
    assert revisions == 1

    await mark_embeddings_pending(session, product.id, kinds=("text",))
    await session.commit()
    row = (await session.execute(select(m.ProductEmbedding).where(
        m.ProductEmbedding.product_id == product.id,
        m.ProductEmbedding.kind == "text",
        m.ProductEmbedding.model_version != "old-rev"))).scalar_one()
    assert row.status == "pending" and not row.is_active
    await stale_embeddings(session, product.id)
    await session.commit()
    await session.refresh(row)
    assert row.status == "stale"
    # Restore ready state for any later tests.
    await index_catalog(session, limit=3, engine=FakeEngine(), fetch=fake_fetch)
