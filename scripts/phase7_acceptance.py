#!/usr/bin/env python3
"""Phase 7.6 end-to-end acceptance journeys through the real Next.js
proxy (/api/store) + FastAPI + disposable PostgreSQL.

External providers are stubbed at their adapter boundaries by
configuration: mail capture, Gemini disabled (local planner), local
media adapter, simulated payments. No live provider is contacted.
Run via scripts/run-phase7-acceptance.sh which provisions an isolated
database and starts both servers. Exits non-zero on any failure and
prints one PASS/FAIL line per check (evidence for docs/phase-7-report.md).
"""
import os
import re
import sys
import time
import uuid

import httpx

BASE = os.environ.get("VELUNE_E2E_BASE", "http://localhost:3100")
CAPTURE = os.environ.get("VELUNE_E2E_CAPTURE", "/tmp/velune-e2e-mail.jsonl")
RUN = uuid.uuid4().hex[:8]
PASSWORD = "Password123"
ADDRESS = {"recipient_name": "Acceptance Buyer", "line1": "1 Demo Street",
           "city": "Mardan", "postal_code": "23200", "country": "Pakistan"}
RESULTS = []


def check(name, cond, extra=""):
    RESULTS.append((name, bool(cond)))
    print(("PASS" if cond else "FAIL"), name, str(extra)[:220], flush=True)
    if not cond:
        raise AssertionError(name)


def client():
    return httpx.Client(base_url=BASE, timeout=60, follow_redirects=False,
                        trust_env=False)


def register_verify_signin(email, name):
    c = client()
    r = c.post("/api/account/register", headers={"origin": BASE}, json={
        "display_name": name, "email": email, "password": PASSWORD})
    check(f"register {name}", r.status_code in (200, 201, 202), r.text)
    token = None
    for _ in range(40):
        try:
            text = open(CAPTURE).read()
        except FileNotFoundError:
            text = ""
        # The capture line for this recipient carries its verify link.
        for line in text.splitlines():
            if email in line:
                m = re.search(r"verify\?token=([A-Za-z0-9_\-\.]+)", line)
                if m:
                    token = m.group(1)
        if token:
            break
        time.sleep(0.5)
    check(f"verification mail captured {name}", bool(token))
    r = c.post("/api/account/verify-email", headers={"origin": BASE},
               json={"token": token})
    check(f"verify email {name}", r.status_code == 200, r.text)
    signin(c, email)
    return c


def signin(c, email):
    csrf = c.get("/api/auth/csrf").json()["csrfToken"]
    r = c.post("/api/auth/callback/credentials", headers={"origin": BASE},
               data={"csrfToken": csrf, "email": email,
                     "password": PASSWORD, "json": "true"})
    check(f"sign in {email.split('@')[0]}", r.status_code in (200, 302),
          r.status_code)
    r = c.get("/api/store/me")
    check("profile via proxy", r.status_code == 200 and r.json()["email"] == email)


