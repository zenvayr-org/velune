import assert from "node:assert/strict";
import test from "node:test";
import { money } from "../lib/format.ts";
import {
  lookTotal,
  mockCollections,
  mockLooks,
  mockProducts,
  newArrivals,
  trendingProducts,
} from "../lib/mock-data.ts";

test("mock look totals $520 (240 + 160 + 120)", () => {
  for (const look of mockLooks) assert.equal(lookTotal(look), 520);
});

test("money formats whole dollars", () => {
  assert.equal(money(520), "$520");
  assert.equal(money(1200), "$1,200");
});

test("mock products carry variants, images and ratings", () => {
  assert.ok(mockProducts.length >= 11);
  const ids = new Set(mockProducts.map((p) => p.id));
  assert.equal(ids.size, mockProducts.length);
  for (const product of mockProducts) {
    assert.ok(product.variants.length >= 1);
    assert.ok(product.images[0].src.includes("res.cloudinary.com"));
    assert.ok(product.rating > 0);
    assert.ok(product.price > 0);
  }
});

test("homepage sections have data: collections, new, trending, men, women", () => {
  assert.ok(mockCollections.length >= 4);
  assert.ok(newArrivals.length >= 4);
  assert.ok(trendingProducts.length >= 4);
  assert.ok(mockProducts.some((p) => p.gender === "men"));
  assert.ok(mockProducts.some((p) => p.gender === "women"));
});

import {
  applyFilters,
  colourwayName,
  colourwayText,
  catalogFacets,
  EMPTY_FILTERS,
  parseFilters,
  serializeFilters,
} from "../lib/catalog.ts";

test("catalog has at least 30 unique products across pages", () => {
  assert.ok(mockProducts.length >= 30, `got ${mockProducts.length}`);
  assert.equal(new Set(mockProducts.map((p) => p.slug)).size, mockProducts.length);
  for (const category of ["Accessories", "Footwear", "Tailoring", "Suits"]) {
    assert.ok(mockProducts.some((p) => p.category === category), category);
  }
  assert.ok(mockProducts.filter((p) => p.isNew).length >= 8);
  assert.ok(mockProducts.filter((p) => p.isTrending).length >= 8);
  for (const product of mockProducts) {
    assert.ok(product.images.length >= 1);
    assert.ok(product.variants.every((v) => v.colorHex.startsWith("#")));
  }
});

test("filters: category, colour, size, price, stock, occasion", () => {
  const byCategory = applyFilters(mockProducts, { ...EMPTY_FILTERS, category: ["Footwear"] });
  assert.ok(byCategory.length >= 4 && byCategory.every((p) => p.category === "Footwear"));

  const byColor = applyFilters(mockProducts, { ...EMPTY_FILTERS, color: ["Plum"] });
  assert.ok(byColor.length >= 3);
  assert.ok(byColor.every((p) => p.variants.some((v) => v.color === "Plum")));

  const bySize = applyFilters(mockProducts, { ...EMPTY_FILTERS, size: ["UK 8"] });
  assert.ok(bySize.length >= 3 && bySize.every((p) => p.category === "Footwear"));

  const byPrice = applyFilters(mockProducts, { ...EMPTY_FILTERS, maxPrice: 149 });
  assert.ok(byPrice.length >= 3 && byPrice.every((p) => p.price <= 149));

  const inStock = applyFilters(mockProducts, { ...EMPTY_FILTERS, inStockOnly: true });
  assert.ok(inStock.length < mockProducts.length);
  assert.ok(inStock.every((p) => p.variants.some((v) => v.stock > 0)));

  const none = applyFilters(mockProducts, {
    ...EMPTY_FILTERS,
    category: ["Footwear"],
    fabric: ["Crepe"],
  });
  assert.equal(none.length, 0);
});

test("sorting and URL round-trip", () => {
  const asc = applyFilters(mockProducts, { ...EMPTY_FILTERS, sort: "price-asc" });
  assert.ok(asc[0].price <= asc[asc.length - 1].price);
  const newest = applyFilters(mockProducts, { ...EMPTY_FILTERS, sort: "newest" });
  assert.ok((newest[0].createdAt ?? "") >= (newest[newest.length - 1].createdAt ?? ""));

  const filters = {
    ...EMPTY_FILTERS,
    category: ["Tailoring"],
    color: ["Plum", "Scarlet"],
    maxPrice: 250,
    inStockOnly: true,
    sort: "price-asc",
  };
  const parsed = parseFilters(new URLSearchParams(serializeFilters(filters)));
  assert.deepEqual(parsed, filters);

  const facets = catalogFacets(mockProducts);
  assert.ok(facets.category.includes("Footwear"));
  assert.ok(facets.size.includes("UK 8"));
  assert.ok(facets.priceBounds[1] > facets.priceBounds[0]);
});

