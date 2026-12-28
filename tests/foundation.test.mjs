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
