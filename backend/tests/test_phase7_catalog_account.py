"""Phase 7.1+7.2 backend tests: multi-value catalog facets (same-variant
size/color/stock), typed OpenAPI response schemas, cart stock caps,
guest-merge idempotency, customer isolation, saved-outfit revalidation
and partial add-to-cart. Disposable PostgreSQL; principals injected via
dependency_overrides only (same pattern as Phase 3/4)."""
import uuid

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
        result = await seed_catalog(session)
        assert not result.invalid
        await session.commit()
    yield
    # Archive this module's products so other modules' exact catalog
    # counts (e.g. Phase 3 total == 36) hold regardless of run order.
    async with factory() as session:
        await session.execute(update(m.Product)
                              .where(m.Product.slug.like("p7-%"))
                              .values(status="archived"))
        await session.commit()


async def make_user(factory, name: str, role: str = "customer") -> Principal:
    async with factory() as session:
        user = m.User(email=f"p7-{name}-{RUN}@example.com",
                      display_name=name.title(), status="active")
        session.add(user)
        await session.flush()
        role_row = (await session.execute(
            select(m.Role).where(m.Role.name == role))).scalar_one()
        session.add(m.UserRole(user_id=user.id, role_id=role_row.id))
        await session.commit()
        return Principal(user_id=user.id, roles=frozenset({role}))


def client_for(factory, principal: Principal | None = None) -> httpx.AsyncClient:
    app = create_app(session_factory=factory)
    if principal is not None:
        async def override():
            return principal
        app.dependency_overrides[get_current_principal] = override
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                             base_url="http://test")


async def make_product(factory, admin, slug, *, category="tailoring",
                       gender="women", fabric="Wool blend", price=10000,
                       variants, status="published"):
    async with client_for(factory, admin) as client:
        resp = await client.post("/api/v1/admin/products", json={
            "slug": slug, "name": slug.replace("-", " ").title(),
            "category_slug": category, "gender": gender, "fabric": fabric,
            "price_minor": price, "status": status, "variants": variants})
        assert resp.status_code == 201, resp.text
        return resp.json()


def variant(sku, size="M", color="Scarlet", stock=5, **kw):
    return {"sku": sku, "size": size, "color": color,
            "stock_on_hand": stock, **kw}


async def set_stock(factory, sku: str, on_hand: int):
    async with factory() as session:
        row = (await session.execute(
            select(m.ProductVariant).where(m.ProductVariant.sku == sku))).scalar_one()
        await session.execute(update(m.Inventory)
                              .where(m.Inventory.variant_id == row.id)
                              .values(stock_on_hand=on_hand, stock_reserved=0))
        await session.commit()


async def slugs_for(client, **params) -> set:
    resp = await client.get("/api/v1/products",
                            params={"page_size": 100, **params})
    assert resp.status_code == 200, resp.text
    return {p["slug"] for p in resp.json()["items"]}