import { mergePersisted, persistedSlice, useVeluneStore } from "../store/useVeluneStore.ts";

test("bag/wishlist/saved looks persist; transient UI state does not", () => {
  const store = useVeluneStore.getState();
  store.addToBag("sculpted-blazer", "blazer-plum-m", 2);
  store.toggleWishlist("mini-tote");
  store.toggleSavedLook("plum");
  store.notify("Added to bag");
  const slice = persistedSlice(useVeluneStore.getState());
  assert.deepEqual(slice.bag, [
    { productId: "sculpted-blazer", variantId: "blazer-plum-m", quantity: 2 },
  ]);
  assert.deepEqual(slice.wishlist, ["mini-tote"]);
  assert.deepEqual(slice.savedLooks, ["plum"]);
  assert.equal("toasts" in slice, false);
  assert.equal("bagOpen" in slice, false);

  // Simulated reload: merge the persisted slice into a fresh state.
  const fresh = { ...useVeluneStore.getState(), bag: [], wishlist: [], savedLooks: [] };
  const restored = mergePersisted(JSON.parse(JSON.stringify(slice)), fresh);
  assert.equal(restored.bag[0].quantity, 2);
  assert.deepEqual(restored.wishlist, ["mini-tote"]);

  // Corrupt storage is sanitized, never trusted blindly.
  const sanitized = mergePersisted(
    { bag: [{ productId: 7 }, null, { productId: "a", variantId: "b", quantity: 1 }], wishlist: [1, "x"] },
    fresh,
  );
  assert.deepEqual(sanitized.bag, [{ productId: "a", variantId: "b", quantity: 1 }]);
  assert.deepEqual(sanitized.wishlist, ["x"]);
  assert.deepEqual(mergePersisted(undefined, fresh).bag, []);
});

test("quick-view title/description follow the selected colour", () => {
  const colors = ["Scarlet", "Plum"];
  assert.equal(colourwayName("Scarlet fluid trousers", "Plum", colors), "Plum fluid trousers");
  assert.equal(colourwayName("Scarlet fluid trousers", "Scarlet", colors), "Scarlet fluid trousers");
  assert.equal(colourwayName("Sculpted blazer", "Plum", colors), "Plum Sculpted blazer");
  assert.equal(
    colourwayText("Scarlet crepe trousers.", "Plum", colors),
    "Plum crepe trousers.",
  );
});

test("footwear uses generated full-shoe imagery in honest colours", () => {
  for (const product of mockProducts) {
    assert.ok(!/noir/i.test(product.name), product.name);
    for (const variant of product.variants) assert.notEqual(variant.color, "Noir");
  }
  const heels = mockProducts.filter((p) => p.category === "Footwear");
  assert.equal(heels.length, 4);
  for (const heel of heels) {
    assert.ok(heel.images[0].src.includes("velune/footwear-"), heel.name);
    assert.equal(heel.images[0].exactColour, true, heel.name);
    assert.ok(
      heel.name.toLowerCase().startsWith(heel.variants[0].color.toLowerCase()),
      heel.name,
    );
  }
  assert.ok(!mockProducts.some((p) => /overcoat/i.test(p.name) && p.gender === "men"));
});

import {
  colourCompatibility,
  completeTheLook,
  mockReviews,
  productBySlug,
  recommendedForYou,
  similarProducts,
} from "../lib/recommendations.ts";
import {
  EMPTY_PREFERENCES,
  MockStylistService,
  composeOutfit,
  parsePreferences,
} from "../lib/ai/stylist-service.ts";

test("product details: every slug resolves, unknown slug does not", () => {
  assert.equal(mockProducts.length, 36);
  for (const product of mockProducts) {
    assert.equal(productBySlug(mockProducts, product.slug)?.id, product.id);
  }
  assert.equal(productBySlug(mockProducts, "does-not-exist"), undefined);
});

test("recommendations: similar, complete the look, recommended", () => {
  const blazer = productBySlug(mockProducts, "sculpted-blazer");
  const similar = similarProducts(blazer, mockProducts, 4);
  assert.equal(similar.length, 4);
  assert.ok(similar.every((p) => p.id !== blazer.id));

  const complete = completeTheLook(blazer, mockProducts, 3, "Scarlet");
  assert.ok(complete.length >= 2);
  assert.ok(complete.every((p) => p.id !== blazer.id));
  assert.ok(complete.every((p) => p.variants.some((v) => v.stock > 0)));

  const recommended = recommendedForYou(mockProducts, 4, [blazer.id], ["Tailoring"]);
  assert.equal(recommended.length, 4);
  assert.ok(recommended.every((p) => p.id !== blazer.id));

  assert.ok(colourCompatibility("Scarlet").includes("Scarlet"));
  const reviews = mockReviews(blazer);
  assert.equal(reviews.length, 3);
  assert.ok(reviews.every((r) => r.rating >= 4 && r.rating <= 5));
});

