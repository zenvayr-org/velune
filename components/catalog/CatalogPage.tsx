"use client";

import { ArrowDown, Plus, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Drawer } from "@/components/ui/Dialog";
import ProductCard from "@/components/ui/ProductCard";
import CollectionsLookbook from "@/components/catalog/CollectionsLookbook";
import {
  activeFilterCount,
  applyFilters,
  catalogFacets,
  parseFilters,
  serializeFilters,
  type CatalogFilters,
  type SortKey,
} from "@/lib/catalog";
import { money } from "@/lib/format";
import { STORE_API_ENABLED, storeApi } from "@/lib/api/store-client";
import { mockCollections } from "@/lib/mock-data";
import { useCatalog, useRemoteCollections } from "@/lib/useCatalog";
import { ProductCardSkeleton } from "@/components/ui/Skeleton";
import type { Product } from "@/lib/types";

const container = "w-full px-2.5 sm:px-4";
const PAGE_SIZE = 12;

export interface CatalogBase {
  /** Restrict the page to a gender (unisex pieces included). */
  gender?: "men" | "women";
  category?: string;
  flag?: "isNew" | "isTrending";
}

function baseProducts(base: CatalogBase, all: Product[]): Product[] {
  return all.filter((p) => {
    if (base.gender && p.gender !== base.gender && p.gender !== "unisex") return false;
    if (base.category && p.category !== base.category) return false;
    if (base.flag && !p[base.flag]) return false;
    return true;
  });
}

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "featured", label: "Featured" },
  { value: "newest", label: "Newest" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
  { value: "name", label: "Name A–Z" },
];

const PRICE_BUCKETS: { label: string; min: number | null; max: number | null }[] = [
  { label: "All prices", min: null, max: null },
  { label: "Under $150", min: null, max: 149 },
  { label: "$150 – $250", min: 150, max: 250 },
  { label: "$250 – $400", min: 251, max: 400 },
  { label: "Over $400", min: 401, max: null },
];

/**
 * Catalog page (Step 3): reusable product grid with functional filters
 * synchronized to the URL, sorting, load more, active-filter chips and a
 * mobile filter drawer. Used by collections/men/women/new-arrivals/
 * accessories/footwear/trending with different base scopes.
 */