# ------------------------------------------------------------ 7.1 catalog
async def test_multi_facet_filters_same_variant(factory):
    admin = await make_user(factory, "catadmin", "admin")
    a, b, c = f"p7-a-{RUN}", f"p7-b-{RUN}", f"p7-c-{RUN}"
    await make_product(factory, admin, a, variants=[
        variant(f"p7a-scarlet-m-{RUN}", "M", "Scarlet", 5),
        variant(f"p7a-midnight-l-{RUN}", "L", "Midnight", 5)])
    await make_product(factory, admin, b, category="suits", gender="men",
                       fabric="Leather", price=20000, variants=[
        variant(f"p7b-black-m-{RUN}", "M", "Black", 0),
        variant(f"p7b-black-l-{RUN}", "L", "Black", 3)])
    await make_product(factory, admin, c, fabric="Crepe", price=30000,
                       variants=[variant(f"p7c-plum-m-{RUN}", "M", "Plum", 2)])
    # Collections + occasion tags assigned directly (admin API has neither).
    async with factory() as session:
        products = {p.slug: p for p in (await session.execute(
            select(m.Product).where(m.Product.slug.in_([a, b, c])))).scalars()}
        collections = {col.slug: col for col in (await session.execute(
            select(m.Collection))).scalars()}
        tags = {t.name: t for t in (await session.execute(
            select(m.Tag).where(m.Tag.kind == "occasion"))).scalars()}
        session.add_all([
            m.CollectionProduct(collection_id=collections["tailoring-edit"].id,
                                product_id=products[a].id, position=0),
            m.CollectionProduct(collection_id=collections["runway-icons"].id,
                                product_id=products[b].id, position=0),
            m.ProductTag(product_id=products[a].id, tag_id=tags["evening"].id),
            m.ProductTag(product_id=products[c].id, tag_id=tags["evening"].id),
            m.ProductTag(product_id=products[b].id, tag_id=tags["business"].id),
        ])
        await session.commit()

    async with client_for(factory) as client:
        # category: names, slugs, case-insensitive, IN within facet
        assert {a, b, c} <= await slugs_for(client, category="Tailoring,Suits")
        got = await slugs_for(client, category="tailoring")
        assert a in got and c in got and b not in got
        assert a in await slugs_for(client, category="TAILORING")
        # AND across facets
        got = await slugs_for(client, category="Tailoring", gender="men")
        assert not ({a, b, c} & got)
        assert {a, b, c} <= await slugs_for(client, gender="women,men")
        # collection by name and by slug
        assert {a, b} <= await slugs_for(
            client, collection="The Tailoring Edit,Runway Icons")
        got = await slugs_for(client, collection="tailoring-edit")
        assert a in got and b not in got
        # fabric / occasion multi
        got = await slugs_for(client, fabric="Wool blend,Crepe")
        assert a in got and c in got and b not in got
        got = await slugs_for(client, occasion="evening")
        assert a in got and c in got and b not in got
        assert {a, b, c} <= await slugs_for(client, occasion="evening,business")
        # size+color must hold on the SAME variant row: A has M/Scarlet and
        # L/Midnight, so M+Midnight must not match, M,L+Midnight must.
        assert a not in await slugs_for(client, size="M", color="Midnight",
                                        category="Tailoring")
        assert a in await slugs_for(client, size="M,L", color="Midnight")
        assert a in await slugs_for(client, size="M", color="Scarlet,Midnight")
        # size+color+in_stock same row: B's M/Black has stock 0, L/Black 3.
        assert b not in await slugs_for(client, size="M", color="Black",
                                        in_stock="true")
        assert b in await slugs_for(client, size="L", color="Black",
                                    in_stock="true")
        assert b in await slugs_for(client, size="M,L", color="Black",
                                    in_stock="true")
        # invalid price range -> 422
        resp = await client.get("/api/v1/products", params={
            "min_price_minor": 5000, "max_price_minor": 100})
        assert resp.status_code == 422
        assert resp.json()["error"]["code"] == "invalid_price_range"


async def test_price_change_reflected_archived_excluded(factory):
    admin = await make_user(factory, "priceadmin", "admin")
    slug, sku = f"p7-price-{RUN}", f"p7price-{RUN}"
    await make_product(factory, admin, slug, price=11100,
                       variants=[variant(sku, stock=5)])
    async with client_for(factory) as client:
        resp = await client.get(f"/api/v1/products/{slug}")
        assert resp.json()["price_minor"] == 11100
    async with client_for(factory, admin) as client:
        resp = await client.patch(f"/api/v1/admin/products/{slug}",
                                  json={"price_minor": 22200})
        assert resp.status_code == 200, resp.text
    async with client_for(factory) as client:
        resp = await client.get(f"/api/v1/products/{slug}")
        assert resp.json()["price_minor"] == 22200  # detail reflects change
        resp = await client.get("/api/v1/products", params={"q": slug})
        items = [p for p in resp.json()["items"] if p["slug"] == slug]
        assert items and items[0]["price_minor"] == 22200  # list too
        assert (await client.get(
            f"/api/v1/products/no-such-{RUN}")).status_code == 404
    async with client_for(factory, admin) as client:
        resp = await client.delete(f"/api/v1/admin/products/{slug}")
        assert resp.status_code == 200
    async with client_for(factory) as client:
        assert (await client.get(f"/api/v1/products/{slug}")).status_code == 404
        assert slug not in await slugs_for(client, q=slug)
        assert (await client.get(
            f"/api/v1/variants/{sku}/stock")).status_code == 404