test("stylist parses occasion, budget, colour, size and gender", () => {
  const prefs = parsePreferences(
    "A wedding outfit under $600 in plum, size M, for women",
    EMPTY_PREFERENCES,
  );
  assert.equal(prefs.occasion, "evening");
  assert.equal(prefs.budget, 600);
  assert.deepEqual(prefs.colours, ["Plum"]);
  assert.equal(prefs.size, "M");
  assert.equal(prefs.gender, "women");

  const men = parsePreferences("business look for men, midnight", EMPTY_PREFERENCES);
  assert.equal(men.occasion, "business");
  assert.equal(men.gender, "men");
  assert.deepEqual(men.colours, ["Midnight"]);
});

test("stylist composes in-stock outfits within budget", async () => {
  const outfit = composeOutfit(mockProducts, {
    colours: ["Scarlet"],
    occasion: "evening",
    budget: 700,
    gender: "women",
  });
  assert.ok(outfit.length >= 2);
  assert.ok(outfit.reduce((sum, p) => sum + p.price, 0) <= 700);
  assert.ok(outfit.every((p) => p.variants.some((v) => v.stock > 0)));
  assert.ok(outfit.every((p) => p.gender === "women" || p.gender === "unisex"));

  const service = new MockStylistService(mockProducts);
  const reply = await service.reply(
    "Evening look for men under $500",
    [],
    EMPTY_PREFERENCES,
  );
  assert.ok(reply.productIds.length >= 1);
  assert.ok(reply.total <= 500, `total ${reply.total}`);
  assert.equal(reply.preferences.gender, "men");
  assert.ok(reply.text.length > 20);
  assert.ok(reply.suggestions.length >= 2);
});

test("stylist handles very long messages and repeated outfit requests", async () => {
  const service = new MockStylistService(mockProducts);
  const long = ("I need an elegant scarlet evening outfit for a wedding, size M, under $700. " ).repeat(60);
  assert.ok(long.length > 4000);
  let prefs = EMPTY_PREFERENCES;
  for (let i = 0; i < 5; i += 1) {
    const reply = await service.reply(long, [], prefs);
    prefs = reply.preferences;
    assert.ok(reply.text.length > 0);
    assert.ok(reply.productIds.length >= 1);
    assert.ok(reply.total <= 700, `total ${reply.total}`);
  }
});

test("footwear hover alternate is the generated full-shoe image", () => {
  for (const heel of mockProducts.filter((p) => p.category === "Footwear")) {
    assert.equal(heel.images[1].src, heel.images[0].src, heel.name);
    assert.ok(heel.images[1].src.includes("velune/footwear-"), heel.name);
  }
});

test("saved outfits persist and dedupe", () => {
  const store = useVeluneStore.getState();
  const before = store.savedOutfits.length;
  store.saveOutfit({
    title: "Test outfit",
    productIds: ["sculpted-blazer", "mini-tote"],
    total: 360,
    source: "stylist",
  });
  store.saveOutfit({
    title: "Test outfit again",
    productIds: ["mini-tote", "sculpted-blazer"],
    total: 360,
    source: "stylist",
  });
  assert.equal(useVeluneStore.getState().savedOutfits.length, before + 1);
  const slice = persistedSlice(useVeluneStore.getState());
  assert.equal(slice.savedOutfits.length, before + 1);
  const restored = mergePersisted(
    JSON.parse(JSON.stringify(slice)),
    { ...useVeluneStore.getState(), savedOutfits: [] },
  );
  assert.equal(restored.savedOutfits.length, before + 1);
  assert.deepEqual(
    mergePersisted({ savedOutfits: [{ id: 3 }, null] }, useVeluneStore.getState())
      .savedOutfits,
    [],
  );
});

import {
  nearestColour, parseSearchQuery, searchProducts, validateImageFile, visualSearch,
} from "../lib/ai/search-service.ts";
import { recommendPersonalized } from "../lib/personalization.ts";
import {
  cartTotals, createDemoOrder, isValidDiscount, validateCheckout,
} from "../lib/cart.ts";

