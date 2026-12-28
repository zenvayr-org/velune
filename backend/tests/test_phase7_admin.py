"""Phase 7.5 admin tests: stale-edit conflicts, analytics date range /
currency / simulated-vs-real, masked customers, pagination, embedding
status + reindex, guest/customer denial, admin stock+order change seen
by the customer and denied to another customer.
Disposable PostgreSQL; principals via dependency_overrides (revoked
admin is covered through the real proxy in the 7.6 acceptance run)."""
import uuid
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from sqlalchemy import select, update

from app import models as m
from app.db import make_session_factory
from app.deps import Principal, get_current_principal
from app.main import create_app
from app.seed import seed_catalog
from tests.conftest import get_test_url

RUN = uuid.uuid4().hex[:8]
ADDRESS = {"recipient_name": "Test Buyer", "line1": "1 Demo Street",
           "city": "Mardan", "postal_code": "23200", "country": "Pakistan"}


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
        assert not (await seed_catalog(session)).invalid
        await session.commit()
    yield
    async with factory() as session:
        await session.execute(update(m.Product)
                              .where(m.Product.slug.like("p75-%"))
                              .values(status="archived"))
        await session.commit()


async def make_user(factory, name, role="customer"):
    async with factory() as session:
        user = m.User(email=f"p75-{name}-{RUN}@example.com",
                      display_name=name.title(), status="active")
        session.add(user)
        await session.flush()
        role_row = (await session.execute(
            select(m.Role).where(m.Role.name == role))).scalar_one()
        session.add(m.UserRole(user_id=user.id, role_id=role_row.id))
        await session.commit()
        return Principal(user_id=user.id, roles=frozenset({role}))


def client_for(factory, principal=None):
    app = create_app(session_factory=factory)
    if principal is not None:
        async def override():
            return principal
        app.dependency_overrides[get_current_principal] = override
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                             base_url="http://test")


async def make_product(factory, admin, slug, price=10000, stock=5):
    async with client_for(factory, admin) as client:
        resp = await client.post("/api/v1/admin/products", json={
            "slug": slug, "name": slug.replace("-", " ").title(),
            "category_slug": "tailoring", "gender": "women",
            "price_minor": price, "status": "published",
            "variants": [{"sku": f"{slug}-m", "size": "M", "color": "Scarlet",
                          "stock_on_hand": stock}]})
        assert resp.status_code == 201, resp.text
        return resp.json()


async def test_guest_and_customer_denied_every_admin_area(factory):
    customer = await make_user(factory, "denied")
    for principal, expected in ((None, 401), (customer, 403)):
        async with client_for(factory, principal) as client:
            for method, path in [
                    ("GET", "/api/v1/admin/products"),
                    ("GET", "/api/v1/admin/categories"),
                    ("GET", "/api/v1/admin/collections"),
                    ("GET", "/api/v1/admin/coupons"),
                    ("GET", "/api/v1/admin/orders"),
                    ("GET", "/api/v1/admin/customers"),
                    ("GET", "/api/v1/admin/reviews"),
                    ("GET", "/api/v1/admin/analytics/summary"),
                    ("GET", "/api/v1/admin/products/sculpted-blazer/embeddings"),
                    ("POST", "/api/v1/admin/products"),
                    ("PATCH", "/api/v1/admin/variants/x"),
                    ("POST", "/api/v1/ai/admin/products/sculpted-blazer/assistant/drafts")]:
                resp = await client.request(method, path, json={})
                assert resp.status_code == expected, (method, path, resp.text)


