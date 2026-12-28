import { productStock } from "./catalog.ts";
import type { Product } from "./types";

/**
 * Mock recommendation logic for Step 4 product details (and reused by
 * Steps 6/8). Pure functions over the mock catalog — the same shapes map
 * to the future FastAPI recommendation endpoints. Labelled simulated in UI.
 */

export const productBySlug = (
  products: Product[],
  slug: string,
): Product | undefined => products.find((p) => p.slug === slug);

const coloursOf = (product: Product): Set<string> =>
  new Set(product.variants.map((v) => v.color));

function scoreSimilar(product: Product, candidate: Product): number {
  let score = candidate.rating;
  if (candidate.category === product.category) score += 4;
  if (candidate.collection === product.collection) score += 2.5;
  if (candidate.gender === product.gender) score += 1.5;
  if (candidate.gender === "unisex") score += 0.5;
  score += candidate.occasion.filter((o) => product.occasion.includes(o)).length;
  const colours = coloursOf(product);
  score += [...coloursOf(candidate)].filter((c) => colours.has(c)).length * 0.75;
  if (productStock(candidate) === 0) score -= 3;
  return score;
}

/** Same-category / same-collection neighbours, best first. */
export function similarProducts(
  product: Product,
  products: Product[],
  count = 4,
): Product[] {
  return products
    .filter((p) => p.id !== product.id)
    .sort((a, b) => scoreSimilar(product, b) - scoreSimilar(product, a))
    .slice(0, count);
}

const COMPLEMENTS: Record<string, string[]> = {
  Tailoring: ["Trousers", "Accessories", "Footwear"],
  Suits: ["Accessories", "Footwear", "Knitwear"],
  Trousers: ["Tailoring", "Accessories", "Footwear"],
  Outerwear: ["Tailoring", "Accessories", "Footwear"],
  Editorial: ["Accessories", "Footwear", "Tailoring"],
  Knitwear: ["Tailoring", "Trousers", "Accessories"],
  Accessories: ["Tailoring", "Footwear", "Trousers"],
  Footwear: ["Trousers", "Tailoring", "Accessories"],
};

/** Pieces that finish the outfit: complementary categories, colour-aware. */
export function completeTheLook(
  product: Product,
  products: Product[],
  count = 3,
  colour?: string,
): Product[] {
  const wanted = COMPLEMENTS[product.category] ?? ["Accessories", "Footwear"];
  const picked: Product[] = [];
  for (const category of wanted) {
    if (picked.length >= count) break;
    const best = products
      .filter(
        (p) =>
          p.id !== product.id &&
          p.category === category &&
          !picked.includes(p) &&
          productStock(p) > 0 &&
          (p.gender === product.gender || p.gender === "unisex"),
      )
      .sort((a, b) => {
        const colourScore = (p: Product) =>
          (colour && coloursOf(p).has(colour) ? 2 : 0) +
          (["sculpted-blazer", "wide-leg-trousers", "mini-tote"].includes(p.id) ? 3 : 0);
        return (
          colourScore(b) + b.rating - (colourScore(a) + a.rating)
        );
      })[0];
    if (best) picked.push(best);
  }
  return picked;
}

/** Trending/new/highly-rated picks, optionally biased to wishlist taste. */
export function recommendedForYou(
  products: Product[],
  count = 4,
  excludeIds: string[] = [],
  tasteCategories: string[] = [],
): Product[] {
  return products
    .filter((p) => !excludeIds.includes(p.id) && productStock(p) > 0)
    .sort((a, b) => {
      const score = (p: Product) =>
        p.rating +
        (p.isTrending ? 1.2 : 0) +
        (p.isNew ? 0.6 : 0) +
        (tasteCategories.includes(p.category) ? 1 : 0);
      return score(b) - score(a);
    })
    .slice(0, count);
}

const COLOUR_NOTES: Record<string, string> = {
  Scarlet:
    "Scarlet leads the look — pair it with black leather and keep everything else quiet. It sits beautifully against blush and ivory.",
  Midnight:
    "Midnight is the evening neutral: it deepens burgundy, sharpens black and takes a scarlet accent without competing.",
  Plum: "Plum loves burgundy and charcoal, and a black tote grounds it for evening.",
  Burgundy:
    "Burgundy pairs with plum and black; a midnight layer cools it down for formal evenings.",
  Navy: "Navy works with burgundy, charcoal and scarlet accents — the classic evening combination.",
  Black:
    "Black anchors every VÉLUNE colourway, from scarlet tailoring to plum editorial looks.",
  Charcoal:
    "Charcoal softens black tailoring and sits well beside plum and burgundy.",
};

export function colourCompatibility(colour: string): string {
  return (
    COLOUR_NOTES[colour] ??
    `${colour} pairs with the black mini tote and the core VÉLUNE tailoring palette.`
  );
}

export interface MockReview {
  author: string;
  rating: number;
  title: string;
  body: string;
  date: string;
}

const REVIEWERS = ["Amara S.", "Yusuf K.", "Elena R.", "Priya N.", "Marco D."];
const REVIEW_TITLES = [
  "Even better in person",
  "The fit is impeccable",
  "Wore it to fashion week",
  "Quietly luxurious",
  "My new signature piece",
];

const REVIEW_BODIES: ((p: Product) => string)[] = [
  (p) => `The ${p.fabric.toLowerCase()} feels premium and the silhouette photographs beautifully. True to size, and the colour is exactly as shown. (Demo review)`,
  (p) => `Wore the ${p.name.toLowerCase()} twice in the first week. The finish looks far above the price, and it pairs with everything I own. (Demo review)`,
  (p) => `Sizing was spot on for me. Delivery presentation felt like a boutique, and the ${p.category.toLowerCase()} cut is very flattering. (Demo review)`,
  (p) => `I was unsure about ordering ${p.fabric.toLowerCase()} online, but the quality surprised me — structured, not stiff. (Demo review)`,
  (p) => `Compliments all evening for the ${p.name.toLowerCase()}. It moves well, keeps its shape, and the colour reads rich rather than flat in person. (Demo review)`,
];

/** Deterministic demo reviews seeded from the product (mock data). */
export function mockReviews(product: Product, count = 3): MockReview[] {
  const seed = [...product.id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return Array.from({ length: count }, (_, i) => {
    const rating = Math.max(4, Math.min(5, Math.round(product.rating) - (i === 2 ? 1 : 0)));
    return {
      author: REVIEWERS[(seed + i * 2) % REVIEWERS.length],
      rating,
      title: REVIEW_TITLES[(seed + i) % REVIEW_TITLES.length],
      body: REVIEW_BODIES[(seed + i * 3) % REVIEW_BODIES.length](product),
      date: `2026-12-${String(4 + ((seed + i * 5) % 20)).padStart(2, "0")}`,
    };
  });
}

export function careInstructions(product: Product): string {
  switch (product.fabric) {
    case "Leather":
      return "Wipe with a soft dry cloth. Store in the dust bag away from direct sunlight. Avoid contact with water and perfume.";
    case "Merino blend":
      return "Hand wash cold or dry clean. Dry flat, reshape while damp. Do not tumble dry.";
    case "Crepe":
      return "Dry clean recommended. Cool iron on reverse if needed. Hang to let creases fall out.";
    default:
      return "Dry clean only. Steam gently to refresh the silhouette between wears. Store on a wide hanger.";
  }
}
