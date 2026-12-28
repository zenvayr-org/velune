"""Phase 2 database tests — run only against a disposable TEST_DATABASE_URL."""
import uuid

import pytest
from sqlalchemy import func, select, text, update
from sqlalchemy.exc import IntegrityError

from app import models as m
from app.db import make_engine, make_session_factory
from app.seed import seed_catalog
from tests.conftest import alembic, get_test_url


@pytest.fixture()
async def session():
    engine = make_engine(get_test_url())
    async with make_session_factory(engine)() as s:
        yield s
    await engine.dispose()


async def counts(session) -> dict:
    out = {}
    for name, model in [("products", m.Product), ("variants", m.ProductVariant),
                        ("images", m.ProductImage), ("categories", m.Category),
                        ("collections", m.Collection), ("inventory", m.Inventory),
                        ("coupons", m.Coupon), ("roles", m.Role)]:
        out[name] = (await session.execute(select(func.count()).select_from(model))).scalar_one()
    return out


async def test_vector_extension(session):
    ext = (await session.execute(
        text("SELECT extname FROM pg_extension WHERE extname='vector'"))).scalar_one_or_none()
    assert ext == "vector"


async def test_seed_twice_no_duplicates_and_inventory_preserved(session):
    first = await seed_catalog(session)
    assert not first.invalid, first.invalid
    after_first = await counts(session)
    assert after_first["products"] == 36
    assert after_first["variants"] == 223
    assert after_first["collections"] == 4

    # Simulate an inventory change; re-seeding must not overwrite it.
    variant = (await session.execute(select(m.ProductVariant).limit(1))).scalar_one()
    await session.execute(update(m.Inventory).where(m.Inventory.variant_id == variant.id)
                          .values(stock_on_hand=999))
    await session.commit()

    second = await seed_catalog(session)
    assert not second.invalid
    assert await counts(session) == after_first
    stock = (await session.execute(select(m.Inventory.stock_on_hand)
             .where(m.Inventory.variant_id == variant.id))).scalar_one()
    assert stock == 999


async def test_catalog_matches_frontend(session):
    blazer = (await session.execute(
        select(m.Product).filter_by(slug="sculpted-blazer"))).scalar_one()
    assert blazer.price_minor == 24000 and blazer.currency == "USD"
    look = ["sculpted-blazer", "wide-leg-trousers", "mini-tote"]
    total = (await session.execute(
        select(func.sum(m.Product.price_minor)).where(m.Product.slug.in_(look)))).scalar_one()
    assert total == 52000  # $240 + $160 + $120 = $520 Shop the Look


async def test_duplicate_email_and_sku_rejected(session):
    session.add(m.User(email="dup@example.com", display_name="One"))
    await session.commit()
    session.add(m.User(email="dup@example.com", display_name="Two"))
    with pytest.raises(IntegrityError):
        await session.commit()
    await session.rollback()

    existing = (await session.execute(select(m.ProductVariant).limit(1))).scalar_one()
    session.add(m.ProductVariant(product_id=existing.product_id, sku=existing.sku,
                                 size="XXL", color="Test"))
    with pytest.raises(IntegrityError):
        await session.commit()
    await session.rollback()


async def test_stock_and_quantity_constraints(session):
    variant_id = (await session.execute(select(m.ProductVariant.id).limit(1))).scalar_one()
    with pytest.raises(IntegrityError):  # negative stock
        await session.execute(update(m.Inventory).where(m.Inventory.variant_id == variant_id)
                              .values(stock_on_hand=-1))
        await session.commit()
    await session.rollback()

    user = m.User(email="buyer@example.com", display_name="Buyer")
    session.add(user)
    await session.commit()
    cart = m.Cart(user_id=user.id)
    session.add(cart)
    await session.commit()
    session.add(m.CartItem(cart_id=cart.id, variant_id=variant_id, quantity=0))
    with pytest.raises(IntegrityError):  # quantity must be positive
        await session.commit()
    await session.rollback()


async def test_foreign_keys_enforced(session):
    session.add(m.CartItem(cart_id=uuid.uuid4(), variant_id=uuid.uuid4(), quantity=1))
    with pytest.raises(IntegrityError):
        await session.commit()
    await session.rollback()


async def test_pending_embedding_has_null_vector(session):
    product = (await session.execute(select(m.Product).limit(1))).scalar_one()
    image = (await session.execute(select(m.ProductImage)
             .where(m.ProductImage.product_id == product.id).limit(1))).scalar_one()
    session.add(m.ProductEmbedding(
        product_id=product.id, product_image_id=image.id, kind="image",
        model_id="siglip2-pending", model_version="unconfirmed",
        source_fingerprint="test-fingerprint", status="pending", dimension=None))
    await session.commit()
    row = (await session.execute(select(m.ProductEmbedding)
           .where(m.ProductEmbedding.model_id == "siglip2-pending"))).scalar_one()
    assert row.image_embedding is None and row.text_embedding is None
    assert row.status == "pending" and not row.is_active
    # 'ready' without a vector must be rejected — no fake embeddings.
    session.add(m.ProductEmbedding(
        product_id=product.id, kind="text", model_id="minilm-pending",
        model_version="unconfirmed", source_fingerprint="test-fingerprint-2",
        status="ready", is_active=True, dimension=None))
    with pytest.raises(IntegrityError):
        await session.commit()
    await session.rollback()


def test_rollback_and_reapply_disposable_only():
    down = alembic("downgrade", "base")
    assert down.returncode == 0, down.stdout + down.stderr
    up = alembic("upgrade", "head")
    assert up.returncode == 0, up.stdout + up.stderr