test("step 7: natural-language search parsing and matching", () => {
  const parsed = parseSearchQuery("Elegant burgundy outfit for evening under $600 for women");
  assert.deepEqual(parsed.colours, ["Burgundy"]);
  assert.ok(parsed.occasions.includes("evening"));
  assert.equal(parsed.maxPrice, 600);
  assert.equal(parsed.gender, "women");
  const results = searchProducts(mockProducts, parsed);
  assert.ok(results.length >= 2);
  assert.ok(results.every((r) => r.product.price <= 600));
  assert.ok(results[0].reasons.length >= 1);

  const heels = searchProducts(mockProducts, parseSearchQuery("scarlet heels"));
  assert.ok(heels.length >= 1 && heels[0].product.category === "Footwear");

  assert.equal(validateImageFile({ type: "image/png", size: 1000 }), null);
  assert.ok(validateImageFile({ type: "application/pdf", size: 1000 }));
  assert.ok(validateImageFile({ type: "image/png", size: 6 * 1024 * 1024 }));
  assert.equal(nearestColour([170, 20, 35]), "Scarlet");
  const visual = visualSearch(mockProducts, { fileName: "burgundy-blazer.jpg", dominantColour: "Burgundy" });
  assert.ok(visual.length >= 1);
});

test("step 8: personalized recommendations explain themselves", () => {
  const recs = recommendPersonalized(mockProducts, {
    viewedIds: ["sculpted-blazer"], wishlistIds: ["mini-tote"], bagIds: [],
  }, 6);
  assert.equal(recs.length, 6);
  assert.ok(recs.every((r) => r.reason.length > 3));
  assert.ok(!recs.some((r) => r.product.id === "mini-tote"));
  const cold = recommendPersonalized(mockProducts, { viewedIds: [], wishlistIds: [], bagIds: [] }, 4);
  assert.equal(cold.length, 4);
});

test("step 9: cart totals, discount, shipping, checkout validation, demo order", () => {
  const bag = [
    { productId: "sculpted-blazer", variantId: "blazer-scarlet-m", quantity: 1 },
    { productId: "wide-leg-trousers", variantId: "trousers-scarlet-m", quantity: 1 },
    { productId: "mini-tote", variantId: "tote-black-os", quantity: 1 },
  ];
  const plain = cartTotals(bag, mockProducts, "", "standard");
  assert.equal(plain.subtotal, 520);
  assert.equal(plain.shipping, 0); // free over $400
  assert.equal(plain.total, 520);
  const discounted = cartTotals(bag, mockProducts, "VELUNE10", "express");
  assert.equal(discounted.discount, 52);
  assert.equal(discounted.total, 468);
  assert.ok(isValidDiscount("velune10"));
  assert.ok(!isValidDiscount("NOPE"));
  const small = cartTotals([bag[2]], mockProducts, "", "express");
  assert.equal(small.shipping, 42);
  assert.equal(small.total, 162);

  const form = {
    name: "Demo Customer", email: "demo@example.com", phone: "03001234567",
    address: "1 Main Street", city: "Lahore", postalCode: "54000",
    country: "Pakistan", paymentMethod: "easypaisa", simulateDecline: false,
  };
  assert.deepEqual(validateCheckout(form), {});
  assert.ok(validateCheckout({ ...form, email: "bad" }).email);
  assert.ok(validateCheckout({ ...form, phone: "123" }).phone);
  const order = createDemoOrder(bag, discounted, form, "express", new Date("2026-12-28T12:00:00Z"));
  assert.ok(order.id.startsWith("VL-"));
  assert.equal(order.total, 468);
  assert.equal(order.status, "placed");
  assert.equal(order.items.length, 3);
  // Success path: decline simulation defaults off; COD + JazzCash place.
  for (const paymentMethod of ["cod", "jazzcash"]) {
    const okForm = { ...form, paymentMethod, simulateDecline: false };
    assert.deepEqual(validateCheckout(okForm), {});
    const ok = createDemoOrder(bag, discounted, okForm, "standard");
    assert.equal(ok.status, "placed");
    assert.equal(ok.paymentMethod, paymentMethod);
  }
});

test("batch 2 fixes: consistent look prices, varied reviews, sorted sizes", async () => {
  const byId = Object.fromEntries(mockProducts.map((p) => [p.id, p.price]));
  assert.equal(byId["sculpted-blazer"], 240);
  assert.equal(byId["plum-sculpted-blazer"], 240);
  assert.equal(byId["wide-leg-trousers"], 160);
  assert.equal(byId["midnight-wide-leg-trousers"], 160);
  assert.equal(byId["mini-tote"], 120);
  assert.equal(byId["midnight-clutch"], 120);
  const bodies = new Set(mockReviews(mockProducts[0], 3).map((r) => r.body));
  assert.equal(bodies.size, 3);
  const { sortBySize } = await import("../lib/catalog.ts");
  assert.deepEqual(
    sortBySize([{ size: "M" }, { size: "XS" }, { size: "XL" }, { size: "S" }]).map((v) => v.size),
    ["XS", "S", "M", "XL"],
  );
});