async def test_disabled_variant_hidden_public_admin_sees(factory):
    admin = await make_user(factory, "varadmin", "admin")
    slug = f"p7-var-{RUN}"
    active, inactive = f"p7var-on-{RUN}", f"p7var-off-{RUN}"
    await make_product(factory, admin, slug, variants=[
        variant(active, "M", "Scarlet", 5),
        variant(inactive, "L", "Plum", 5, is_active=False)])
    async with client_for(factory) as client:
        resp = await client.get(f"/api/v1/products/{slug}")
        assert [v["sku"] for v in resp.json()["variants"]] == [active]
        resp = await client.get("/api/v1/products", params={"q": slug})
        item = [p for p in resp.json()["items"] if p["slug"] == slug][0]
        assert [v["sku"] for v in item["variants"]] == [active]
        resp = await client.get("/api/v1/variants",
                                params={"product_slug": slug})
        assert [v["sku"] for v in resp.json()["items"]] == [active]
        assert (await client.get(
            f"/api/v1/variants/{inactive}/stock")).status_code == 404
        resp = await client.get(f"/api/v1/variants/{active}/stock")
        assert resp.status_code == 200 and resp.json()["in_stock"] is True
        # disabled variant cannot be added to a cart
        cart = (await client.post("/api/v1/carts")).json()
        resp = await client.post(
            f"/api/v1/carts/{cart['id']}/items",
            json={"sku": inactive, "quantity": 1},
            headers={"X-Guest-Cart-Token": cart["guest_token"]})
        assert resp.status_code == 422
        assert resp.json()["error"]["code"] == "variant_inactive"
    async with client_for(factory, admin) as client:
        resp = await client.get("/api/v1/admin/products",
                                params={"page_size": 100})
        item = [p for p in resp.json()["items"] if p["slug"] == slug][0]
        by_sku = {v["sku"]: v["is_active"] for v in item["variants"]}
        assert by_sku == {active: True, inactive: False}  # admin sees both


# --------------------------------------------------------------- 7.2 cart
async def test_cart_stock_cap_409(factory):
    admin = await make_user(factory, "stockadmin", "admin")
    sku = f"p7stock-{RUN}"
    await make_product(factory, admin, f"p7-stock-{RUN}",
                       variants=[variant(sku, stock=3)])
    async with client_for(factory) as client:
        cart = (await client.post("/api/v1/carts")).json()
        headers = {"X-Guest-Cart-Token": cart["guest_token"]}
        url = f"/api/v1/carts/{cart['id']}/items"
        resp = await client.post(url, json={"sku": sku, "quantity": 4},
                                 headers=headers)
        assert resp.status_code == 409, resp.text
        err = resp.json()["error"]
        assert err["code"] == "insufficient_stock"
        assert err["details"] == {"sku": sku, "stock_available": 3,
                                  "requested": 4}
        resp = await client.post(url, json={"sku": sku, "quantity": 2},
                                 headers=headers)
        assert resp.status_code == 201
        resp = await client.post(url, json={"sku": sku, "quantity": 2},
                                 headers=headers)
        assert resp.status_code == 409  # 2 in cart + 2 > stock 3
        assert resp.json()["error"]["details"]["requested"] == 4
        resp = await client.get(f"/api/v1/carts/{cart['id']}", headers=headers)
        assert resp.json()["items"][0]["quantity"] == 2  # unchanged
        resp = await client.patch(f"{url}/{sku}", json={"quantity": 3},
                                  headers=headers)
        assert resp.status_code == 200
        resp = await client.patch(f"{url}/{sku}", json={"quantity": 4},
                                  headers=headers)
        assert resp.status_code == 409
        assert resp.json()["error"]["details"] == {
            "sku": sku, "stock_available": 3, "requested": 4}


