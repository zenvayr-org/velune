import type { Product } from "./types";

/**
 * Catalog filtering/sorting logic (Step 3). Pure functions over the mock
 * catalog; the same shapes map to future FastAPI query parameters.
 * Filter state lives in the URL so views are shareable and the back
 * button restores them.
 */

export type SortKey = "featured" | "price-asc" | "price-desc" | "newest" | "name";

export interface CatalogFilters {
  category: string[];
  gender: string[];
  color: string[];
  size: string[];
  fabric: string[];
  occasion: string[];
  collection: string[];
  /** Inclusive price bounds; null = unbounded. */
  minPrice: number | null;
  maxPrice: number | null;
  inStockOnly: boolean;
  trendingOnly: boolean;
  sort: SortKey;
}

export const EMPTY_FILTERS: CatalogFilters = {
  category: [],
  gender: [],
  color: [],
  size: [],
  fabric: [],
  occasion: [],
  collection: [],
  minPrice: null,
  maxPrice: null,
  inStockOnly: false,
  trendingOnly: false,
  sort: "featured",
};

const MULTI_KEYS = [
  "category",
  "gender",
  "color",
  "size",
  "fabric",
  "occasion",
  "collection",
] as const;

const SORT_KEYS: SortKey[] = ["featured", "price-asc", "price-desc", "newest", "name"];

export function parseFilters(params: URLSearchParams): CatalogFilters {
  const filters: CatalogFilters = { ...EMPTY_FILTERS };
  for (const key of MULTI_KEYS) {
    const raw = params.get(key);
    filters[key] = raw ? raw.split(",").map((v) => v.trim()).filter(Boolean) : [];
  }
  const min = Number(params.get("min"));
  const max = Number(params.get("max"));
  filters.minPrice = params.has("min") && Number.isFinite(min) ? min : null;
  filters.maxPrice = params.has("max") && Number.isFinite(max) ? max : null;
  filters.inStockOnly = params.get("stock") === "in";
  filters.trendingOnly = params.get("filter") === "trending" || params.get("trending") === "1";
  const sort = params.get("sort") as SortKey | null;
  filters.sort = sort && SORT_KEYS.includes(sort) ? sort : "featured";
  return filters;
}

export function serializeFilters(filters: CatalogFilters): string {
  const params = new URLSearchParams();
  for (const key of MULTI_KEYS) {
    if (filters[key].length) params.set(key, filters[key].join(","));
  }
  if (filters.minPrice !== null) params.set("min", String(filters.minPrice));
  if (filters.maxPrice !== null) params.set("max", String(filters.maxPrice));
  if (filters.inStockOnly) params.set("stock", "in");
  if (filters.trendingOnly) params.set("filter", "trending");
  if (filters.sort !== "featured") params.set("sort", filters.sort);
  return params.toString();
}

export const productStock = (product: Product): number =>
  product.variants.reduce((sum, v) => sum + v.stock, 0);

export const productColors = (product: Product): { color: string; colorHex: string }[] => [
  ...new Map(
    product.variants.map((v) => [v.color, { color: v.color, colorHex: v.colorHex }]),
  ).values(),
];

export function applyFilters(products: Product[], filters: CatalogFilters): Product[] {
  const filtered = products.filter((product) => {
    if (filters.category.length && !filters.category.includes(product.category)) return false;
    if (filters.gender.length && !filters.gender.includes(product.gender)) return false;
    if (filters.collection.length && !filters.collection.includes(product.collection)) return false;
    if (filters.fabric.length && !filters.fabric.includes(product.fabric)) return false;
    if (
      filters.color.length &&
      !product.variants.some((v) => filters.color.includes(v.color))
    )
      return false;
    if (
      filters.size.length &&
      !product.variants.some((v) => filters.size.includes(v.size) && v.stock > 0)
    )
      return false;
    if (
      filters.occasion.length &&
      !product.occasion.some((o) => filters.occasion.includes(o))
    )
      return false;
    if (filters.minPrice !== null && product.price < filters.minPrice) return false;
    if (filters.maxPrice !== null && product.price > filters.maxPrice) return false;
    if (filters.inStockOnly && productStock(product) === 0) return false;
    if (filters.trendingOnly && !product.isTrending) return false;
    return true;
  });

  const sorted = [...filtered];
  switch (filters.sort) {
    case "price-asc":
      sorted.sort((a, b) => a.price - b.price);
      break;
    case "price-desc":
      sorted.sort((a, b) => b.price - a.price);
      break;
    case "newest":
      sorted.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
      break;
    case "name":
      sorted.sort((a, b) => a.name.localeCompare(b.name));
      break;
    default:
      sorted.sort(
        (a, b) =>
          Number(b.isTrending ?? false) - Number(a.isTrending ?? false) ||
          b.rating - a.rating,
      );
  }
  return sorted;
}

