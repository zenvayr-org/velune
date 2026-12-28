"use client";

import { SlidersHorizontal, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Drawer } from "@/components/ui/Dialog";
import ProductCard from "@/components/ui/ProductCard";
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

const container = "mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-10";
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
  title,
  italic,
  intro,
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
              className={`block w-full cursor-pointer rounded-full px-4 py-2 text-left text-sm transition ${
                active ? "bg-ink text-ivory" : "bg-white/60 text-ink-soft hover:bg-white"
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
                className={`size-9 cursor-pointer rounded-full border-2 ring-1 ring-ink/15 transition ${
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
                className={`h-9 min-w-10 cursor-pointer rounded-full px-3 text-sm transition ${
                  active ? "bg-ink text-ivory" : "bg-white/60 text-ink-soft hover:bg-white"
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
          className="h-11 w-full cursor-pointer rounded-full bg-ink text-sm font-medium text-ivory transition hover:bg-crimson"
        >
          Clear all filters ({activeCount})
        </button>
      )}
    </div>
  );

  return (
    <main className="overflow-x-clip">
      <section className={`${container} pt-36 pb-20 sm:pt-44`}>
        <p className="eyebrow flex items-center gap-2 text-ink-muted">
          <Sparkles className="size-4" strokeWidth={1.5} />
          {eyebrow}
        </p>
        <h1 className="display-title mt-4 max-w-3xl text-[52px] sm:text-[76px]">
          {title} {italic && <span className="display-italic">{italic}</span>}
        </h1>
        <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-ink-soft sm:text-base">
          {intro}
        </p>

        {showCollections && (
          <div className="mt-10 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
            {collectionCards.filter((c) => c.image.src).map((collection) => (
              <link
                key={`preload-${collection.id}`}
                rel="preload"
                as="image"
                href={collection.image.src}
              />
            ))}
            {collectionCards.map((collection) => (
              <Link
                key={collection.id}
                href={`/collections?collection=${encodeURIComponent(collection.name)}`}
                className="group relative block overflow-hidden rounded-[1.5rem]"
              >
                <div
                  role="img"
                  aria-label={collection.image.alt}
                  className="aspect-[16/10] w-full bg-[#d9c3d4] bg-cover transition duration-700 group-hover:scale-[1.05]"
                  style={{
                    backgroundImage: `url("${collection.image.src}")`,
                    backgroundPosition: collection.image.position ?? "center",
                    filter: collection.image.filter,
                  }}
                />
                <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-ink/55 via-transparent to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-5 text-ivory">
                  <p className="font-display text-[24px] leading-tight">{collection.name}</p>
                  <p className="mt-1 text-[13px] text-ivory/85">{collection.tagline}</p>
                </div>
              </Link>
            ))}
          </div>
        )}

        <div className="mt-12 grid gap-10 lg:grid-cols-[250px_1fr]">
          <aside className="hidden lg:block" aria-label="Product filters">
            <div className="glass-panel sticky top-28 max-h-[calc(100svh-8.5rem)] overflow-y-auto rounded-[1.5rem] p-6 [scrollbar-width:thin]">{filterPanel}</div>
          </aside>

          <div id="catalog-results" className="scroll-mt-32">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-ink-soft" role="status">
                {resultCount} {resultCount === 1 ? "piece" : "pieces"}
                {activeCount > 0 && ` · ${activeCount} filter${activeCount === 1 ? "" : "s"} active`}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full bg-ink px-5 text-sm font-medium text-ivory transition hover:bg-crimson lg:hidden"
                >
                  <SlidersHorizontal className="size-4" strokeWidth={1.6} />
                  Filters{activeCount > 0 ? ` (${activeCount})` : ""}
                </button>
                <label className="flex items-center gap-2 text-sm text-ink-soft">
                  Sort
                  <select
                    value={filters.sort}
                    onChange={(e) => update({ ...filters, sort: e.target.value as SortKey })}
                    className="h-11 cursor-pointer rounded-full border border-white/80 bg-white/70 px-4 text-sm text-ink backdrop-blur"
                  >
                    {SORT_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            {filterChips.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {filterChips.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={chip.clear}
                    aria-label={`Remove filter ${chip.label}`}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-medium text-ivory transition hover:bg-crimson"
                  >
                    {chip.label}
                    <X className="size-3.5" strokeWidth={1.8} />
                  </button>
                ))}
                <button
                  type="button"
                  onClick={clearAll}
                  className="h-9 cursor-pointer rounded-full px-3 text-[13px] font-medium text-crimson underline-offset-4 transition hover:underline"
                >
                  Clear all
                </button>
              </div>
            )}

            {STORE_API_ENABLED && serverState === "loading"
              && results.length === 0 ? (
              <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 xl:grid-cols-3 2xl:grid-cols-4"
                role="status" aria-label="Loading pieces">
                {Array.from({ length: 8 }, (_, i) => (
                  <ProductCardSkeleton key={i} />
                ))}
              </div>
            ) : STORE_API_ENABLED && serverState === "error" ? (
              <div role="alert" className="glass-panel mt-10 rounded-[1.5rem] p-10 text-center">
                <p className="font-display text-[30px]">The catalog <span className="display-italic">could not load.</span></p>
                <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-ink-soft">
                  {serverError} No demo pieces are shown in place of the live catalog.
                </p>
                <button type="button" onClick={() => { setServerState("loading"); setRetryNonce((n) => n + 1); }}
                  className="mt-6 h-11 cursor-pointer rounded-full bg-ink px-7 text-sm font-medium text-ivory transition hover:bg-crimson">
                  Retry
                </button>
              </div>
            ) : results.length === 0 ? (
              <div className="glass-panel mt-10 rounded-[1.5rem] p-10 text-center">
                <p className="font-display text-[30px]">No pieces match <span className="display-italic">that edit.</span></p>
                <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-ink-soft">
                  Try removing a filter or two — the full catalog is one clear away.
                </p>
                <button
                  type="button"
                  onClick={clearAll}
                  className="mt-6 h-11 cursor-pointer rounded-full bg-ink px-7 text-sm font-medium text-ivory transition hover:bg-crimson"
                >
                  Clear all filters
                </button>
              </div>
            ) : (
              <>
                <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 xl:grid-cols-3 2xl:grid-cols-4">
                  {(STORE_API_ENABLED ? results : results.slice(0, visible)).map((product) => (
                    <ProductCard key={product.id} product={product} />
                  ))}
                </div>
                {(STORE_API_ENABLED
                    ? results.length < resultCount
                    : visible < results.length) && (
                  <div className="mt-12 text-center">
                    <button
                      type="button"
                      onClick={() => STORE_API_ENABLED
                        ? void loadMoreServer()
                        : setVisible((v) => v + PAGE_SIZE)}
                      className="h-12 cursor-pointer rounded-full bg-ink px-8 text-sm font-medium text-ivory transition hover:bg-crimson"
                    >
                      Load more · {(STORE_API_ENABLED
                        ? resultCount - results.length
                        : results.length - visible)} remaining
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </section>

      <Drawer open={drawerOpen} title="Filters" onClose={() => setDrawerOpen(false)}>
        {filterPanel}
        <button
          type="button"
          onClick={() => {
            setDrawerOpen(false);
            requestAnimationFrame(scrollToResults);
          }}
          className="mt-7 h-12 w-full cursor-pointer rounded-full bg-crimson text-sm font-medium text-ivory transition hover:bg-ink"
        >
          Show {resultCount} {resultCount === 1 ? "piece" : "pieces"}
        </button>
      </Drawer>
    </main>
  );
}

function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="eyebrow mb-3 text-ink-muted">{title}</legend>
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
      className={`flex items-center gap-2.5 rounded-full px-3 py-1.5 text-sm text-ink-soft transition ${
        disabled ? "cursor-default bg-white/50 font-medium" : "cursor-pointer hover:bg-white/60"
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="size-4 accent-[#ac1024]"
      />
      {label}
      {disabled && <span className="text-[11px] tracking-wide text-ink-muted">this page</span>}
    </label>
  );
}