async def test_guest_merge_idempotent_and_adjustment(factory):
    admin = await make_user(factory, "mergeadmin", "admin")
    sku1, sku2 = f"p7merge1-{RUN}", f"p7merge2-{RUN}"
    await make_product(factory, admin, f"p7-merge-{RUN}", variants=[
        variant(sku1, "M", "Scarlet", 10), variant(sku2, "L", "Plum", 10)])
    user = await make_user(factory, "merger")
    other = await make_user(factory, "merger2")
    async with client_for(factory) as client:
        guest = (await client.post("/api/v1/carts")).json()
        headers = {"X-Guest-Cart-Token": guest["guest_token"]}
        for sku, qty in ((sku1, 2), (sku2, 1)):
            resp = await client.post(f"/api/v1/carts/{guest['id']}/items",
                                     json={"sku": sku, "quantity": qty},
                                     headers=headers)
            assert resp.status_code == 201, resp.text
    payload = {"guest_cart_id": guest["id"], "guest_token": guest["guest_token"]}
    async with client_for(factory, user) as client:
        resp = await client.post("/api/v1/carts/merge", json=payload)
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["already_merged"] is False and body["adjustments"] == []
        assert {i["sku"]: i["quantity"] for i in body["items"]} == {
            sku1: 2, sku2: 1}
        # repeat merge: exact no-op
        resp = await client.post("/api/v1/carts/merge", json=payload)
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["already_merged"] is True and body["adjustments"] == []
        assert len(body["items"]) == 2
        assert {i["sku"]: i["quantity"] for i in body["items"]} == {
            sku1: 2, sku2: 1}
    # a different user cannot replay someone else's merged guest cart
    async with client_for(factory, other) as client:
        resp = await client.post("/api/v1/carts/merge", json=payload)
        assert resp.status_code == 404
    # stock adjustment is reported on first merge
    async with client_for(factory) as client:
        guest2 = (await client.post("/api/v1/carts")).json()
        headers = {"X-Guest-Cart-Token": guest2["guest_token"]}
        resp = await client.post(f"/api/v1/carts/{guest2['id']}/items",
                                 json={"sku": sku1, "quantity": 3},
                                 headers=headers)
        assert resp.status_code == 201
    await set_stock(factory, sku1, 2)  # stock drops before merge
    try:
        async with client_for(factory, other) as client:
            resp = await client.post("/api/v1/carts/merge", json={
                "guest_cart_id": guest2["id"],
                "guest_token": guest2["guest_token"]})
            assert resp.status_code == 200, resp.text
            body = resp.json()
            assert body["already_merged"] is False
            assert body["adjustments"] == [
                {"sku": sku1, "wanted": 3, "kept": 2}]
            assert {i["sku"]: i["quantity"] for i in body["items"]} == {sku1: 2}
    finally:
        await set_stock(factory, sku1, 10)


# ------------------------------------------------- isolation + saved looks
async def test_customer_isolation(factory):
    admin = await make_user(factory, "isoadmin", "admin")
    sku = f"p7iso-{RUN}"
    await make_product(factory, admin, f"p7-iso-{RUN}",
                       variants=[variant(sku, stock=5)])
    alice = await make_user(factory, "alice7")
    bob = await make_user(factory, "bob7")
    async with client_for(factory, alice) as client:
        resp = await client.post("/api/v1/me/addresses", json=ADDRESS)
        assert resp.status_code == 201, resp.text
        address_id = resp.json()["id"]
        assert (await client.post("/api/v1/me/wishlist", json={
            "product_slug": "sculpted-blazer"})).status_code == 201
        resp = await client.post("/api/v1/me/saved-looks", json={
            "title": "Alice look", "items": [{"sku": sku, "quantity": 1}]})
        assert resp.status_code == 201, resp.text
        look = resp.json()
        assert look["currency"] == "USD" and look["created_at"]
        assert look["items"][0]["sku"] == sku
        cart = (await client.post("/api/v1/carts")).json()
        await client.post(f"/api/v1/carts/{cart['id']}/items",
                          json={"sku": sku, "quantity": 1})
        resp = await client.post("/api/v1/checkout", json={
            "cart_id": cart["id"], "email": "alice7@example.com",
            "address": ADDRESS, "payment_method": "cod"},
            headers={"Idempotency-Key": f"p7-iso-{RUN}"})
        assert resp.status_code == 201, resp.text
        order_id = resp.json()["id"]
        # typed profile/preferences shapes
        profile = (await client.get("/api/v1/me")).json()
        assert profile["email"].startswith("p7-alice7-")
        prefs = (await client.get("/api/v1/me/preferences")).json()
        assert prefs["personalization_enabled"] is True
    async with client_for(factory, bob) as client:
        assert (await client.get("/api/v1/me/addresses")).json() == []
        assert (await client.get("/api/v1/me/wishlist")).json() == []
        assert (await client.get("/api/v1/me/saved-looks")).json() == []
        assert (await client.patch(f"/api/v1/me/addresses/{address_id}",
                                   json=ADDRESS)).status_code == 404
        assert (await client.delete(
            f"/api/v1/me/addresses/{address_id}")).status_code == 404
        assert (await client.delete(
            f"/api/v1/me/saved-looks/{look['id']}")).status_code == 404
        assert (await client.post(
            f"/api/v1/me/saved-looks/{look['id']}/revalidate")).status_code == 404
        assert (await client.post(
            f"/api/v1/me/saved-looks/{look['id']}/add-to-cart",
            json={"confirm_partial": True})).status_code == 404
        assert (await client.get(
            f"/api/v1/me/orders/{order_id}")).status_code == 404
        orders = (await client.get("/api/v1/me/orders")).json()
        assert order_id not in {o["id"] for o in orders["items"]}


