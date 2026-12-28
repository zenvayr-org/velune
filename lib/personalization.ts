import { productStock } from "./catalog.ts";
import { completeTheLook, similarProducts } from "./recommendations.ts";
import type { Product } from "./types";

/**
 * Step 8 mock personalization: scores the catalog from local
 * interactions only (views, wishlist, bag). Demo logic, labelled in UI;
 * maps to the future FastAPI recommendation service.
 */
export interface Interactions {
  viewedIds: string[];
  wishlistIds: string[];
  bagIds: string[];
}
export interface Recommendation { product: Product; score: number; reason: string; }

export function recommendPersonalized(
  products: Product[], interactions: Interactions, count = 8,
): Recommendation[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const signalIds = [...interactions.viewedIds, ...interactions.wishlistIds, ...interactions.bagIds];
  const categories = new Map<string, number>();
  const colours = new Map<string, number>();
  const collections = new Map<string, number>();
  for (const id of signalIds) {
    const p = byId.get(id); if (!p) continue;
    categories.set(p.category, (categories.get(p.category) ?? 0) + 1);
    collections.set(p.collection, (collections.get(p.collection) ?? 0) + 1);
    for (const c of new Set(p.variants.map((v) => v.color))) colours.set(c, (colours.get(c) ?? 0) + 1);
  }
  const exclude = new Set([...interactions.wishlistIds, ...interactions.bagIds]);
  const hasSignals = signalIds.length > 0;
  return products
    .filter((p) => !exclude.has(p.id) && productStock(p) > 0)
    .map((product) => {
      let score = product.rating + (product.isTrending ? 1 : 0) + (product.isNew ? 0.5 : 0);
      let reason = product.isTrending ? "Trending at VÉLUNE" : "Loved by the house";
      const catCount = categories.get(product.category) ?? 0;
      if (catCount) { score += catCount * 1.6; reason = `Because you explored ${product.category}`; }
      const colCount = collections.get(product.collection) ?? 0;
      if (colCount) { score += colCount; if (!catCount) reason = `From ${product.collection}, which you viewed`; }
      const colourHit = [...new Set(product.variants.map((v) => v.color))]
        .sort((a, b) => (colours.get(b) ?? 0) - (colours.get(a) ?? 0))[0];
      if (colourHit && (colours.get(colourHit) ?? 0) >= 2) {
        score += 1.2; if (!catCount) reason = `In ${colourHit}, a colour you keep choosing`;
      }
      if (interactions.viewedIds.includes(product.id)) score -= 3;
      return { product, score, reason: hasSignals ? reason : (product.isTrending ? "Trending at VÉLUNE" : "New at the house") };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, count);
}

export { completeTheLook, similarProducts };
