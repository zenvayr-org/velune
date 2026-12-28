import type { DemoOrder, OrderStatus, Product } from "./types.ts";

/** Step 11 admin logic (pure, mock). Overrides merge over the seed catalog. */

export interface Coupon { code: string; percent: number; active: boolean; }
export interface StoreSettings { storeName: string; freeShippingThreshold: number; standardShipping: number; expressShipping: number; demoBanner: boolean; aiAssistant: boolean; }
export type ProductOverride = Partial<Pick<Product, "name" | "price" | "category" | "collection" | "description" | "fabric" | "gender" | "isNew" | "isTrending" | "variants" | "images" | "occasion">> & { deleted?: boolean };

export const DEFAULT_COUPONS: Coupon[] = [
  { code: "VELUNE10", percent: 10, active: true },
  { code: "ATELIER15", percent: 15, active: true },
];
export const DEFAULT_SETTINGS: StoreSettings = { storeName: "VÉLUNE", freeShippingThreshold: 400, standardShipping: 18, expressShipping: 42, demoBanner: true, aiAssistant: true };

export function applyCatalogOverrides(base: Product[], overrides: Record<string, ProductOverride>, custom: Product[]): Product[] {
  const merged = base.filter((p) => !overrides[p.id]?.deleted).map((p) => {
    const o = overrides[p.id]; if (!o) return p;
    const rest = { ...o }; delete rest.deleted; return { ...p, ...rest };
  });
  return [...custom.filter((p) => !overrides[p.id]?.deleted).map((p) => ({ ...p, ...(overrides[p.id] ?? {}) })), ...merged];
}
export const couponRate = (coupons: Coupon[], code: string) => {
  const c = coupons.find((x) => x.active && x.code === code.trim().toUpperCase());
  return c ? Math.min(90, Math.max(0, c.percent)) / 100 : 0;
};
export const validateCoupon = (c: Coupon, existing: Coupon[]) => {
  if (!/^[A-Z0-9]{3,20}$/.test(c.code.trim().toUpperCase())) return "Code: 3–20 letters/numbers.";
  if (c.percent < 1 || c.percent > 90) return "Percent must be 1–90.";
  if (existing.some((x) => x.code === c.code.trim().toUpperCase())) return "That code already exists.";
  return "";
};

export interface Analytics { revenue: number; orders: number; customers: number; avgOrder: number; bestSellers: { name: string; units: number; revenue: number }[]; lowStock: Product[]; byCategory: { label: string; value: number }[]; weekly: number[]; }
export function computeAnalytics(products: Product[], orders: DemoOrder[]): Analytics {
  const byId = new Map(products.map((p) => [p.id, p]));
  const units = new Map<string, { name: string; units: number; revenue: number }>();
  // Seed baseline so charts are meaningful before real demo checkouts.
  products.filter((p) => p.isTrending).slice(0, 5).forEach((p, i) => units.set(p.id, { name: p.name, units: 42 - i * 6, revenue: (42 - i * 6) * p.price }));
  orders.forEach((o) => o.items.forEach((it) => { const p = byId.get(it.productId); if (!p) return; const cur = units.get(p.id) ?? { name: p.name, units: 0, revenue: 0 }; cur.units += it.quantity; cur.revenue += p.price * it.quantity; units.set(p.id, cur); }));
  const cats = new Map<string, number>();
  products.forEach((p) => cats.set(p.category, (cats.get(p.category) ?? 0) + p.variants.reduce((s, v) => s + v.stock, 0)));
  const orderRevenue = orders.reduce((s, o) => s + o.total, 0);
  return {
    revenue: 48260 + orderRevenue, orders: 214 + orders.length, customers: 1284,
    avgOrder: Math.round((48260 + orderRevenue) / (214 + orders.length)),
    bestSellers: [...units.values()].sort((a, b) => b.units - a.units).slice(0, 5),
    lowStock: products.filter((p) => { const t = p.variants.reduce((s, v) => s + v.stock, 0); return t > 0 && t <= 8; }).slice(0, 6),
    byCategory: [...cats.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 6),
    weekly: [4200, 5100, 4700, 6300, 5900, 7400, 6860],
  };
}

