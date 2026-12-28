"""Phase 4 auth tests — pytest + HTTPX against isolated disposable PostgreSQL.

Real Argon2id hashing, real EdDSA assertions (test keypair), mail captured
in the app outbox (MAIL_BACKEND=capture; no real email is ever sent).
Google is exercised through the internal exchange endpoint with mocked
provider-validated claims — live Google sign-in needs real OAuth
credentials and is labelled pending in docs/auth.md.
"""
import re
import uuid
from datetime import timedelta

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from sqlalchemy import select, update

from app import auth as a
from app import models as m
from app.config import Settings
from app.db import make_session_factory
from app.main import create_app
from app.seed import seed_catalog
from tests.conftest import get_test_url

RUN = uuid.uuid4().hex[:8]
SERVICE_SECRET = "test-service-secret-not-real"
ADDRESS = {"recipient_name": "Test Buyer", "line1": "1 Demo Street",
           "city": "Mardan", "postal_code": "23200", "country": "Pakistan"}

_key = Ed25519PrivateKey.generate()
PRIVATE_PEM = _key.private_bytes(
    serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
    serialization.NoEncryption()).decode()
PUBLIC_PEM = _key.public_key().public_bytes(
    serialization.Encoding.PEM,
    serialization.PublicFormat.SubjectPublicKeyInfo).decode()
_other_key = Ed25519PrivateKey.generate()
OTHER_PRIVATE_PEM = _other_key.private_bytes(
    serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
    serialization.NoEncryption()).decode()

SETTINGS = Settings(
    APP_ORIGIN="http://localhost:3000",
    ASSERTION_PUBLIC_KEY=PUBLIC_PEM,
    ASSERTION_ISSUER="velune-next",
    ASSERTION_AUDIENCE="velune-api",
    SERVICE_AUTH_SECRET=SERVICE_SECRET,
    MAIL_BACKEND="capture",
)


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


def make_client(factory):
    app = create_app(session_factory=factory, settings=SETTINGS)
    client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                               base_url="http://test")
    return app, client


def svc(scope: str) -> dict:
    return {"x-velune-service-auth": SERVICE_SECRET,
            "x-velune-service-scope": scope,
            "x-velune-client-ip": "203.0.113.10"}


def assertion(user_id: str, session_id: str, *, key=PRIVATE_PEM,
              expires_in: int = 60, issuer="velune-next",
              audience="velune-api") -> dict:
    now = a.now()
    token = jwt.encode(
        {"iss": issuer, "aud": audience, "sub": user_id, "sid": session_id,
         "iat": now, "exp": now + timedelta(seconds=expires_in),
         "jti": uuid.uuid4().hex},
        key, algorithm="EdDSA")
    return {"Authorization": f"Bearer {token}"}


def mail_token(app, to: str, path: str) -> str:
    for message in reversed(app.state.mail_outbox):
        if message["to"] == to and path in message["text"]:
            return re.search(r"token=([^\s]+)", message["text"]).group(1)
    raise AssertionError(f"no captured mail for {to} {path}: {app.state.mail_outbox}")


async def register_and_verify(app, client, name: str,
                              password: str = "VeluneTest123") -> str:
    email = f"{name}-{RUN}@example.com"
    resp = await client.post("/api/v1/internal/auth/register", headers=svc("register"),
                             json={"display_name": name.title(), "email": email,
                                   "password": password})
    assert resp.status_code == 202, resp.text
    token = mail_token(app, email, "/account/verify")
    resp = await client.post("/api/v1/internal/auth/verify-email",
                             headers=svc("verify-email"), json={"token": token})
    assert resp.status_code == 200, resp.text
    return email