async def test_saved_outfit_revalidate_partial_add_to_cart(factory):
    admin = await make_user(factory, "lookadmin", "admin")
    sku_i, sku_j, sku_k = f"p7look-i-{RUN}", f"p7look-j-{RUN}", f"p7look-k-{RUN}"
    await make_product(factory, admin, f"p7-look-{RUN}", variants=[
        variant(sku_i, "M", "Scarlet", 5, price_minor=10000),
        variant(sku_j, "L", "Plum", 5, price_minor=20000),
        variant(sku_k, "S", "Midnight", 5, price_minor=30000)])
    user = await make_user(factory, "looker")
    async with client_for(factory, user) as client:
        resp = await client.post("/api/v1/me/saved-looks", json={
            "title": "Partial look", "items": [
                {"sku": sku_i, "quantity": 2}, {"sku": sku_j, "quantity": 1},
                {"sku": sku_k, "quantity": 1}]})
        assert resp.status_code == 201, resp.text
        look_id = resp.json()["id"]
        assert resp.json()["total_minor_snapshot"] == 70000
    # j gets disabled, k sells out after saving
    async with client_for(factory, admin) as client:
        resp = await client.patch(f"/api/v1/admin/variants/{sku_j}",
                                  json={"is_active": False})
        assert resp.status_code == 200, resp.text
    await set_stock(factory, sku_k, 0)
    async with client_for(factory, user) as client:
        resp = await client.post(f"/api/v1/me/saved-looks/{look_id}/revalidate")
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["saved_look_id"] == look_id and body["currency"] == "USD"
        assert body["partial"] is True
        assert body["total_minor"] == 20000  # available items only
        assert body["total_minor_snapshot"] == 70000
        by_sku = {i["sku"]: i for i in body["items"]}
        assert by_sku[sku_i]["available"] is True
        assert by_sku[sku_i]["reason"] is None
        assert by_sku[sku_i]["unit_price_minor"] == 10000
        assert by_sku[sku_i]["stock_available"] == 5
        assert by_sku[sku_i]["quantity"] == 2
        assert by_sku[sku_j]["available"] is False
        assert by_sku[sku_j]["reason"] == "variant_inactive"
        assert by_sku[sku_k]["available"] is False
        assert by_sku[sku_k]["reason"] == "insufficient_stock"
        assert by_sku[sku_k]["stock_available"] == 0
        # without confirmation: 409 + revalidation, cart unchanged (empty)
        resp = await client.post(
            f"/api/v1/me/saved-looks/{look_id}/add-to-cart", json={})
        assert resp.status_code == 409, resp.text
        err = resp.json()["error"]
        assert err["code"] == "partial_outfit_confirmation_required"
        assert err["details"]["revalidation"]["partial"] is True
        cart = (await client.post("/api/v1/carts")).json()
        assert cart["items"] == []
        # existing cart quantity counts against the stock cap
        resp = await client.post(f"/api/v1/carts/{cart['id']}/items",
                                 json={"sku": sku_i, "quantity": 4})
        assert resp.status_code == 201, resp.text
        resp = await client.post(
            f"/api/v1/me/saved-looks/{look_id}/add-to-cart",
            json={"confirm_partial": True})
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["added"] == [sku_i]
        assert set(body["skipped"]) == {sku_j, sku_k}
        assert body["adjustments"] == [
            {"sku": sku_i, "wanted": 6, "kept": 5}]  # 4 in cart + 2 saved > 5
        assert {i["sku"]: i["quantity"]
                for i in body["cart"]["items"]} == {sku_i: 5}
        assert body["revalidation"]["partial"] is True