test("step 10: demo auth validation, no password stored, order tracking", async () => {
  const { validateAuth, mockAuthService, orderStepIndex, sampleOrders, DEMO_ACCOUNT } = await import("../lib/account.ts");
  assert.ok(validateAuth({ email: "bad", password: "secret1" }, "login").email);
  assert.ok(validateAuth({ email: "a@b.com", password: "123" }, "login").password);
  assert.deepEqual(validateAuth({ name: "Ayesha Khan", email: "a@b.com", password: "secret1" }, "register"), {});
  const user = await mockAuthService.signIn("Ayesha@Example.com");
  assert.equal(user.email, "ayesha@example.com");
  assert.ok(!("password" in user));
  assert.equal((await mockAuthService.signInWithGoogle()).email, DEMO_ACCOUNT.email);
  assert.equal(orderStepIndex("placed"), 0);
  assert.equal(orderStepIndex("delivered"), 4);
  const samples = sampleOrders(mockProducts);
  assert.equal(samples.length, 2);
  assert.ok(samples.every((o) => o.total > 0 && o.items.length >= 1));
});

test("step 11: admin overrides, coupons, analytics, AI assist", async () => {
  const { applyCatalogOverrides, couponRate, validateCoupon, computeAnalytics, aiProductAssist, DEFAULT_COUPONS } = await import("../lib/admin.ts");
  const target = mockProducts[0];
  const merged = applyCatalogOverrides(mockProducts, { [target.id]: { price: 999 }, [mockProducts[1].id]: { deleted: true } }, []);
  assert.equal(merged.find((p) => p.id === target.id).price, 999);
  assert.ok(!merged.some((p) => p.id === mockProducts[1].id));
  assert.equal(couponRate(DEFAULT_COUPONS, "velune10"), 0.1);
  assert.equal(couponRate([{ code: "X20", percent: 20, active: false }], "X20"), 0);
  assert.ok(validateCoupon({ code: "VELUNE10", percent: 10, active: true }, DEFAULT_COUPONS));
  const a = computeAnalytics(mockProducts, []);
  assert.ok(a.revenue > 0 && a.bestSellers.length >= 1 && a.weekly.length === 7);
  const assist = aiProductAssist("Scarlet evening heels", "Tailoring", "Scarlet");
  assert.equal(assist.category, "Footwear");
  assert.ok(assist.description.includes("Simulated AI draft"));
});

test("step 11/12: coupon + settings drive cart totals; routes metadata sanity", async () => {
  const { cartTotals } = await import("../lib/cart.ts");
  const { couponRate } = await import("../lib/admin.ts");
  const bag = [{ productId: mockProducts[0].id, variantId: mockProducts[0].variants[0].id, quantity: 1 }];
  const totals = cartTotals(bag, mockProducts, "NEW20", "standard", {
    discountRate: couponRate([{ code: "NEW20", percent: 20, active: true }], "NEW20"),
    freeShippingThreshold: 100, rates: { standard: 5, express: 9 },
  });
  assert.equal(totals.discount, Math.round(mockProducts[0].price * 0.2));
  const fs = await import("node:fs");
  for (const route of ["admin", "account", "collections", "atelier", "stylist", "search", "cart", "checkout"]) {
    const src = fs.readFileSync(new URL(`../app/${route}/page.tsx`, import.meta.url), "utf8");
    assert.ok(src.includes("metadata"), `${route} has metadata`);
    assert.ok(!/arrive in Step|arrives in Step/.test(src), `${route} has no step-preview copy`);
  }
  assert.ok(fs.existsSync(new URL("../app/not-found.tsx", import.meta.url)));
  assert.ok(fs.existsSync(new URL("../app/sitemap.ts", import.meta.url)));
});

test("final polish: price-only admin edit preserves per-variant stock", async () => {
  const { buildAdminVariants, applyCatalogOverrides } = await import("../lib/admin.ts");
  const target = mockProducts.find((p) => p.variants.length >= 4) ?? mockProducts[0];
  const colours = [...new Set(target.variants.map((v) => v.color))];
  const sizes = [...new Set(target.variants.map((v) => v.size))];
  const maxStock = Math.max(...target.variants.map((v) => v.stock));
  // Stock field untouched (still shows max) -> exact preservation.
  const preserved = buildAdminVariants(target.id, target.variants, colours, sizes, maxStock, false, {});
  const total = (vs) => vs.reduce((s, v) => s + v.stock, 0);
  assert.equal(total(preserved), total(target.variants));
  for (const v of preserved) {
    const orig = target.variants.find((o) => o.color === v.color && o.size === v.size);
    assert.equal(v.stock, orig.stock);
    assert.equal(v.id, orig.id);
  }
  // Explicitly changed stock field resets every variant.
  const reset = buildAdminVariants(target.id, target.variants, colours, sizes, 9, true, {});
  assert.ok(reset.every((v) => v.stock === 9));
  // Price override flows through merged catalog (homepage reads this).
  const merged = applyCatalogOverrides(mockProducts, { [target.id]: { price: target.price + 1, variants: preserved } }, []);
  assert.equal(merged.find((p) => p.id === target.id).price, target.price + 1);
  assert.equal(total(merged.find((p) => p.id === target.id).variants), total(target.variants));
});