async def login(client, email: str, password: str = "VeluneTest123") -> dict:
    resp = await client.post("/api/v1/internal/auth/verify-credentials",
                             headers=svc("verify-credentials"),
                             json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()


# ------------------------------------------------------------- registration
async def test_register_verify_login_and_guards(factory):
    app, client = make_client(factory)
    async with client:
        email = f"reg-{RUN}@example.com"
        # role injection is rejected outright
        resp = await client.post("/api/v1/internal/auth/register", headers=svc("register"),
                                 json={"display_name": "Reg", "email": email,
                                       "password": "VeluneTest123", "role": "admin"})
        assert resp.status_code == 422
        # weak password rejected
        resp = await client.post("/api/v1/internal/auth/register", headers=svc("register"),
                                 json={"display_name": "Reg", "email": email,
                                       "password": "short1"})
        assert resp.status_code == 422
        assert resp.json()["error"]["code"] == "weak_password"
        # service auth is mandatory and scope-checked
        resp = await client.post("/api/v1/internal/auth/register",
                                 json={"display_name": "Reg", "email": email,
                                       "password": "VeluneTest123"})
        assert resp.status_code == 401
        resp = await client.post("/api/v1/internal/auth/register", headers=svc("google"),
                                 json={"display_name": "Reg", "email": email,
                                       "password": "VeluneTest123"})
        assert resp.status_code == 401  # wrong scope

        resp = await client.post("/api/v1/internal/auth/register", headers=svc("register"),
                                 json={"display_name": "Reg User",
                                       "email": f"  {email.upper()} ",
                                       "password": "VeluneTest123"})
        assert resp.status_code == 202, resp.text
        # duplicate registration: same generic response, no discovery
        resp = await client.post("/api/v1/internal/auth/register", headers=svc("register"),
                                 json={"display_name": "Reg User", "email": email,
                                       "password": "OtherPass123"})
        assert resp.status_code == 202
        # unverified login is blocked (after correct password)
        resp = await client.post("/api/v1/internal/auth/verify-credentials",
                                 headers=svc("verify-credentials"),
                                 json={"email": email, "password": "VeluneTest123"})
        assert resp.status_code == 403
        assert resp.json()["error"]["code"] == "email_not_verified"
        # bad credentials + unknown email look identical
        for bad_email, bad_pw in ((email, "WrongPass123"),
                                  (f"ghost-{RUN}@example.com", "VeluneTest123")):
            resp = await client.post("/api/v1/internal/auth/verify-credentials",
                                     headers=svc("verify-credentials"),
                                     json={"email": bad_email, "password": bad_pw})
            assert resp.status_code == 401
            assert resp.json()["error"]["code"] == "invalid_credentials"

        token = mail_token(app, email, "/account/verify")
        resp = await client.post("/api/v1/internal/auth/verify-email",
                                 headers=svc("verify-email"), json={"token": token})
        assert resp.status_code == 200
        # token is single-use
        resp = await client.post("/api/v1/internal/auth/verify-email",
                                 headers=svc("verify-email"), json={"token": token})
        assert resp.status_code == 422

        session = await login(client, email)
        assert session["user"]["roles"] == ["customer"]
        assert "password_hash" not in str(session)
        headers = assertion(session["user"]["id"], session["session_id"])
        resp = await client.get("/api/v1/me", headers=headers)
        assert resp.status_code == 200 and resp.json()["email"] == email
        # customer cannot reach admin (escalation denied)
        resp = await client.get("/api/v1/admin/products", headers=headers)
        assert resp.status_code == 403
        # direct API call without assertion, and browser identity headers
        assert (await client.get("/api/v1/me")).status_code == 401
        resp = await client.get("/api/v1/me", headers={
            **headers, "x-user-id": session["user"]["id"], "x-role": "admin"})
        assert resp.status_code == 401


async def test_forged_expired_assertions_and_logout_revocation(factory):
    app, client = make_client(factory)
    async with client:
        email = await register_and_verify(app, client, "forge")
        session = await login(client, email)
        uid, sid = session["user"]["id"], session["session_id"]
        # forged signature (different key)
        resp = await client.get("/api/v1/me",
                                headers=assertion(uid, sid, key=OTHER_PRIVATE_PEM))
        assert resp.status_code == 401
        # expired assertion
        resp = await client.get("/api/v1/me",
                                headers=assertion(uid, sid, expires_in=-10))
        assert resp.status_code == 401
        # wrong issuer / audience
        resp = await client.get("/api/v1/me",
                                headers=assertion(uid, sid, issuer="evil"))
        assert resp.status_code == 401
        resp = await client.get("/api/v1/me",
                                headers=assertion(uid, sid, audience="other"))
        assert resp.status_code == 401
        # valid, then logout revokes the server session immediately
        headers = assertion(uid, sid)
        assert (await client.get("/api/v1/me", headers=headers)).status_code == 200
        resp = await client.post("/api/v1/me/logout", headers=headers)
        assert resp.status_code == 200
        assert (await client.get("/api/v1/me", headers=headers)).status_code == 401


async def test_password_reset_expiry_reuse_and_session_revocation(factory):
    app, client = make_client(factory)
    async with client:
        email = await register_and_verify(app, client, "reset")
        session = await login(client, email)
        headers = assertion(session["user"]["id"], session["session_id"])
        # generic response for unknown email too
        for target in (email, f"ghost2-{RUN}@example.com"):
            resp = await client.post("/api/v1/internal/auth/forgot-password",
                                     headers=svc("forgot-password"),
                                     json={"email": target})
            assert resp.status_code == 202
        token = mail_token(app, email, "/account/reset")
        # expire the token in the DB: reset must fail
        async with factory() as db:
            await db.execute(update(m.AuthToken)
                             .where(m.AuthToken.token_hash == a.hash_token(token))
                             .values(expires_at=a.now() - timedelta(minutes=1)))
            await db.commit()
        resp = await client.post("/api/v1/internal/auth/reset-password",
                                 headers=svc("reset-password"),
                                 json={"token": token, "new_password": "NewVelune123"})
        assert resp.status_code == 422
        # fresh token works, revokes existing sessions, cannot be reused
        await client.post("/api/v1/internal/auth/forgot-password",
                          headers=svc("forgot-password"), json={"email": email})
        token = mail_token(app, email, "/account/reset")
        resp = await client.post("/api/v1/internal/auth/reset-password",
                                 headers=svc("reset-password"),
                                 json={"token": token, "new_password": "NewVelune123"})
        assert resp.status_code == 200, resp.text
        assert (await client.get("/api/v1/me", headers=headers)).status_code == 401
        resp = await client.post("/api/v1/internal/auth/reset-password",
                                 headers=svc("reset-password"),
                                 json={"token": token, "new_password": "NewVelune123"})
        assert resp.status_code == 422  # reuse rejected
        await login(client, email, "NewVelune123")


async def test_change_password_revokes_sessions(factory):
    app, client = make_client(factory)
    async with client:
        email = await register_and_verify(app, client, "changer")
        session = await login(client, email)
        headers = assertion(session["user"]["id"], session["session_id"])
        resp = await client.post("/api/v1/me/password", headers=headers, json={
            "current_password": "WrongPass123", "new_password": "Changed123"})
        assert resp.status_code == 401
        resp = await client.post("/api/v1/me/password", headers=headers, json={
            "current_password": "VeluneTest123", "new_password": "Changed123"})
        assert resp.status_code == 200
        assert (await client.get("/api/v1/me", headers=headers)).status_code == 401
        await login(client, email, "Changed123")


async def test_google_exchange_conflict_and_explicit_link(factory):
    app, client = make_client(factory)
    async with client:
        # brand-new Google user is created verified, customer role
        g_email = f"google-{RUN}@example.com"
        resp = await client.post("/api/v1/internal/auth/google", headers=svc("google"),
                                 json={"subject": f"sub-{RUN}-1", "email": g_email,
                                       "email_verified": True,
                                       "display_name": "Google User"})
        assert resp.status_code == 200, resp.text
        assert resp.json()["user"]["roles"] == ["customer"]
        # unverified Google email rejected
        resp = await client.post("/api/v1/internal/auth/google", headers=svc("google"),
                                 json={"subject": f"sub-{RUN}-2",
                                       "email": f"g2-{RUN}@example.com",
                                       "email_verified": False, "display_name": "G"})
        assert resp.status_code == 403
        # existing password account + same Google email: NO auto-link
        email = await register_and_verify(app, client, "linker")
        resp = await client.post("/api/v1/internal/auth/google", headers=svc("google"),
                                 json={"subject": f"sub-{RUN}-3", "email": email,
                                       "email_verified": True,
                                       "display_name": "Linker"})
        assert resp.status_code == 409
        assert resp.json()["error"]["code"] == "google_link_required"
        # explicit linking needs the live session + fresh password
        session = await login(client, email)
        payload = {"subject": f"sub-{RUN}-3", "email": email,
                   "email_verified": True, "display_name": "Linker",
                   "user_id": session["user"]["id"],
                   "session_id": session["session_id"],
                   "current_password": "WrongPass123"}
        resp = await client.post("/api/v1/internal/auth/google/link",
                                 headers=svc("google"), json=payload)
        assert resp.status_code == 401
        payload["current_password"] = "VeluneTest123"
        resp = await client.post("/api/v1/internal/auth/google/link",
                                 headers=svc("google"), json=payload)
        assert resp.status_code == 200, resp.text
        # now Google sign-in resolves to the same canonical user
        resp = await client.post("/api/v1/internal/auth/google", headers=svc("google"),
                                 json={"subject": f"sub-{RUN}-3", "email": email,
                                       "email_verified": True,
                                       "display_name": "Linker"})
        assert resp.status_code == 200
        assert resp.json()["user"]["id"] == session["user"]["id"]


async def test_session_idle_and_absolute_expiry(factory):
    app, client = make_client(factory)
    async with client:
        email = await register_and_verify(app, client, "expiry")
        session = await login(client, email)
        headers = assertion(session["user"]["id"], session["session_id"])
        async with factory() as db:
            await db.execute(update(m.UserSession)
                             .where(m.UserSession.id == uuid.UUID(session["session_id"]))
                             .values(last_seen_at=a.now() - timedelta(hours=25)))
            await db.commit()
        assert (await client.get("/api/v1/me", headers=headers)).status_code == 401
        session = await login(client, email)
        headers = assertion(session["user"]["id"], session["session_id"])
        async with factory() as db:
            await db.execute(update(m.UserSession)
                             .where(m.UserSession.id == uuid.UUID(session["session_id"]))
                             .values(expires_at=a.now() - timedelta(minutes=1)))
            await db.commit()
        assert (await client.get("/api/v1/me", headers=headers)).status_code == 401


async def _make_admin(factory, app, client, name: str) -> dict:
    email = await register_and_verify(app, client, name)
    async with factory() as db:
        user = (await db.execute(
            select(m.User).where(m.User.email == email))).scalar_one()
        await a.ensure_role(db, user, "admin")
        await db.commit()
    return await login(client, email)


async def test_disabled_admin_loses_access_immediately(factory):
    app, client = make_client(factory)
    async with client:
        admin1 = await _make_admin(factory, app, client, "adminone")
        admin2 = await _make_admin(factory, app, client, "admintwo")
        h1 = assertion(admin1["user"]["id"], admin1["session_id"])
        h2 = assertion(admin2["user"]["id"], admin2["session_id"])
        assert (await client.get("/api/v1/admin/products", headers=h1)).status_code == 200
        # cannot disable yourself
        resp = await client.patch(
            f"/api/v1/admin/customers/{admin2['user']['id']}/status",
            headers=h2, json={"status": "disabled"})
        assert resp.status_code == 409
        resp = await client.patch(
            f"/api/v1/admin/customers/{admin1['user']['id']}/status",
            headers=h2, json={"status": "disabled"})
        assert resp.status_code == 200, resp.text
        # previously issued session is dead right away
        assert (await client.get("/api/v1/admin/products", headers=h1)).status_code == 401
        assert (await client.get("/api/v1/me", headers=h1)).status_code == 401


async def test_auth_rate_limit(factory):
    app, client = make_client(factory)
    app.state.rate_limiter.limits["forgot-password"] = (2, 3600)
    async with client:
        for _ in range(2):
            resp = await client.post("/api/v1/internal/auth/forgot-password",
                                     headers=svc("forgot-password"),
                                     json={"email": f"rl-{RUN}@example.com"})
            assert resp.status_code == 202
        resp = await client.post("/api/v1/internal/auth/forgot-password",
                                 headers=svc("forgot-password"),
                                 json={"email": f"rl-{RUN}@example.com"})
        assert resp.status_code == 429
        assert resp.json()["error"]["code"] == "rate_limited"


async def test_e2e_guest_to_order_to_logout(factory):
    """Guest adds item -> registers -> verifies -> signs in -> cart kept ->
    simulated checkout -> sees order -> other customer cannot -> logout ->
    private pages denied."""
    app, client = make_client(factory)
    async with client:
        products = (await client.get("/api/v1/products",
                                     params={"page_size": 1})).json()["items"]
        sku = next(v["sku"] for v in products[0]["variants"]
                   if v["stock_available"] > 0)
        cart = (await client.post("/api/v1/carts")).json()
        guest_headers = {"X-Guest-Cart-Token": cart["guest_token"]}
        resp = await client.post(f"/api/v1/carts/{cart['id']}/items",
                                 json={"sku": sku, "quantity": 1},
                                 headers=guest_headers)
        assert resp.status_code == 201, resp.text

        email = await register_and_verify(app, client, "shopper")
        session = await login(client, email)
        headers = assertion(session["user"]["id"], session["session_id"])
        resp = await client.post("/api/v1/carts/merge", headers=headers, json={
            "guest_cart_id": cart["id"], "guest_token": cart["guest_token"]})
        assert resp.status_code == 200, resp.text
        merged = resp.json()
        assert [i["sku"] for i in merged["items"]] == [sku]  # cart kept
        assert merged["adjustments"] == []

        resp = await client.post("/api/v1/checkout", headers={
            **headers, "Idempotency-Key": f"e2e-{RUN}"}, json={
            "cart_id": merged["id"], "email": email, "address": ADDRESS,
            "shipping_method": "standard", "payment_method": "cod",
            "currency": "USD"})
        assert resp.status_code == 201, resp.text
        order = resp.json()
        assert order["payment"]["is_simulated"] is True
        resp = await client.post(f"/api/v1/orders/{order['id']}/payments/simulate",
                                 headers=headers, json={"outcome": "cod"})
        assert resp.status_code == 200
        resp = await client.get("/api/v1/me/orders", headers=headers)
        assert [o["id"] for o in resp.json()["items"]] == [order["id"]]

        # another customer cannot read it
        other_email = await register_and_verify(app, client, "other")
        other = await login(client, other_email)
        other_headers = assertion(other["user"]["id"], other["session_id"])
        resp = await client.get(f"/api/v1/me/orders/{order['id']}",
                                headers=other_headers)
        assert resp.status_code == 404

        # sign out -> private access gone
        resp = await client.post("/api/v1/me/logout", headers=headers)
        assert resp.status_code == 200
        assert (await client.get("/api/v1/me/orders",
                                 headers=headers)).status_code == 401
