import { productStock } from "../catalog.ts";
import type { Gender, Product } from "../types";

/**
 * Step 7 search service abstraction. The mock implementation parses
 * natural language + local image signals in the browser; the same
 * interface maps to the future FastAPI service (MiniLM semantic search,
 * SigLIP 2 visual embeddings, pgvector similarity). Simulated demo:
 * no real AI calls, uploaded images never leave the device.
 */

export interface ParsedSearch {
  query: string;
  colours: string[];
  categories: string[];
  occasions: string[];
  gender?: Gender;
  maxPrice?: number;
  minPrice?: number;
  keywords: string[];
}

export interface SearchResult {
  product: Product;
  score: number;
  reasons: string[];
}

export interface VisualSignals {
  fileName: string;
  /** Dominant colour sampled locally from the image, if available. */
  dominantColour?: string;
}

export interface SearchService {
  searchText(query: string): Promise<SearchResult[]>;
  searchVisual(signals: VisualSignals): Promise<SearchResult[]>;
}

const COLOURS = ["Scarlet","Midnight","Plum","Burgundy","Navy","Black","Charcoal","Ivory"];
const CATEGORY_WORDS: [RegExp, string][] = [
  [/\b(blazer|jacket|tailoring|tailored)\b/i, "Tailoring"],
  [/\b(suit|suits)\b/i, "Suits"],
  [/\b(trousers|pants)\b/i, "Trousers"],
  [/\b(coat|overcoat|outerwear)\b/i, "Outerwear"],
  [/\b(knit|knitwear|sweater)\b/i, "Knitwear"],
  [/\b(bag|tote|clutch|accessor\w*)\b/i, "Accessories"],
  [/\b(shoe|shoes|heel|heels|footwear)\b/i, "Footwear"],
  [/\b(dress|gown|editorial)\b/i, "Editorial"],
];
const OCCASION_WORDS: [RegExp, string][] = [
  [/\b(evening|night|gala|wedding|party)\b/i, "evening"],
  [/\b(office|business|work|formal)\b/i, "office"],
  [/\b(gallery|art)\b/i, "gallery"],
  [/\b(fashion week|runway)\b/i, "fashion week"],
  [/\b(everyday|casual|daily)\b/i, "everyday"],
];
const STOP = new Set("the a an for with and under below over above elegant outfit look piece pieces show me find i want need in of to".split(" "));

export function parseSearchQuery(query: string): ParsedSearch {
  const q = query.trim();
  const lower = q.toLowerCase();
  const colours = COLOURS.filter((c) => lower.includes(c.toLowerCase()));
  if (/\bred|crimson\b/i.test(q) && !colours.includes("Scarlet")) colours.push("Scarlet");
  if (/\bpurple|violet\b/i.test(q) && !colours.includes("Plum")) colours.push("Plum");
  const categories = [...new Set(CATEGORY_WORDS.filter(([re]) => re.test(q)).map(([, c]) => c))];
  const occasions = [...new Set(OCCASION_WORDS.filter(([re]) => re.test(q)).map(([, o]) => o))];
  if (occasions.includes("office") && /\bbusiness\b/i.test(q)) occasions.push("business");
  const gender: Gender | undefined = /\b(women|woman|her|ladies|female)\b/i.test(q)
    ? "women"
    : /\b(men|man|him|male)\b/i.test(q) ? "men" : undefined;
  const under = q.match(/(?:under|below|max|up to)\s*\$?\s*([\d,]+)/i);
  const over = q.match(/(?:over|above|from)\s*\$?\s*([\d,]+)/i);
  const keywords = lower.replace(/[^a-z0-9\s-]/g, " ").split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
  return {
    query: q, colours, categories, occasions, gender, keywords,
    maxPrice: under ? Number(under[1].replace(/,/g, "")) : undefined,
    minPrice: over ? Number(over[1].replace(/,/g, "")) : undefined,
  };
}