/** Simulated AI product assistant: deterministic local suggestions. */
export function aiProductAssist(name: string, category: string, colour: string) {
  const clean = name.trim() || "New piece";
  return {
    tags: [category.toLowerCase(), colour.toLowerCase(), "tailoring", "evening", "runway"].filter(Boolean),
    description: `${clean} in ${colour.toLowerCase()} — sculpted VÉLUNE tailoring with a fluid drape, composed for evening light. (Simulated AI draft; edit before publishing.)`,
    colours: [colour, "Scarlet", "Midnight", "Plum"].filter((v, i, a) => a.indexOf(v) === i),
    category: /shoe|heel/i.test(name) ? "Footwear" : /bag|tote|clutch/i.test(name) ? "Accessories" : /trouser/i.test(name) ? "Trousers" : category || "Tailoring",
    embedding: "queued (demo) — SigLIP 2 / MiniLM in backend phase",
  };
}

export const SAMPLE_CUSTOMERS = [
  { name: "Ayesha Khan", email: "demo@velune.example", orders: 4, spent: 1240, city: "Lahore" },
  { name: "Fatima Noor", email: "fatima@example.com", orders: 3, spent: 860, city: "Karachi" },
  { name: "Ali Raza", email: "ali@example.com", orders: 2, spent: 540, city: "Islamabad" },
  { name: "Sara Malik", email: "sara@example.com", orders: 5, spent: 1980, city: "Mardan" },
];
export const SAMPLE_REVIEWS = [
  { id: "r1", product: "Sculpted blazer", author: "Ayesha", rating: 5, text: "Beautiful structure, true to the runway look.", status: "approved" as const },
  { id: "r2", product: "Wide-leg trousers", author: "Fatima", rating: 4, text: "Fluid drape; wish for more lengths.", status: "pending" as const },
  { id: "r3", product: "Mini tote", author: "Sara", rating: 5, text: "Perfect evening size.", status: "pending" as const },
];
export const AI_USAGE = [
  { label: "Stylist chats (demo)", value: "1,284", note: "rule-based mock" },
  { label: "Visual searches (demo)", value: "642", note: "on-device colour sampling" },
  { label: "Atelier generations (demo)", value: "918", note: "preset colourways" },
  { label: "Avg. response", value: "0.4s", note: "local simulation" },
];
export type { OrderStatus };

/**
 * Build variants for an admin save. When editing and the stock field was
 * NOT touched, each existing colour+size variant keeps its exact stock
 * (and id/hex) — a price-only edit must never inflate inventory
 * (final-polish regression: stock jumped 36 -> 180). New colour/size
 * combinations, and an explicitly changed stock field, use stockValue.
 */
export function buildAdminVariants(
  productId: string,
  existing: Product["variants"],
  colours: string[],
  sizes: string[],
  stockValue: number,
  stockChanged: boolean,
  colourHex: Record<string, string> = {},
): Product["variants"] {
  const byKey = new Map(existing.map((v) => [`${v.color.toLowerCase()}|${v.size.toLowerCase()}`, v]));
  return colours.flatMap((color) =>
    sizes.map((size) => {
      const prev = byKey.get(`${color.toLowerCase()}|${size.toLowerCase()}`);
      if (prev && !stockChanged) return { ...prev };
      return {
        id: prev?.id ?? `${productId}-${color.toLowerCase()}-${size.toLowerCase().replace(/\s+/g, "-")}`,
        size,
        color,
        colorHex: prev?.colorHex ?? colourHex[color] ?? "#74204c",
        stock: Math.max(0, stockValue || 0),
      };
    }),
  );
}