def main():
    guest = client()
    # ---- Journey 1: guest searches, adds, registers, merges once ----
    r = guest.get("/api/store/products", params={"q": "blazer", "page_size": 5})
    check("J1 guest keyword search", r.status_code == 200 and r.json()["total"] > 0)
    r = guest.post("/api/store/ai/semantic-search", headers={"origin": BASE},
                   json={"query": "elegant burgundy outfit for evening",
                         "limit": 5})
    check("J1 guest semantic search (real MiniLM/pgvector)",
          r.status_code == 200 and len(r.json().get("results", [])) > 0,
          r.text[:160])
    blazer = guest.get("/api/store/products/sculpted-blazer").json()
    sku = next(v["sku"] for v in blazer["variants"] if v["stock_available"] > 0)
    cart = guest.post("/api/store/carts", json={},
                      headers={"origin": BASE}).json()
    gid, gtok = cart["id"], cart["guest_token"]
    gh = {"origin": BASE, "x-guest-cart-token": gtok}
    r = guest.post(f"/api/store/carts/{gid}/items", headers=gh,
                   json={"sku": sku, "quantity": 1})
    check("J1 guest adds product", r.status_code == 201, r.text)
    email_a = f"e2e-a-{RUN}@example.com"
    a = register_verify_signin(email_a, "Customer A")
    for i in range(3):
        r = a.post("/api/store/carts/merge", headers={"origin": BASE},
                   json={"guest_cart_id": gid, "guest_token": gtok})
        body = r.json()
        check(f"J1 merge #{i + 1} exactly one item qty 1",
              r.status_code == 200 and len(body["items"]) == 1
              and body["items"][0]["quantity"] == 1, r.text[:200])
        if i > 0:
            check("J1 repeat merge already_merged",
                  body.get("already_merged") is True)

    # ---- Admin fixture products: discounted, sold-out, last-unit ----
    email_admin = f"e2e-admin-{RUN}@example.com"
    admin = register_verify_signin(email_admin, "Admin")
    # Promotion happens out-of-band (SQL by the runner between phases is
    # not possible mid-script, so the runner pre-promotes via env hook:
    # see VELUNE_E2E_PROMOTE_FILE protocol in run-phase7-acceptance.sh).
    promote(email_admin)
    signin(admin, email_admin)
    r = admin.get("/api/store/admin/analytics/summary")
    check("admin analytics after promotion", r.status_code == 200, r.text[:160])
    check("analytics simulated vs real split",
          r.json()["real_revenue_minor"] == 0
          and r.json()["payments_simulated"] is True)
    fixtures = {}
    for label, price, stock in (("discount", 8000, 5), ("soldout", 9000, 0),
                                ("lastunit", 7000, 1)):
        slug = f"e2e-{label}-{RUN}"
        r = admin.post("/api/store/admin/products", headers={"origin": BASE},
                       json={"slug": slug, "name": f"E2E {label.title()}",
                             "category_slug": "tailoring", "gender": "women",
                             "price_minor": price,
                             "compare_at_price_minor": price + 2000,
                             "status": "published",
                             "variants": [{"sku": f"{slug}-m", "size": "M",
                                           "color": "Scarlet",
                                           "stock_on_hand": stock}]})
        check(f"admin creates {label} fixture", r.status_code == 201, r.text)
        fixtures[label] = slug
    r = admin.post("/api/store/admin/coupons", headers={"origin": BASE},
                   json={"code": f"E2E{RUN.upper()}", "percent_off": 10})
    check("admin creates coupon", r.status_code == 201, r.text)

    # ---- Journey 2: saved outfit, size change, coupon, checkout ----
    r = a.post("/api/store/me/saved-looks", headers={"origin": BASE}, json={
        "title": "E2E look", "source": "manual",
        "items": [{"sku": f"{fixtures['discount']}-m", "quantity": 1}]})
    check("J2 saved outfit", r.status_code == 201, r.text)
    look_id = r.json()["id"]
    r = a.post(f"/api/store/me/saved-looks/{look_id}/revalidate",
               headers={"origin": BASE}, json={})
    check("J2 outfit revalidates available",
          r.status_code == 200 and r.json()["partial"] is False, r.text)
    # Sold-out variant cannot be added.
    cart2 = a.post("/api/store/carts", json={}, headers={"origin": BASE}).json()
    r = a.post(f"/api/store/carts/{cart2['id']}/items",
               headers={"origin": BASE},
               json={"sku": f"{fixtures['soldout']}-m", "quantity": 1})
    check("J2 sold-out variant rejected", r.status_code == 409, r.text[:160])
    # Account cart is the merged cart (holds the blazer); clear it so the
    # checkout arithmetic below is exact.
    r = a.delete(f"/api/store/carts/{cart2['id']}/items/{sku}",
                 headers={"origin": BASE})
    check("J2 remove merged blazer before checkout",
          r.status_code == 200 and len(r.json()["items"]) == 0, r.text[:200])
    r = a.post(f"/api/store/carts/{cart2['id']}/items/bulk",
               headers={"origin": BASE},
               json={"items": [{"sku": f"{fixtures['discount']}-m",
                                "quantity": 1}]})
    check("J2 bulk add discounted piece", r.status_code == 201, r.text[:200])
    r = a.post(f"/api/store/carts/{cart2['id']}/coupon",
               headers={"origin": BASE}, json={"code": f"E2E{RUN.upper()}"})
    check("J2 coupon applies", r.status_code == 200
          and r.json()["totals"]["discount_minor"] == 800, r.text[:200])
    payload = {"cart_id": cart2["id"], "email": email_a, "address": ADDRESS,
               "shipping_method": "standard", "payment_method": "cod",
               "currency": "USD"}
    r = a.post("/api/store/checkout", headers={
        "origin": BASE, "Idempotency-Key": f"e2e-{RUN}"}, json=payload)
    check("J2 simulated COD checkout", r.status_code == 201, r.text[:200])
    order = r.json()
    check("J2 COD unpaid + simulated",
          order["payment"]["status"] == "pending"
          and order["payment"]["is_simulated"] is True)
    check("J2 total = 8000 - 800 + shipping",
          order["total_minor"] == 7200 + order["shipping_minor"],
          order["total_minor"])
    # Journey 5 (lost response): replay same key+payload = same order.
    r = a.post("/api/store/checkout", headers={
        "origin": BASE, "Idempotency-Key": f"e2e-{RUN}"}, json=payload)
    check("J5 lost-response replay returns same order",
          r.status_code in (200, 201) and r.json()["id"] == order["id"],
          r.text[:200])
    r = a.get(f"/api/store/orders/{order['id']}")
    check("J2 order reload", r.status_code == 200
          and r.json()["order_number"] == order["order_number"])
    prod = guest.get(f"/api/store/products/{fixtures['discount']}").json()
    check("J2 stock reserved after checkout",
          prod["variants"][0]["stock_available"] == 4,
          prod["variants"][0]["stock_available"])

    # Last-unit contention: two guests, one unit.
    racers = []
    for _ in range(2):
        g = client()
        c_ = g.post("/api/store/carts", json={},
                    headers={"origin": BASE}).json()
        h = {"origin": BASE, "x-guest-cart-token": c_["guest_token"]}
        g.post(f"/api/store/carts/{c_['id']}/items", headers=h,
               json={"sku": f"{fixtures['lastunit']}-m", "quantity": 1})
        racers.append((g, c_["id"], h))
    outcomes = []
    for i, (g, cid, h) in enumerate(racers):
        r = g.post("/api/store/checkout",
                   headers={**h, "Idempotency-Key": f"race-{RUN}-{i}"},
                   json={"cart_id": cid, "email": f"race{i}@example.com",
                         "address": ADDRESS, "shipping_method": "standard",
                         "payment_method": "cod", "currency": "USD"})
        outcomes.append(r.status_code)
    check("J2/J4 last unit: exactly one checkout wins",
          sorted(outcomes) == [201, 409], outcomes)

    # ---- Journey 3: admin edits + advances; customer sees it ----
    r = admin.patch(f"/api/store/admin/variants/{fixtures['discount']}-m",
                    headers={"origin": BASE}, json={"stock_on_hand": 10})
    check("J3 admin stock edit", r.status_code == 200, r.text[:160])
    prod = guest.get(f"/api/store/products/{fixtures['discount']}").json()
    check("J3 storefront sees new stock",
          prod["variants"][0]["stock_available"] == 9,
          prod["variants"][0]["stock_available"])
    for status in ("confirmed", "processing", "shipped"):
        r = admin.post(f"/api/store/admin/orders/{order['id']}/transition",
                       headers={"origin": BASE}, json={"status": status})
        check(f"J3 admin transition {status}", r.status_code == 200, r.text[:160])
    r = admin.post(f"/api/store/admin/orders/{order['id']}/transition",
                   headers={"origin": BASE}, json={"status": "shipped"})
    check("J5 duplicate transition is a no-op replay",
          r.status_code == 200, r.status_code)
    r = a.get(f"/api/store/orders/{order['id']}")
    body = r.json()
    check("J3 customer tracking shows shipped once",
          body["status"] == "shipped"
          and [h["to_status"] for h in body["tracking"]].count("shipped") == 1,
          body["tracking"])

    # ---- Journey 4: isolation + signed-out admin denial ----
    email_b = f"e2e-b-{RUN}@example.com"
    b = register_verify_signin(email_b, "Customer B")
    r = b.get(f"/api/store/orders/{order['id']}")
    check("J4 customer B cannot read A's order",
          r.status_code in (403, 404), r.status_code)
    r = b.get("/api/store/admin/orders")
    check("J4 customer denied admin", r.status_code == 403, r.status_code)
    anon = client()
    r = anon.get("/api/store/admin/orders")
    check("J4 signed-out denied admin", r.status_code == 401, r.status_code)
    r = anon.post("/api/store/admin/products", headers={"origin": BASE},
                  json={})
    check("J4 signed-out cannot create product",
          r.status_code == 401, r.status_code)

    # ---- Journey 5: provider failures degrade honestly ----
    r = a.post("/api/store/ai/stylist", headers={"origin": BASE}, json={
        "message": "elegant scarlet outfit up to $520"})
    check("J5 Gemini off -> labelled local stylist",
          r.status_code == 200 and r.json().get("mode") in ("local", "local_fallback"),
          r.text[:200])
    # Forged media finalize must fail and keep the original image.
    slug = fixtures["discount"]
    before = guest.get(f"/api/store/products/{slug}").json()["images"]
    r = admin.post(f"/api/store/admin/products/{slug}/media/intents",
                   headers={"origin": BASE},
json={"alt": "E2E forged upload"})
    if r.status_code in (200, 201):
        intent = r.json()
        intent_id = intent.get("id") or intent.get("intent_id")
        r = admin.post(
            f"/api/store/admin/products/{slug}/media/intents/{intent_id}/finalize",
            headers={"origin": BASE},
            json={"public_id": "forged", "version": 1, "signature": "bad"})
        check("J5 forged upload finalize rejected",
              r.status_code in (400, 403, 409, 422), r.status_code)
    else:
        check("J5 media intent endpoint reachable (validation error ok)",
              r.status_code in (400, 422), r.text[:160])
    after = guest.get(f"/api/store/products/{slug}").json()["images"]
    check("J5 original images preserved after failed upload",
          len(after) == len(before))
    # Email: order confirmation captured exactly once despite replay.
    text = open(CAPTURE).read() if os.path.exists(CAPTURE) else ""
    confirmations = [ln for ln in text.splitlines()
                     if order["order_number"] in ln and "confirm" in ln.lower()]
    check("J5 one confirmation email captured (outbox dedupe)",
          len(confirmations) == 1, len(confirmations))

    # Revoked admin loses access immediately (DB roles per request).
    revoke(email_admin)
    r = admin.get("/api/store/admin/orders")
    # Revocation also revokes sessions, so 401 (session dead) or 403
    # (role gone) both prove immediate denial.
    check("J4 revoked admin denied (401 session revoked or 403)",
          r.status_code in (401, 403), r.status_code)

    # ---- Journey 6: pages render (viewport emulation unavailable) ----
    for path in ("/", "/search", f"/products/{fixtures['discount']}",
                 "/checkout", "/admin", "/atelier", "/stylist", "/cart"):
        r = guest.get(path)
        check(f"J6 page {path} renders 200", r.status_code == 200,
              r.status_code)

    failed = [n for n, ok in RESULTS if not ok]
    print(f"\nACCEPTANCE {len(RESULTS) - len(failed)}/{len(RESULTS)} passed")
    return 1 if failed else 0


def _sql_hook(action, email):
    """Runner protocol: write request file, wait for done file. The
    runner applies promote/revoke via SQL against the disposable DB —
    the same effect as `python -m app.promote_admin <email> [--revoke]`."""
    req = os.environ.get("VELUNE_E2E_HOOK_REQ")
    done = os.environ.get("VELUNE_E2E_HOOK_DONE")
    if not req or not done:
        raise RuntimeError("E2E SQL hook env not set; use the runner script")
    if os.path.exists(done):
        os.remove(done)
    with open(req, "w") as fh:
        fh.write(f"{action} {email}\n")
    for _ in range(120):
        if os.path.exists(done):
            return
        time.sleep(0.5)
    raise RuntimeError(f"SQL hook timed out: {action}")


def promote(email):
    _sql_hook("promote", email)


def revoke(email):
    _sql_hook("revoke", email)


if __name__ == "__main__":
    sys.exit(main())