test("final polish: ?filter=trending parses, serializes and filters", () => {
  const filters = parseFilters(new URLSearchParams("filter=trending"));
  assert.equal(filters.trendingOnly, true);
  assert.ok(serializeFilters(filters).includes("filter=trending"));
  const results = applyFilters(mockProducts, filters);
  assert.ok(results.length > 0 && results.length < mockProducts.length);
  assert.ok(results.every((p) => p.isTrending));
});

import { isSameOriginRequest, safeCallbackUrl } from "../lib/auth-redirect.ts";
import { validateAuth } from "../lib/account.ts";

test("Phase 4: post-login redirects stay on trusted app paths", () => {
  assert.equal(safeCallbackUrl("/account"), "/account");
  assert.equal(safeCallbackUrl("/account?tab=orders"), "/account?tab=orders");
  assert.equal(safeCallbackUrl("https://evil.example/phish"), "/account");
  assert.equal(safeCallbackUrl("//evil.example/phish"), "/account");
  assert.equal(safeCallbackUrl("/\\evil.example"), "/account");
  assert.equal(safeCallbackUrl("javascript:alert(1)"), "/account");
  assert.equal(safeCallbackUrl(null), "/account");
  assert.equal(safeCallbackUrl(""), "/account");
});

test("Phase 4: CSRF same-origin check rejects cross-site mutations", () => {
  const host = "localhost:3000";
  assert.equal(isSameOriginRequest(
    { origin: "http://localhost:3000", host, secFetchSite: "same-origin" }), true);
  assert.equal(isSameOriginRequest(
    { origin: "https://evil.example", host, secFetchSite: "cross-site" }), false);
  assert.equal(isSameOriginRequest(
    { origin: "https://evil.example", host, secFetchSite: null }), false);
  assert.equal(isSameOriginRequest(
    { origin: null, host, secFetchSite: "cross-site" }), false);
  assert.equal(isSameOriginRequest(
    { origin: null, host, secFetchSite: null }), true);
});

test("Phase 4: real registration password policy mirrors the server", () => {
  const base = { name: "Test User", email: "test@example.com" };
  assert.ok(validateAuth({ ...base, password: "short1" }, "register", true).password);
  assert.ok(validateAuth({ ...base, password: "onlyletters" }, "register", true).password);
  assert.ok(validateAuth({ ...base, password: "1234567890" }, "register", true).password);
  assert.deepEqual(
    validateAuth({ ...base, password: "VeluneTest123" }, "register", true), {});
  // demo mode keeps its labelled 6-character rule
  assert.deepEqual(
    validateAuth({ ...base, password: "demo12" }, "register"), {});
});

import { readFileSync } from "node:fs";
import {
  buildSentryEvent,
  captureServerError,
  redactValue,
  scrubText,
} from "../lib/server/observability.ts";

test("Phase 6.5: Sentry event redaction strips secrets and query strings", async () => {
  const event = buildSentryEvent({
    error: new Error("boom for person@example.com token=supersecret123"),
    requestId: "rid-1",
    method: "POST",
    path: "/api/store/checkout?token=supersecret123",
  });
  const blob = JSON.stringify(event);
  assert.ok(!blob.includes("person@example.com"));
  assert.ok(!blob.includes("supersecret123"));
  assert.ok(!blob.includes("token="));
  assert.equal(event.request.url, "/api/store/checkout");
  assert.equal(event.tags.request_id, "rid-1");
  assert.equal(event.breadcrumbs, undefined);
  assert.equal(redactValue("password", "hunter2"), "[redacted]");
  assert.ok(!scrubText("card 4111111111111111").includes("4111111111111111"));
  // Off by default: no DSN -> no report attempted.
  delete process.env.SENTRY_DSN;
  assert.equal(await captureServerError({ error: new Error("x") }), false);
});

test("Phase 6.3/6.5: Google cancellation copy, email login, demo payments", () => {
  const account = readFileSync("components/account/RealAccount.tsx", "utf8");
  assert.ok(account.includes("AccessDenied"));
  assert.ok(account.includes("Google sign-in was cancelled"));
  assert.ok(account.includes("email sign-in")); // always visible fallback
  const auth = readFileSync("auth.ts", "utf8");
  assert.ok(auth.includes("http://localhost:3000/api/auth/callback/google"));
  assert.ok(auth.includes("https://<domain>/api/auth/callback/google"));
  const checkout = readFileSync("components/cart/CartCheckout.tsx", "utf8");
  for (const label of ["Easypaisa", "JazzCash", "Cash on delivery",
                       "Card (demonstration)"]) {
    assert.ok(checkout.includes(label), label);
  }
  assert.ok(checkout.includes("no real money, card credentials or OTPs"));
  // No credential inputs exist in the checkout UI.
  for (const field of ["cardNumber", "cvv", "walletPin", "otpCode"]) {
    assert.ok(!checkout.includes(field), field);
  }
});