# ---------------------------------------------------------------- OpenAPI
async def test_openapi_typed_response_schemas(factory):
    async with client_for(factory) as client:
        spec = (await client.get("/openapi.json")).json()

    def ref(path, method="get"):
        schema = spec["paths"][path][method]["responses"]["200"][
            "content"]["application/json"]["schema"]
        if schema.get("type") == "array":
            return "list[" + schema["items"]["$ref"].rsplit("/", 1)[-1] + "]"
        return schema["$ref"].rsplit("/", 1)[-1]

    assert ref("/api/v1/products") == "ProductPage"
    assert ref("/api/v1/search") == "ProductPage"
    assert ref("/api/v1/products/{slug}") == "ProductOut"
    assert ref("/api/v1/categories") == "list[CategoryOut]"
    assert ref("/api/v1/collections") == "list[CollectionOut]"
    assert ref("/api/v1/collections/{slug}") == "CollectionOut"
    assert ref("/api/v1/variants") == "VariantPage"
    assert ref("/api/v1/variants/{sku}/stock") == "VariantStockOut"
    assert ref("/api/v1/me") == "ProfileOut"
    assert ref("/api/v1/me", "patch") == "ProfileOut"
    assert ref("/api/v1/me/addresses") == "list[AddressOut]"
    assert ref("/api/v1/me/preferences") == "PreferencesOut"
    assert ref("/api/v1/me/preferences", "put") == "PreferencesOut"
    assert ref("/api/v1/me/wishlist") == "list[ProductOut]"
    assert ref("/api/v1/me/saved-looks") == "list[SavedLookOut]"
    assert ref("/api/v1/me/saved-looks/{outfit_id}/revalidate",
               "post") == "SavedLookRevalidateOut"
    assert ref("/api/v1/me/saved-looks/{outfit_id}/add-to-cart",
               "post") == "SavedLookAddToCartOut"
    assert ref("/api/v1/carts/{cart_id}") == "CartOut"
    assert ref("/api/v1/carts/{cart_id}/items/{sku}", "patch") == "CartOut"
    assert ref("/api/v1/carts/{cart_id}/items/{sku}", "delete") == "CartOut"
    assert ref("/api/v1/carts/{cart_id}/coupon", "post") == "CartOut"
    assert ref("/api/v1/carts/merge", "post") == "CartMergeOut"
    # 201 routes
    schema = spec["paths"]["/api/v1/carts"]["post"]["responses"]["201"][
        "content"]["application/json"]["schema"]
    assert schema["$ref"].endswith("/CartOut")
    schema = spec["paths"]["/api/v1/me/saved-looks"]["post"]["responses"][
        "201"]["content"]["application/json"]["schema"]
    assert schema["$ref"].endswith("/SavedLookOut")

    schemas = spec["components"]["schemas"]
    assert {"provider", "public_id", "version", "width", "height",
            "format"} <= set(schemas["ImageOut"]["properties"])
    assert {"items", "totals", "guest_token", "expires_at"} <= set(
        schemas["CartOut"]["properties"])
    assert {"sku", "stock_available", "is_active", "product_status"} <= set(
        schemas["CartLineOut"]["properties"])
    assert {"currency", "created_at", "total_minor_snapshot"} <= set(
        schemas["SavedLookOut"]["properties"])
    assert "personalization_enabled" in schemas["PreferencesOut"]["properties"]
    assert {"adjustments", "already_merged"} <= set(
        schemas["CartMergeOut"]["properties"])
    assert {"items", "total_minor", "total_minor_snapshot", "partial"} <= set(
        schemas["SavedLookRevalidateOut"]["properties"])
