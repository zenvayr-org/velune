import { productStock } from "../catalog.ts";
import type { Gender, Product } from "../types";

/**
 * AI stylist service abstraction (Step 6). The frontend ships a
 * rule-based mock engine over the catalog; the same interface will be
 * implemented by the FastAPI/Gemini backend in a later phase. No real
 * AI calls or API keys in the frontend phase — replies are labelled
 * simulated in the UI.
 */

export interface StylistPreferences {
  occasion?: string;
  budget?: number;
  colours: string[];
  size?: string;
  gender?: Gender;
  category?: string;
}

export interface StylistMessage {
  role: "user" | "stylist";
  text: string;
  productIds?: string[];
  total?: number;
}

export interface StylistReply {
  text: string;
  productIds: string[];
  total: number;
  preferences: StylistPreferences;
  suggestions: string[];
}

export interface StylistService {
  reply(
    input: string,
    history: StylistMessage[],
    preferences: StylistPreferences,
  ): Promise<StylistReply>;
}

export const EMPTY_PREFERENCES: StylistPreferences = { colours: [] };

export const STYLIST_SUGGESTIONS = [
  "A wedding outfit under $600",
  "Business meeting look in midnight",
  "What goes with a scarlet blazer?",
  "Gallery opening, plum, size M",
  "Evening look for men under $500",
];

const OCCASIONS: [RegExp, string][] = [
  [/wedding|nikah|walima|baraat/i, "evening"],
  [/business|meeting|office|interview|work/i, "business"],
  [/gallery|exhibition|art/i, "gallery"],
  [/fashion week|runway|show/i, "fashion week"],
  [/\b(party|dinner|date|evening|night)\b/i, "evening"],
  [/everyday|daily|casual|day/i, "everyday"],
];

const COLOURS = [
  "Scarlet",
  "Midnight",
  "Plum",
  "Burgundy",
  "Navy",
  "Black",
  "Charcoal",
];

const CATEGORIES: [RegExp, string][] = [
  [/blazer|jacket/i, "Tailoring"],
  [/suit/i, "Suits"],
  [/trouser|pant/i, "Trousers"],
  [/coat|outerwear/i, "Outerwear"],
  [/heel|shoe|footwear/i, "Footwear"],
  [/tote|bag|clutch|accessor/i, "Accessories"],
  [/knit|turtleneck|sweater/i, "Knitwear"],
];

/** Extract occasion / budget / colours / size / gender from free text. */
export function parsePreferences(
  input: string,
  base: StylistPreferences = EMPTY_PREFERENCES,
): StylistPreferences {
  const prefs: StylistPreferences = { ...base, colours: [...base.colours] };
  for (const [pattern, occasion] of OCCASIONS) {
    if (pattern.test(input)) {
      prefs.occasion = occasion;
      break;
    }
  }
  const budget =
    input.match(/(?:under|below|max|budget(?: of)?)\s*\$?\s*(\d{2,5})/i) ??
    input.match(/\$\s*(\d{2,5})/);
  if (budget) prefs.budget = Number(budget[1]);
  for (const colour of COLOURS) {
    if (
      new RegExp(`\\b${colour}\\b`, "i").test(input) &&
      !prefs.colours.includes(colour)
    ) {
      prefs.colours.push(colour);
    }
  }
  if (/\bred|crimson\b/i.test(input) && !prefs.colours.includes("Scarlet")) {
    prefs.colours.push("Scarlet");
  }
  const size = input.match(/\bsize\s*(XS|S|M|L|XL|UK\s?\d)\b/i);
  if (size) prefs.size = size[1].toUpperCase().replace("UK", "UK ");
  if (/\b(men|man|mens|male|him)\b/i.test(input)) prefs.gender = "men";
  if (/\b(women|woman|womens|female|her|she)\b/i.test(input)) prefs.gender = "women";
  for (const [pattern, category] of CATEGORIES) {
    if (pattern.test(input)) prefs.category = category;
  }
  return prefs;
}