export interface CatalogFacets {
  category: string[];
  gender: string[];
  color: { color: string; colorHex: string }[];
  size: string[];
  fabric: string[];
  occasion: string[];
  collection: string[];
  priceBounds: [number, number];
}

export const SIZE_ORDER = ["XS", "S", "M", "L", "XL", "UK 6", "UK 7", "UK 8", "UK 9", "UK 10", "One size"];

export function catalogFacets(products: Product[]): CatalogFacets {
  const unique = (values: string[]) => [...new Set(values)].sort();
  const prices = products.map((p) => p.price);
  return {
    category: unique(products.map((p) => p.category)),
    gender: unique(products.map((p) => p.gender)),
    color: [
      ...new Map(
        products.flatMap((p) =>
          p.variants.map((v) => [v.color, { color: v.color, colorHex: v.colorHex }] as const),
        ),
      ).values(),
    ].sort((a, b) => a.color.localeCompare(b.color)),
    size: unique(products.flatMap((p) => p.variants.map((v) => v.size))).sort(
      (a, b) => SIZE_ORDER.indexOf(a) - SIZE_ORDER.indexOf(b),
    ),
    fabric: unique(products.map((p) => p.fabric)),
    occasion: unique(products.flatMap((p) => p.occasion)),
    collection: unique(products.map((p) => p.collection)),
    priceBounds: [Math.min(...prices), Math.max(...prices)],
  };
}

export const activeFilterCount = (filters: CatalogFilters): number =>
  MULTI_KEYS.reduce((sum, key) => sum + filters[key].length, 0) +
  (filters.minPrice !== null || filters.maxPrice !== null ? 1 : 0) +
  (filters.inStockOnly ? 1 : 0) +
  (filters.trendingOnly ? 1 : 0);

/**
 * Display name for a selected colourway (Step 3 polish): replaces a
 * leading colour word in the product name ("Scarlet fluid trousers" in
 * Plum becomes "Plum fluid trousers"); otherwise prefixes the colour.
 */
export function colourwayName(name: string, color: string, colors: string[]): string {
  if (!color) return name;
  const [first, ...rest] = name.split(" ");
  if (colors.some((c) => c.toLowerCase() === first.toLowerCase())) {
    return first.toLowerCase() === color.toLowerCase()
      ? name
      : `${color} ${rest.join(" ")}`;
  }
  return name.toLowerCase().includes(color.toLowerCase()) ? name : `${color} ${name}`;
}

/** Description with colour words swapped to the selected colourway. */
export function colourwayText(text: string, color: string, colors: string[]): string {
  if (!color) return text;
  let out = text;
  for (const c of colors) {
    if (c.toLowerCase() === color.toLowerCase()) continue;
    out = out.replace(new RegExp(`\\b${c}\\b`, "gi"), (match) =>
      match[0] === match[0].toUpperCase()
        ? color[0].toUpperCase() + color.slice(1)
        : color.toLowerCase(),
    );
  }
  return out;
}

/** Variants of one colour in XS→XL (then shoe) order, everywhere. */
export const sortBySize = <T extends { size: string }>(variants: T[]): T[] =>
  [...variants].sort((a, b) => SIZE_ORDER.indexOf(a.size) - SIZE_ORDER.indexOf(b.size));