async def test_stale_edit_conflicts_and_fresh_edit_succeeds(factory):
    admin = await make_user(factory, "staleadmin", "admin")
    slug = f"p75-stale-{RUN}"
    product = await make_product(factory, admin, slug)
    loaded_at = product["updated_at"]
    async with client_for(factory, admin) as client:
        # A newer edit lands first.
        resp = await client.patch(f"/api/v1/admin/products/{slug}", json={
            "price_minor": 11000, "expected_updated_at": loaded_at})
        assert resp.status_code == 200, resp.text
        # The stale copy must not overwrite it.
        resp = await client.patch(f"/api/v1/admin/products/{slug}", json={
            "price_minor": 9000, "expected_updated_at": loaded_at})
        assert resp.status_code == 409, resp.text
        assert resp.json()["error"]["code"] == "stale_edit"
        resp = await client.get(f"/api/v1/products/{slug}")
        assert resp.json()["price_minor"] == 11000
        # Variant stock stale guard too.
        variant = product["variants"][0]
        resp = await client.patch(f"/api/v1/admin/variants/{slug}-m", json={
            "stock_on_hand": 7, "expected_updated_at": variant["updated_at"]})
        assert resp.status_code == 200, resp.text
        resp = await client.patch(f"/api/v1/admin/variants/{slug}-m", json={
            "stock_on_hand": 1, "expected_updated_at": variant["updated_at"]})
        assert resp.status_code == 409, resp.text


async def test_admin_stock_and_order_change_customer_sees_other_denied(factory):
    admin = await make_user(factory, "shopadmin", "admin")
    buyer = await make_user(factory, "buyer")
    other = await make_user(factory, "other")
    slug = f"p75-order-{RUN}"
    await make_product(factory, admin, slug, stock=3)
    async with client_for(factory, buyer) as client:
        cart = (await client.post("/api/v1/carts", json={})).json()
        resp = await client.post(f"/api/v1/carts/{cart['id']}/items",
                                 json={"sku": f"{slug}-m", "quantity": 1})
        assert resp.status_code == 201, resp.text
        resp = await client.post(
            "/api/v1/checkout", headers={"Idempotency-Key": f"p75-{RUN}"},
            json={"cart_id": cart["id"], "email": "buyer@example.com",
                  "address": ADDRESS, "shipping_method": "standard",
                  "payment_method": "cod", "currency": "USD"})
        assert resp.status_code == 201, resp.text
        order = resp.json()
    async with client_for(factory, admin) as client:
        resp = await client.patch(f"/api/v1/admin/variants/{slug}-m",
                                  json={"stock_on_hand": 9})
        assert resp.status_code == 200, resp.text
        for status in ("confirmed", "processing", "shipped"):
            resp = await client.post(
                f"/api/v1/admin/orders/{order['id']}/transition",
                json={"status": status})
            assert resp.status_code == 200, resp.text
        # Repeat shipped: no duplicate history/notification event.
        resp = await client.post(
            f"/api/v1/admin/orders/{order['id']}/transition",
            json={"status": "shipped"})
        assert resp.status_code == 200, resp.text
    async with factory() as session:
        events = (await session.execute(
            select(m.EmailOutbox).where(
                m.EmailOutbox.event_key ==
                f"order-shipping:{order['id']}:shipped"))).scalars().all()
        assert len(events) == 1
    async with client_for(factory, buyer) as client:
        resp = await client.get(f"/api/v1/orders/{order['id']}")
        assert resp.status_code == 200
        body = resp.json()
        assert body["status"] == "shipped"
        assert body["payment"]["status"] == "pending"  # COD unpaid
        assert [h["to_status"] for h in body["tracking"]][-1] == "shipped"
        resp = await client.get(f"/api/v1/products/{slug}")
        variant = resp.json()["variants"][0]
        assert variant["stock_available"] == 8  # 9 on hand - 1 reserved
    async with client_for(factory, other) as client:
        resp = await client.get(f"/api/v1/orders/{order['id']}")
        assert resp.status_code in (403, 404), resp.text


async def test_analytics_range_currency_and_simulated_split(factory):
    admin = await make_user(factory, "analyticsadmin", "admin")
    async with client_for(factory, admin) as client:
        resp = await client.get("/api/v1/admin/analytics/summary")
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["currency"] == "USD"
        assert body["real_revenue_minor"] == 0
        assert body["simulated_revenue_minor"] == body["revenue_minor"]
        assert body["payments_simulated"] is True
        assert isinstance(body["orders_by_day"], list)
        # Empty future range: zeros, not fabricated sales.
        future = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
        resp = await client.get("/api/v1/admin/analytics/summary",
                                params={"date_from": future})
        assert resp.status_code == 200
        assert resp.json()["order_count"] == 0
        assert resp.json()["simulated_revenue_minor"] == 0
        # Other currency: no USD orders counted.
        resp = await client.get("/api/v1/admin/analytics/summary",
                                params={"currency": "PKR"})
        assert resp.json()["order_count"] == 0
        # Invalid range/currency are validation errors.
        resp = await client.get("/api/v1/admin/analytics/summary",
                                params={"date_from": future,
                                        "date_to": "2020-01-01T00:00:00Z"})
        assert resp.status_code == 422
        resp = await client.get("/api/v1/admin/analytics/summary",
                                params={"currency": "usd"})
        assert resp.status_code == 422