function scoreProduct(product: Product, prefs: StylistPreferences): number {
  let score = product.rating;
  if (productStock(product) === 0) return -Infinity;
  if (prefs.gender && product.gender !== prefs.gender && product.gender !== "unisex") {
    return -Infinity;
  }
  if (prefs.occasion && product.occasion.includes(prefs.occasion)) score += 3;
  if (prefs.colours.length) {
    const has = product.variants.some((v) => prefs.colours.includes(v.color));
    score += has ? 3 : -1.5;
  }
  if (
    prefs.size &&
    !product.variants.some((v) => v.size === prefs.size && v.stock > 0)
  ) {
    score -= 2;
  }
  if (prefs.category && product.category === prefs.category) score += 2.5;
  if (product.isTrending) score += 0.5;
  if (product.isNew) score += 0.3;
  return score;
}

const OUTFIT_SLOTS: string[][] = [
  ["Suits", "Tailoring", "Editorial", "Outerwear"],
  ["Trousers", "Knitwear"],
  ["Accessories"],
  ["Footwear"],
];

/**
 * Compose an outfit: a hero piece, a pairing, an accessory and (budget
 * permitting) footwear — respecting gender, occasion, colours, size
 * and budget where the catalog allows.
 */
export function composeOutfit(
  products: Product[],
  prefs: StylistPreferences,
): Product[] {
  const ranked = [...products]
    .map((p) => ({ p, score: scoreProduct(p, prefs) }))
    .filter((entry) => entry.score > -Infinity)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.p);

  const outfit: Product[] = [];
  let total = 0;
  const fits = (p: Product) =>
    !prefs.budget || total + p.price <= prefs.budget;

  for (const slot of OUTFIT_SLOTS) {
    // A suit/editorial hero already includes the pairing slot.
    if (
      slot[0] === "Trousers" &&
      outfit.some((p) => p.category === "Suits" || p.category === "Editorial")
    ) {
      continue;
    }
    const pick = ranked.find(
      (p) => slot.includes(p.category) && !outfit.includes(p) && fits(p),
    );
    if (pick) {
      outfit.push(pick);
      total += pick.price;
    }
  }

  // Tight budget / no slot matched: fall back to the best single pieces.
  if (outfit.length === 0) {
    for (const p of ranked) {
      if (outfit.length >= 2) break;
      if (fits(p) || outfit.length === 0) {
        outfit.push(p);
        total += p.price;
      }
    }
  }
  return outfit;
}

function describe(
  outfit: Product[],
  prefs: StylistPreferences,
  total: number,
): string {
  if (outfit.length === 0) {
    return "I could not compose a look from the current catalog for that brief. Try a colour (scarlet, midnight, plum), an occasion, or a budget — for example “evening look under $600”.";
  }
  const names = outfit.map((p) => p.name.toLowerCase()).join(", ");
  const occasion = prefs.occasion ? ` for ${prefs.occasion}` : "";
  const colour = prefs.colours.length
    ? ` in ${prefs.colours.join(" and ").toLowerCase()}`
    : "";
  const budget = prefs.budget
    ? total <= prefs.budget
      ? ` — inside your $${prefs.budget} budget`
      : ` — the closest composition to your $${prefs.budget} budget`
    : "";
  return `Here is a composed look${occasion}${colour}: ${names}. Together $${total}${budget}. Add the full outfit to your bag, save it, or tell me a different occasion, colour or budget and I will restyle it.`;
}

/** Rule-based mock stylist (demo). Swap for FastAPI/Gemini later. */
export class MockStylistService implements StylistService {
  private readonly products: Product[];

  constructor(products: Product[]) {
    this.products = products;
  }

  async reply(
    input: string,
    _history: StylistMessage[],
    preferences: StylistPreferences,
  ): Promise<StylistReply> {
    const prefs = parsePreferences(input, preferences);
    const outfit = composeOutfit(this.products, prefs);
    const total = outfit.reduce((sum, p) => sum + p.price, 0);
    return {
      text: describe(outfit, prefs, total),
      productIds: outfit.map((p) => p.id),
      total,
      preferences: prefs,
      suggestions: [
        prefs.budget ? "Show me something bolder" : "Keep it under $500",
        "Try it in plum",
        "What about for a gallery opening?",
      ],
    };
  }
}

export const createStylistService = (products: Product[]): StylistService =>
  new MockStylistService(products);
