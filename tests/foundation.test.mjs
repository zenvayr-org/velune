import assert from "node:assert/strict";
import test from "node:test";
import { money } from "../lib/format.ts";
import { lookTotal, mockLooks, mockProducts } from "../lib/mock-data.ts";

test("mock look totals $520 (240 + 160 + 120)", () => {
  assert.equal(mockProducts.length, 3);
  for (const look of mockLooks) assert.equal(lookTotal(look), 520);
});

test("money formats whole dollars", () => {
  assert.equal(money(520), "$520");
  assert.equal(money(1200), "$1,200");
});

test("mock products carry variants, images and ratings", () => {
  for (const product of mockProducts) {
    assert.ok(product.variants.length >= 1);
    assert.ok(product.images[0].src.includes("res.cloudinary.com"));
    assert.ok(product.rating > 0);
  }
});
