"use client";

import { SlidersHorizontal, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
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
import { mockCollections, mockProducts } from "@/lib/mock-data";
import type { Product } from "@/lib/types";

const container = "mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-10";
const PAGE_SIZE = 12;

export interface CatalogBase {
  /** Restrict the page to a gender (unisex pieces included). */
  gender?: "men" | "women";
  category?: string;
  flag?: "isNew" | "isTrending";
}

function baseProducts(base: CatalogBase): Product[] {
  return mockProducts.filter((p) => {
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

  const scoped = useMemo(() => baseProducts(base), [base.gender, base.category, base.flag]); // eslint-disable-line react-hooks/exhaustive-deps
  const facets = useMemo(() => catalogFacets(scoped), [scoped]);
  const results = useMemo(() => applyFilters(scoped, filters), [scoped, filters]);
  const activeCount = activeFilterCount(filters);

  const update = (next: CatalogFilters) => {
    setFilters(next);
    setVisible(PAGE_SIZE);
    const query = serializeFilters(next);
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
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
    update({ ...filters, category: [], gender: [], color: [], size: [], fabric: [], occasion: [], collection: [], minPrice: null, maxPrice: null, inStockOnly: false });

  const chips: { label: string; clear: () => void }[] = [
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
  ];

  const filterPanel = (
    <div className="space-y-7">
      <FilterGroup title="Category">
        {facets.category.map((value) => (
          <CheckRow
            key={value}
            label={value}
            checked={filters.category.includes(value)}
            onChange={() => toggle("category", value)}
          />
        ))}
      </FilterGroup>
      {!base.gender && (
        <FilterGroup title="Gender">
          {facets.gender.map((value) => (
            <CheckRow
              key={value}
              label={value[0].toUpperCase() + value.slice(1)}
              checked={filters.gender.includes(value)}
              onChange={() => toggle("gender", value)}
            />
          ))}
        </FilterGroup>
      )}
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
                className={`size-9 cursor-pointer rounded-full border-2 transition ${
                  active ? "scale-110 border-ink" : "border-white/90"
                }`}
                style={{ background: colorHex }}
              />
            );
          })}
        </div>
        {filters.color.length > 0 && (
          <p className="pt-1 text-[13px] text-ink-muted">{filters.color.join(", ")}</p>
        )}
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
            {mockCollections.map((collection) => (
              <Link
                key={collection.id}
                href={`/collections?collection=${encodeURIComponent(collection.name)}`}
                className="group relative block overflow-hidden rounded-[1.5rem]"
              >
                <div
                  role="img"
                  aria-label={collection.image.alt}
                  className="aspect-[16/10] w-full bg-cover bg-center transition duration-700 group-hover:scale-[1.05]"
                  style={{
                    backgroundImage: `url("${collection.image.src}")`,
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
            <div className="glass-panel sticky top-28 rounded-[1.5rem] p-6">{filterPanel}</div>
          </aside>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-ink-soft" role="status">
                {results.length} {results.length === 1 ? "piece" : "pieces"}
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

            {chips.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {chips.map((chip) => (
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

            {results.length === 0 ? (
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
                  {results.slice(0, visible).map((product) => (
                    <ProductCard key={product.id} product={product} />
                  ))}
                </div>
                {visible < results.length && (
                  <div className="mt-12 text-center">
                    <button
                      type="button"
                      onClick={() => setVisible((v) => v + PAGE_SIZE)}
                      className="h-12 cursor-pointer rounded-full bg-ink px-8 text-sm font-medium text-ivory transition hover:bg-crimson"
                    >
                      Load more · {results.length - visible} remaining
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
          onClick={() => setDrawerOpen(false)}
          className="mt-7 h-12 w-full cursor-pointer rounded-full bg-crimson text-sm font-medium text-ivory transition hover:bg-ink"
        >
          Show {results.length} {results.length === 1 ? "piece" : "pieces"}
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
}: {
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 rounded-full px-3 py-1.5 text-sm text-ink-soft transition hover:bg-white/60">
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        className="size-4 accent-[#ac1024]"
      />
      {label}
    </label>
  );
}