export default function CatalogPage({
  eyebrow,
  base = {},
  showCollections = false,
  initialQuery = "",
}: {
  eyebrow: string;
  title: string;
  italic?: string;
  intro: string;
  base?: CatalogBase;
  showCollections?: boolean;
  /** URL query string from the server page; filters initialize from it. */
  initialQuery?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [filters, setFilters] = useState<CatalogFilters>(() =>
    parseFilters(new URLSearchParams(initialQuery)),
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [visible, setVisible] = useState(PAGE_SIZE);

  // Keep filters in sync when the URL changes outside this component
  // (back/forward, collection-card links). Pages no longer remount on
  // query change, so the mobile filter drawer stays open while filtering.
  const [prevQuery, setPrevQuery] = useState(initialQuery);
  if (prevQuery !== initialQuery) {
    setPrevQuery(initialQuery);
    const next = parseFilters(new URLSearchParams(initialQuery));
    if (serializeFilters(next) !== serializeFilters(filters)) setFilters(next);
  }

  const scrollToResults = () => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("catalog-results")?.scrollIntoView({
      behavior: reduce ? "auto" : "smooth",
      block: "start",
    });
  };

  const catalog = useCatalog();
  const scoped = useMemo(() => baseProducts(base, catalog), [base, catalog]);
  const facets = useMemo(() => catalogFacets(scoped), [scoped]);
  const demoResults = useMemo(() => applyFilters(scoped, filters), [scoped, filters]);
  const activeCount = activeFilterCount(filters);

  // Phase 7.1 API mode: filters/sort/pagination run on FastAPI against
  // the real database. Obsolete responses are aborted; an out-of-range
  // page resets to page 1; errors show a retry, never mock products.
  const initialPage = Math.max(1,
    Number(new URLSearchParams(initialQuery).get("page")) || 1);
  const [serverItems, setServerItems] = useState<Product[]>([]);
  const [serverTotal, setServerTotal] = useState(0);
  const [pagesLoaded, setPagesLoaded] = useState(0);
  const [serverState, setServerState] =
    useState<"loading" | "ready" | "error">("loading");
  const [serverError, setServerError] = useState("");
  const [retryNonce, setRetryNonce] = useState(0);
  const requestGen = useRef(0);
  const filterKey = serializeFilters(filters);
  const baseKey = JSON.stringify(base);

  const serverQuery = (page: number) => {
    const genders = base.gender
      ? [base.gender, "unisex"].filter(
          (g) => !filters.gender.length || filters.gender.includes(g))
      : filters.gender;
    return {
      category: base.category ? [base.category] : filters.category,
      collection: filters.collection,
      gender: genders,
      fabric: filters.fabric, occasion: filters.occasion,
      color: filters.color, size: filters.size,
      minPriceMinor: filters.minPrice !== null ? filters.minPrice * 100 : null,
      maxPriceMinor: filters.maxPrice !== null ? filters.maxPrice * 100 : null,
      inStock: filters.inStockOnly,
      isNew: base.flag === "isNew" ? true : undefined,
      isTrending: base.flag === "isTrending" || filters.trendingOnly
        ? true : undefined,
      sort: filters.sort, page, pageSize: PAGE_SIZE,
    };
  };

  useEffect(() => {
    if (!STORE_API_ENABLED) return;
    const gen = ++requestGen.current;
    const controller = new AbortController();
    (async () => {
      try {
        const first = await storeApi.listProductsPage(
          serverQuery(1), controller.signal);
        if (gen !== requestGen.current) return;
        let items = first.items;
        let loaded = 1;
        const wanted = Math.min(initialPage,
          Math.max(1, Math.ceil(first.total / PAGE_SIZE)));
        for (let page = 2; page <= wanted; page++) {
          const next = await storeApi.listProductsPage(
            serverQuery(page), controller.signal);
          if (gen !== requestGen.current) return;
          items = [...items, ...next.items];
          loaded = page;
        }
        setServerItems(items);
        setServerTotal(first.total);
        setPagesLoaded(loaded);
        setServerState("ready");
        setServerError("");
        if (initialPage > wanted) {
          const query = serializeFilters(filters);
          router.replace(query ? `${pathname}?${query}` : pathname,
            { scroll: false });
        }
      } catch (err) {
        if (gen !== requestGen.current
            || (err as Error)?.name === "AbortError") return;
        setServerState("error");
        setServerError(err instanceof Error
          ? err.message : "Catalog could not be loaded.");
      }
    })();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, baseKey, retryNonce]);

  const loadMoreServer = async () => {
    const gen = ++requestGen.current;
    const controller = new AbortController();
    try {
      const next = await storeApi.listProductsPage(
        serverQuery(pagesLoaded + 1), controller.signal);
      if (gen !== requestGen.current) return;
      setServerItems((items) => [...items, ...next.items]);
      setServerTotal(next.total);
      setPagesLoaded(pagesLoaded + 1);
      const params = new URLSearchParams(serializeFilters(filters));
      params.set("page", String(pagesLoaded + 1));
      router.replace(`${pathname}?${params}`, { scroll: false });
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return;
      setServerState("error");
      setServerError(err instanceof Error
        ? err.message : "More pieces could not be loaded.");
    }
  };

  const results = STORE_API_ENABLED ? serverItems : demoResults;
  const resultCount = STORE_API_ENABLED ? serverTotal : demoResults.length;
  const remoteCollections = useRemoteCollections();
  const collectionCards = STORE_API_ENABLED
    ? (remoteCollections ?? []).map((c) => ({
        id: c.slug, name: c.name, tagline: c.tagline ?? "",
        image: { src: c.image_src ?? "", alt: c.image_alt ?? c.name,
          position: undefined as string | undefined,
          filter: undefined as string | undefined },
      }))
    : mockCollections;

  const update = (next: CatalogFilters) => {
    if (STORE_API_ENABLED) setServerState("loading");
    setFilters(next);
    setVisible(PAGE_SIZE);
    const query = serializeFilters(next);
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
    // Bring the results back into view when filtering from low in the
    // sidebar (Step 3 polish). Not on first load, and not while the
    // mobile drawer is open — that scrolls when the drawer closes.
    if (!drawerOpen) requestAnimationFrame(scrollToResults);
  };

  const toggle = (key: keyof CatalogFilters, value: string) => {
    const current = filters[key] as string[];
    update({
      ...filters,
      [key]: current.includes(value)
        ? current.filter((v) => v !== value)
        : [...current, value],
    });
  };

  const clearAll = () =>
    update({ ...filters, category: [], gender: [], color: [], size: [], fabric: [], occasion: [], collection: [], minPrice: null, maxPrice: null, inStockOnly: false, trendingOnly: false });

  const filterChips: { label: string; clear: () => void }[] = [
    ...(["category", "gender", "color", "size", "fabric", "occasion", "collection"] as const).flatMap(
      (key) =>
        filters[key].map((value) => ({
          label: value,
          clear: () => toggle(key, value),
        })),
    ),
    ...(filters.minPrice !== null || filters.maxPrice !== null
      ? [
          {
            label: `${filters.minPrice !== null ? money(filters.minPrice) : "Any"} – ${
              filters.maxPrice !== null ? money(filters.maxPrice) : "Any"
            }`,
            clear: () => update({ ...filters, minPrice: null, maxPrice: null }),
          },
        ]
      : []),
    ...(filters.inStockOnly
      ? [{ label: "In stock", clear: () => update({ ...filters, inStockOnly: false }) }]
      : []),
    ...(filters.trendingOnly
      ? [{ label: "Trending", clear: () => update({ ...filters, trendingOnly: false }) }]
      : []),
  ];

  const filterPanel = (
    <div className="space-y-6">
      <FilterGroup title="Category">
        {base.category ? (
          // Scoped page (e.g. /footwear): show the scope as checked and
          // locked instead of an unchecked box (Step 3 polish).
          <CheckRow label={base.category} checked disabled onChange={() => {}} />
        ) : (
          facets.category.map((value) => (
            <CheckRow
              key={value}
              label={value}
              checked={filters.category.includes(value)}
              onChange={() => toggle("category", value)}
            />
          ))
        )}
      </FilterGroup>
      <FilterGroup title="Gender">
        {base.gender ? (
          <CheckRow
            label={`${base.gender[0].toUpperCase() + base.gender.slice(1)} + unisex`}
            checked
            disabled
            onChange={() => {}}
          />
        ) : (
          facets.gender.map((value) => (
            <CheckRow
              key={value}
              label={value[0].toUpperCase() + value.slice(1)}
              checked={filters.gender.includes(value)}
              onChange={() => toggle("gender", value)}
            />
          ))
        )}
      </FilterGroup>
      <FilterGroup title="Collection">
        {facets.collection.map((value) => (
          <CheckRow
            key={value}
            label={value}
            checked={filters.collection.includes(value)}
            onChange={() => toggle("collection", value)}
          />
        ))}
      </FilterGroup>
      <FilterGroup title="Price">
        {PRICE_BUCKETS.map((bucket) => {
          const active = filters.minPrice === bucket.min && filters.maxPrice === bucket.max;
          return (
            <button
              key={bucket.label}
              type="button"
              aria-pressed={active}
              onClick={() => update({ ...filters, minPrice: bucket.min, maxPrice: bucket.max })}
              className={`block w-full cursor-pointer border px-3.5 py-2 text-left text-sm transition duration-150 ${
                active ? "border-ink bg-ink text-white" : "border-line bg-white text-ink hover:border-ink"
              }`}
            >
              {bucket.label}
            </button>
          );
        })}
      </FilterGroup>
      <FilterGroup title="Colour">
        <div className="flex flex-wrap gap-2">
          {facets.color.map(({ color, colorHex }) => {
            const active = filters.color.includes(color);
            return (
              <button
                key={color}
                type="button"
                aria-pressed={active}
                aria-label={`Filter by colour ${color}`}
                title={color}
                onClick={() => toggle("color", color)}
                className={`size-9 cursor-pointer border-2 ring-1 ring-ink/15 transition duration-150 ${
                  active ? "scale-110 border-ink" : "border-white/90"
                }`}
                style={{ background: colorHex }}
              />
            );
          })}
        </div>
        <p className="pt-1 text-[13px] text-ink-muted" aria-live="polite">
          {filters.color.length > 0 ? filters.color.join(", ") : "All colours"}
        </p>
      </FilterGroup>
      <FilterGroup title="Size">
        <div className="flex flex-wrap gap-2">
          {facets.size.map((value) => {
            const active = filters.size.includes(value);
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => toggle("size", value)}
                className={`h-11 min-w-11 cursor-pointer border px-3 text-sm transition duration-150 ${
                  active ? "border-ink bg-ink text-white" : "border-line bg-white text-ink hover:border-ink"
                }`}
              >
                {value}
              </button>
            );
          })}
        </div>
      </FilterGroup>
      <FilterGroup title="Fabric">
        {facets.fabric.map((value) => (
          <CheckRow
            key={value}
            label={value}
            checked={filters.fabric.includes(value)}
            onChange={() => toggle("fabric", value)}
          />
        ))}
      </FilterGroup>
      <FilterGroup title="Occasion">
        {facets.occasion.map((value) => (
          <CheckRow
            key={value}
            label={value[0].toUpperCase() + value.slice(1)}
            checked={filters.occasion.includes(value)}
            onChange={() => toggle("occasion", value)}
          />
        ))}
      </FilterGroup>
      <FilterGroup title="Availability">
        <CheckRow
          label="In stock only"
          checked={filters.inStockOnly}
          onChange={() => update({ ...filters, inStockOnly: !filters.inStockOnly })}
        />
      </FilterGroup>
      {activeCount > 0 && (
        <button
          type="button"
          onClick={clearAll}
          className="h-11 w-full cursor-pointer bg-ink text-sm text-white transition duration-150 hover:bg-burgundy"
        >
          Clear all filters ({activeCount})
        </button>
      )}
    </div>
  );

  const loading = STORE_API_ENABLED && serverState === "loading";
  const showLookbook = showCollections && activeCount === 0;
  const categories = base.category ? [base.category] : facets.category;
  const gridClass =
    "grid grid-cols-2 gap-x-2 gap-y-10 md:grid-cols-3 xl:grid-cols-4";

  return (
    <main className="overflow-x-clip bg-white">
      {showLookbook && <CollectionsLookbook collections={collectionCards} />}

      {/* Category / filter toolbar (Image 3) */}
      <div
        className={`sticky z-30 border-b border-line bg-white ${
          showLookbook ? "top-[68px] lg:top-0" : "top-[68px]"
        }`}
      >
        <div className={`${container} flex min-h-14 flex-wrap items-center gap-x-6 gap-y-1 py-2 sm:min-h-16`}>
          <h1 className="flex items-baseline gap-3 text-[22px] font-normal tracking-[-0.01em] sm:text-[26px]">
            {eyebrow}
            <span className="text-[13px] text-ink-muted" role="status">
              {loading && results.length === 0
                ? "Loading…"
                : `${resultCount} ${resultCount === 1 ? "piece" : "pieces"}`}
            </span>
          </h1>
          <nav aria-label="Categories"
            className="order-3 flex w-full items-center gap-6 overflow-x-auto pb-1 sm:order-none sm:w-auto sm:flex-1 sm:justify-center sm:pb-0">
            <button type="button" aria-pressed={filters.category.length === 0}
              onClick={() => update({ ...filters, category: [] })}
              className={`shrink-0 cursor-pointer py-1.5 text-[15px] transition duration-150 ${
                filters.category.length === 0
                  ? "underline underline-offset-[6px]"
                  : "text-ink hover:text-ink-muted"
              }`}>
              All
            </button>
            {categories.map((value) => {
              const active = filters.category.includes(value);
              return (
                <button key={value} type="button" aria-pressed={active}
                  onClick={() =>
                    update({ ...filters, category: active ? [] : [value] })}
                  className={`shrink-0 cursor-pointer py-1.5 text-[15px] transition duration-150 ${
                    active
                      ? "underline underline-offset-[6px]"
                      : "text-ink hover:text-ink-muted"
                  }`}>
                  {value}
                </button>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-6 sm:ml-0">
            <button type="button" onClick={() => setDrawerOpen(true)}
              aria-haspopup="dialog"
              className="flex cursor-pointer items-center gap-1.5 py-1.5 text-[15px] transition duration-150 hover:text-ink-muted">
              Filter{activeCount > 0 ? ` (${activeCount})` : ""}
              <Plus className="size-4" strokeWidth={1.5} />
            </button>
            <label className="flex cursor-pointer items-center gap-1 text-[15px]">
              <span aria-hidden>Sort</span>
              <select value={filters.sort} aria-label="Sort products"
                onChange={(e) => update({ ...filters, sort: e.target.value as SortKey })}
                className="max-w-[7.5rem] cursor-pointer appearance-none truncate bg-transparent py-1.5 text-[15px] text-ink-soft outline-none">
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ArrowDown className="-ml-1 size-4 shrink-0" strokeWidth={1.5} aria-hidden />
            </label>
          </div>
        </div>
      </div>

      <section id="catalog-results" className={`${container} scroll-mt-36 pt-4 pb-20`}>
        {filterChips.length > 0 && (
          <div className="mb-5 flex flex-wrap items-center gap-2">
            {filterChips.map((chip) => (
              <button key={chip.label} type="button" onClick={chip.clear}
                aria-label={`Remove filter ${chip.label}`}
                className="inline-flex h-10 cursor-pointer items-center gap-1.5 border border-ink bg-ink px-3 text-[13px] text-white transition duration-150 hover:bg-burgundy">
                {chip.label}
                <X className="size-3.5" strokeWidth={1.5} />
              </button>
            ))}
            <button type="button" onClick={clearAll}
              className="h-10 cursor-pointer px-2 text-[13px] underline-offset-4 transition duration-150 hover:underline">
              Clear all
            </button>
          </div>
        )}

        {loading && results.length === 0 ? (
          <div className={gridClass} role="status" aria-label="Loading pieces">
            {Array.from({ length: 8 }, (_, i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </div>
        ) : STORE_API_ENABLED && serverState === "error" ? (
          <div role="alert" className="max-w-xl border border-line p-8">
            <p className="text-[22px]">The catalog could not load.</p>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">
              {serverError} No demo pieces are shown in place of the live catalog.
            </p>
            <button type="button"
              onClick={() => { setServerState("loading"); setRetryNonce((n) => n + 1); }}
              className="mt-5 h-11 cursor-pointer bg-ink px-7 text-sm text-white transition duration-150 hover:bg-burgundy">
              Retry
            </button>
          </div>
        ) : results.length === 0 ? (
          <div className="max-w-xl border border-line p-8">
            <p className="text-[22px]">No pieces match that edit.</p>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">
              Try removing a filter or two — the full catalog is one clear away.
            </p>
            <button type="button" onClick={clearAll}
              className="mt-5 h-11 cursor-pointer bg-ink px-7 text-sm text-white transition duration-150 hover:bg-burgundy">
              Clear all filters
            </button>
          </div>
        ) : (
          <>
            <div className={`${gridClass} ${loading ? "opacity-60" : ""}`}
              aria-busy={loading}>
              {(STORE_API_ENABLED ? results : results.slice(0, visible)).map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
            {(STORE_API_ENABLED
                ? results.length < resultCount
                : visible < results.length) && (
              <div className="mt-14 text-center">
                <button type="button"
                  onClick={() => STORE_API_ENABLED
                    ? void loadMoreServer()
                    : setVisible((v) => v + PAGE_SIZE)}
                  className="h-12 cursor-pointer border border-ink px-8 text-sm transition duration-150 hover:bg-ink hover:text-white">
                  Load more · {(STORE_API_ENABLED
                    ? resultCount - results.length
                    : results.length - visible)} remaining
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <Drawer open={drawerOpen} title="Filters" onClose={() => setDrawerOpen(false)}>
        {filterPanel}
        <button type="button"
          onClick={() => {
            setDrawerOpen(false);
            requestAnimationFrame(scrollToResults);
          }}
          className="mt-7 h-12 w-full cursor-pointer bg-ink text-sm text-white transition duration-150 hover:bg-burgundy">
          {loading && results.length === 0
            ? "Show pieces"
            : `Show ${resultCount} ${resultCount === 1 ? "piece" : "pieces"}`}
        </button>
      </Drawer>
    </main>
  );
}

function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-3 text-[15px] font-medium">{title}</legend>
      <div className="space-y-1.5">{children}</div>
    </fieldset>
  );
}

function CheckRow({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
}) {
  return (
    <label
      className={`flex items-center gap-2.5 px-1 py-1.5 text-sm transition duration-150 ${
        disabled ? "cursor-default font-medium" : "cursor-pointer hover:underline hover:underline-offset-4"
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="size-4 accent-[#651b25]"
      />
      {label}
      {disabled && <span className="text-[11px] tracking-wide text-ink-muted">this page</span>}
    </label>
  );
}