export function searchProducts(products: Product[], parsed: ParsedSearch): SearchResult[] {
  const results: SearchResult[] = [];
  for (const product of products) {
    const reasons: string[] = [];
    let score = 0;
    const colours = new Set(product.variants.map((v) => v.color));
    for (const c of parsed.colours) if (colours.has(c)) { score += 4; reasons.push(`${c} colourway`); }
    if (parsed.categories.includes(product.category)) { score += 4; reasons.push(product.category); }
    for (const o of parsed.occasions) if (product.occasion.includes(o)) { score += 2.5; reasons.push(`For ${o}`); }
    if (parsed.gender && (product.gender === parsed.gender || product.gender === "unisex")) { score += 2; reasons.push(parsed.gender === "women" ? "Women" : "Men"); }
    else if (parsed.gender) score -= 6;
    if (parsed.maxPrice !== undefined) {
      if (product.price <= parsed.maxPrice) { score += 2; reasons.push(`Under $${parsed.maxPrice}`); } else score -= 8;
    }
    if (parsed.minPrice !== undefined && product.price < parsed.minPrice) score -= 8;
    const haystack = `${product.name} ${product.category} ${product.collection} ${product.fabric} ${product.description}`.toLowerCase();
    for (const word of parsed.keywords) if (haystack.includes(word)) score += 1.5;
    if (productStock(product) === 0) score -= 2;
    score += product.rating / 10 + (product.isTrending ? 0.3 : 0);
    const hasIntent = parsed.colours.length || parsed.categories.length || parsed.occasions.length || parsed.gender || parsed.maxPrice;
    if (score > (hasIntent ? 2.5 : 0.4)) results.push({ product, score, reasons: [...new Set(reasons)].slice(0, 3) });
  }
  return results.sort((a, b) => b.score - a.score);
}

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export function validateImageFile(file: { type: string; size: number }): string | null {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return "Choose a JPG, PNG or WebP image.";
  if (file.size > MAX_IMAGE_BYTES) return "Image is over 5 MB — choose a smaller file.";
  if (file.size === 0) return "That file looks empty.";
  return null;
}

const PALETTE: [string, [number, number, number]][] = [
  ["Scarlet",[172,16,36]],["Burgundy",[110,25,45]],["Plum",[116,32,76]],
  ["Midnight",[40,51,83]],["Navy",[35,55,100]],["Black",[20,18,22]],
  ["Charcoal",[70,68,75]],["Ivory",[240,232,220]],
];
export function nearestColour(rgb: [number, number, number]): string {
  let best = "Black"; let bestDist = Infinity;
  for (const [name, [r, g, b]] of PALETTE) {
    const d = (r-rgb[0])**2 + (g-rgb[1])**2 + (b-rgb[2])**2;
    if (d < bestDist) { bestDist = d; best = name; }
  }
  return best;
}

/** Mock visual matching: filename keywords + locally sampled colour. */
export function visualSearch(products: Product[], signals: VisualSignals): SearchResult[] {
  const fromName = parseSearchQuery(signals.fileName.replace(/[-_]/g, " "));
  const colours = [...new Set([...(signals.dominantColour ? [signals.dominantColour] : []), ...fromName.colours])];
  const parsed: ParsedSearch = { ...fromName, colours, keywords: [] };
  const results = searchProducts(products, parsed);
  return (results.length ? results : searchProducts(products, { query:"", colours:[], categories:["Tailoring"], occasions:[], keywords:[] }))
    .map((r) => ({ ...r, reasons: [...new Set([signals.dominantColour ? `Similar ${signals.dominantColour.toLowerCase()} tones` : "Similar silhouette", ...r.reasons])].slice(0,3) }));
}

export const SUGGESTED_SEARCHES = [
  "Elegant burgundy outfit for evening under $600",
  "Plum blazer for a gallery opening",
  "Midnight tailoring for men under $300",
  "Scarlet heels for fashion week",
  "Black tote for everyday",
];

export class MockSearchService implements SearchService {
  private products: Product[];
  constructor(products: Product[]) { this.products = products; }
  async searchText(query: string) {
    await new Promise((r) => setTimeout(r, 450));
    return searchProducts(this.products, parseSearchQuery(query));
  }
  async searchVisual(signals: VisualSignals) {
    await new Promise((r) => setTimeout(r, 650));
    return visualSearch(this.products, signals);
  }
}