async def test_masked_customers_and_pagination(factory):
    admin = await make_user(factory, "maskadmin", "admin")
    async with client_for(factory, admin) as client:
        resp = await client.get("/api/v1/admin/customers",
                                params={"page": 1, "page_size": 2})
        assert resp.status_code == 200
        body = resp.json()
        assert body["page_size"] == 2 and len(body["items"]) <= 2
        assert body["total"] >= len(body["items"])
        for item in body["items"]:
            assert "email" not in item
            assert "***@" in item["email_masked"]
        for path in ("/api/v1/admin/categories", "/api/v1/admin/collections",
                     "/api/v1/admin/coupons", "/api/v1/admin/reviews",
                     "/api/v1/admin/products", "/api/v1/admin/orders"):
            resp = await client.get(path, params={"page": 1, "page_size": 2})
            assert resp.status_code == 200, (path, resp.text)
            page = resp.json()
            assert page["page"] == 1 and page["page_size"] == 2
            assert len(page["items"]) <= 2 and "total" in page


async def test_catalog_crud_archive_and_embedding_status(factory):
    admin = await make_user(factory, "catalogadmin", "admin")
    slug = f"p75-catalog-{RUN}"
    async with client_for(factory, admin) as client:
        resp = await client.post("/api/v1/admin/categories", json={
            "slug": f"p75-cat-{RUN}", "name": "P75 Category"})
        assert resp.status_code == 201, resp.text
        category = resp.json()
        resp = await client.patch(f"/api/v1/admin/categories/p75-cat-{RUN}",
                                  json={"name": "P75 Renamed",
                                        "expected_updated_at": category["updated_at"]})
        assert resp.status_code == 200, resp.text
        resp = await client.post("/api/v1/admin/collections", json={
            "slug": f"p75-col-{RUN}", "name": "P75 Collection"})
        assert resp.status_code == 201, resp.text
        product = await make_product(factory, admin, slug)
        resp = await client.put(
            f"/api/v1/admin/collections/p75-col-{RUN}/products/{slug}")
        assert resp.status_code == 200, resp.text
        resp = await client.get("/api/v1/admin/collections")
        mine = [c for c in resp.json()["items"]
                if c["slug"] == f"p75-col-{RUN}"][0]
        assert slug in mine["product_slugs"]
        # Embedding status visible; reindex marks pending (none indexed yet
        # for this fixture product, so counts may be empty — never invented).
        resp = await client.get(f"/api/v1/admin/products/{slug}/embeddings")
        assert resp.status_code == 200, resp.text
        assert resp.json()["slug"] == slug
        resp = await client.post(
            f"/api/v1/admin/products/{slug}/embeddings/reindex", json={})
        assert resp.status_code == 200, resp.text
        # Review moderation round-trip.
        async with factory() as session:
            prod = (await session.execute(select(m.Product).where(
                m.Product.slug == slug))).scalar_one()
            review = m.Review(product_id=prod.id, author_name="P75",
                              rating=5, title="Great", body="Demo review",
                              status="pending")
            session.add(review)
            await session.commit()
            review_id = review.id
        resp = await client.patch(f"/api/v1/admin/reviews/{review_id}",
                                  json={"status": "approved"})
        assert resp.status_code == 200, resp.text
        # Archive keeps the record (admin still sees it), storefront 404s.
        resp = await client.delete(f"/api/v1/admin/products/{slug}")
        assert resp.status_code == 200
        resp = await client.get(f"/api/v1/products/{slug}")
        assert resp.status_code == 404
        resp = await client.get("/api/v1/admin/products",
                                params={"status": "archived", "page_size": 100})
        assert slug in [p["slug"] for p in resp.json()["items"]]
        assert product["slug"] == slug
