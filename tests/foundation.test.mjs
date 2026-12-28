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