import {
  ContractError, catalogQueryString, parseApiCart, parseApiPage,
  parseApiProduct, toProduct,
} from "../lib/api/contracts.ts";

const apiProductFixture = (overrides = {}) => ({
  id: "11111111-1111-4111-8111-111111111111",
  slug: "sculpted-blazer", name: "Sculpted blazer",
  description: "Tailored.", category: { slug: "tailoring", name: "Tailoring" },
  collections: [{ slug: "atelier", name: "Atelier" }],
  gender: "women", fabric: null, occasion: ["evening"],
  price_minor: 24000, compare_at_price_minor: null, currency: "USD",
  status: "published", is_new: true, is_trending: false,
  rating_avg: 4.8, review_count: 12, images: [],
  variants: [
    { id: "22222222-2222-4222-8222-222222222222", sku: "blazer-scarlet-m",
      product_slug: "sculpted-blazer", size: "M", color: "Scarlet",
      color_hex: null, price_minor: 24000, currency: "USD",
      stock_available: 3, is_active: true },
    { id: "33333333-3333-4333-8333-333333333333", sku: "blazer-scarlet-l",
      product_slug: "sculpted-blazer", size: "L", color: "Scarlet",
      color_hex: "#ac1024", price_minor: 25000, currency: "USD",
      stock_available: 0, is_active: false },
  ],
  created_at: "2026-12-28T00:00:00Z",
  ...overrides,
});

test("Phase 7.1: DTO validation accepts real shapes, rejects drift", () => {
  const parsed = parseApiProduct(apiProductFixture());
  assert.equal(parsed.price_minor, 24000);
  const ui = toProduct(parsed);
  assert.equal(ui.price, 240);
  assert.equal(ui.images.length, 0); // missing image stays missing
  assert.equal(ui.variants.length, 1); // disabled variant excluded
  assert.equal(ui.variants[0].id, "blazer-scarlet-m"); // stable SKU id
  assert.equal(ui.variants[0].price, 240);
  for (const bad of [
    apiProductFixture({ slug: "Not A Slug" }),
    apiProductFixture({ price_minor: 240.5 }),
    apiProductFixture({ price_minor: -1 }),
    apiProductFixture({ currency: "usd" }),
    apiProductFixture({ created_at: "not-a-date" }),
    apiProductFixture({ gender: "kids" }),
    apiProductFixture({ rating_avg: 9 }),
    apiProductFixture({ variants: [{ sku: "x" }] }),
  ]) {
    assert.throws(() => parseApiProduct(bad), ContractError);
  }
  const page = parseApiPage(
    { items: [apiProductFixture()], total: 1, page: 1, page_size: 12 },
    parseApiProduct);
  assert.equal(page.total, 1);
  assert.throws(() => parseApiPage(
    { items: [apiProductFixture()], total: 1, page: 0, page_size: 12 },
    parseApiProduct), ContractError);
});

test("Phase 7.1: catalog query maps filters/sort/pagination to API params", () => {
  const qs = new URLSearchParams(catalogQueryString({
    category: ["Tailoring", "Suits"], color: ["Scarlet", "Plum"],
    size: ["M"], minPriceMinor: 15000, maxPriceMinor: 25000,
    inStock: true, isTrending: true, sort: "price-asc", page: 2, pageSize: 12,
  }));
  assert.equal(qs.get("category"), "Tailoring,Suits");
  assert.equal(qs.get("color"), "Scarlet,Plum");
  assert.equal(qs.get("min_price_minor"), "15000");
  assert.equal(qs.get("in_stock"), "true");
  assert.equal(qs.get("sort"), "price_asc");
  assert.equal(qs.get("page"), "2");
  const clamped = new URLSearchParams(catalogQueryString({ page: 0, pageSize: 500 }));
  assert.equal(clamped.get("page"), "1");
  assert.equal(clamped.get("page_size"), "100");
});

test("Phase 7.2: cart DTO validates line and totals arithmetic", () => {
  const cart = parseApiCart({
    id: "44444444-4444-4444-8444-444444444444", status: "active",
    currency: "USD", owner: "guest", expires_at: null,
    items: [
      { sku: "blazer-scarlet-m", product_slug: "sculpted-blazer",
        quantity: 1, unit_price_minor: 24000, line_total_minor: 24000,
        stock_available: 3, is_active: true },
      { sku: "mini-tote-scarlet-one", product_slug: "mini-tote",
        quantity: 1, unit_price_minor: 12000, line_total_minor: 12000,
        stock_available: 5, is_active: true },
    ],
    totals: { subtotal_minor: 36000, discount_minor: 3600,
      shipping_minor: 0, total_minor: 32400, coupon_code: "VELUNE10" },
    adjustments: [], already_merged: false,
  });
  assert.equal(cart.items.length, 2);
  assert.equal(cart.totals.total_minor, 32400);
  assert.throws(() => parseApiCart({
    ...cart, totals: { ...cart.totals, total_minor: 1 },
  }), ContractError);
  assert.throws(() => parseApiCart({ ...cart, id: "not-a-uuid" }),
    ContractError);
});

test("Phase 7.2: integrated mode never persists private slices", () => {
  const storeSrc = readFileSync("store/useVeluneStore.ts", "utf8");
  assert.ok(storeSrc.includes("API_MODE ? [] : state.bag"));
  assert.ok(storeSrc.includes("API_MODE ? [] : bag"));
  const syncSrc = readFileSync("lib/api/server-state.ts", "utf8");
  assert.ok(syncSrc.includes("mergeGuestCart"));
  assert.ok(syncSrc.includes("already_merged"));
  assert.ok(syncSrc.includes("clearServerState"));
  const proxySrc = readFileSync("app/api/store/[...path]/route.ts", "utf8");
  assert.ok(proxySrc.includes("private, no-store"));
  assert.ok(proxySrc.includes("saved-looks"));
  // Browser identity headers are never in the forwarded set.
  assert.ok(!proxySrc.includes('"x-user-id"'));
  assert.ok(!proxySrc.includes('"x-role"'));
});

// Phase 7.3/7.4: checkout idempotency attempt + AI failure states.
import {
  decideAttempt, fingerprintPayload,
} from "../lib/api/checkout-attempt.ts";
import { classifyAiFailure } from "../lib/api/ai-failure.ts";
const StoreApiError = class extends Error {
  constructor(status, code, message, ...rest) {
    const retryAfterSeconds = rest[1] ?? null;
    super(message); this.status = status; this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
};

test("checkout attempt: same payload reuses key, changed pending remints", () => {
  let n = 0;
  const mint = () => `key-${++n}`;
  const payload = { cart_id: "c1", email: "a@example.com" };
  const first = decideAttempt(null, payload, mint);
  assert.equal(first.action, "create");
  const retry = decideAttempt(first.attempt,
    { email: "a@example.com", cart_id: "c1" }, mint);
  assert.equal(retry.action, "reuse");
  assert.equal(retry.attempt.key, first.attempt.key);
  const changed = decideAttempt(first.attempt,
    { ...payload, email: "b@example.com" }, mint);
  assert.equal(changed.action, "create");
  assert.notEqual(changed.attempt.key, first.attempt.key);
});

test("checkout attempt: uncertain + changed payload reconciles first", () => {
  const attempt = { key: "k1", fingerprint: fingerprintPayload({ a: 1 }),
    state: "uncertain" };
  assert.equal(decideAttempt(attempt, { a: 1 }, () => "k2").action, "reuse");
  assert.equal(decideAttempt(attempt, { a: 2 }, () => "k2").action,
    "reconcile_first");
});

test("AI failures classify rate-limited/unavailable/canceled/invalid", () => {
  assert.equal(classifyAiFailure(
    new StoreApiError(429, "rate", "slow", null, 5)).kind, "rate_limited");
  assert.equal(classifyAiFailure(
    new StoreApiError(429, "rate", "slow", null, 5)).retryAfterSeconds, 5);
  assert.equal(classifyAiFailure(
    new StoreApiError(503, "ai_unavailable", "down")).kind, "unavailable");
  assert.equal(classifyAiFailure(
    new DOMException("x", "AbortError")).kind, "canceled");
  assert.equal(classifyAiFailure(
    new StoreApiError(422, "invalid_image", "bad")).kind, "invalid");
});

test("converted cart: stale reference cleared, fresh cart replay", () => {
  const syncSrc = readFileSync("lib/api/server-state.ts", "utf8");
  assert.ok(syncSrc.includes('"cart_not_active"'));
  assert.ok(syncSrc.includes("freshCart"));
  assert.ok(syncSrc.includes("removeItem(GUEST_CART_KEY)"));
  // Both bag reconcile and atomic look-add retry once on a fresh cart.
  assert.ok((syncSrc.match(/freshCart\(\)/g) ?? []).length >= 2);
  const proxySrc = readFileSync("app/api/store/[...path]/route.ts", "utf8");
  assert.ok(proxySrc.includes("30_000"));
});
