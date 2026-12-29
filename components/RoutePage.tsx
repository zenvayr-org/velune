"use client";

import { ArrowRight, Bookmark } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import ProductCard from "@/components/ui/ProductCard";
import { money } from "@/lib/format";
import { lookTotal, mockLooks, productById } from "@/lib/mock-data";
import type { Product } from "@/lib/types";
import { useVeluneStore } from "@/store/useVeluneStore";
import {
  STORE_API_ENABLED, StoreApiError, customerApi,
  type SavedLookRevalidation,
} from "@/lib/api/store-client";
import { syncCartFromServer } from "@/lib/api/server-state";
import { useCatalog } from "@/lib/useCatalog";
import { PersonalizedSection } from "@/components/ai/RecommendationRail";
import { COLOURWAY_FILTERS, RUNWAY_PORTRAIT } from "@/lib/assets";

const container = "mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-10";

/**
 * Elegant destination pages for Step 2 navigation. Each route is honest
 * about which later step completes it; none fakes full catalog, Atelier
 * or account functionality.
 */
export function RouteShell({
  eyebrow,
  intro,
  stepNote,
  children,
}: {
  eyebrow: string;
  title: string;
  italic?: string;
  intro: string;
  stepNote: string;
  children?: ReactNode;
}) {
  return (
    <main className="overflow-x-clip">
      <section className={`${container} pt-24 pb-16 sm:pt-28 sm:pb-20`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-4">
          <h1 className="text-[26px] font-normal tracking-[-0.01em] sm:text-[32px]">{eyebrow}</h1>
          <p className="text-[13px] text-ink-muted">{stepNote}</p>
        </div>
        <p className="sr-only">{intro}</p>
        {children}
      </section>
    </main>
  );
}

export function ProductGrid({ products }: { products: Product[] }) {
  if (products.length === 0) {
    return (
      <p className="mt-12 text-sm text-ink-muted">
        No pieces in this edit yet — browse the full catalog.
      </p>
    );
  }
  return (
    <div className="mt-8 grid grid-cols-2 gap-x-2 gap-y-10 md:grid-cols-3 xl:grid-cols-4">
      {products.map((product) => (
        <ProductCard key={product.id} product={product} />
      ))}
    </div>
  );
}

export function BackHomeCta({ label = "Back to the homepage" }: { label?: string }) {
  return (
    <Link
      href="/"
      className="mt-10 inline-flex h-11 items-center gap-2 rounded-[3px] bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson"
    >
      {label}
      <ArrowRight className="size-4" strokeWidth={1.8} />
    </Link>
  );
}

export function SavedLooksContent() {
  const savedLooks = useVeluneStore((s) => s.savedLooks);
  const toggleSavedLook = useVeluneStore((s) => s.toggleSavedLook);
  const savedOutfits = useVeluneStore((s) => s.savedOutfits);
  const removeSavedOutfit = useVeluneStore((s) => s.removeSavedOutfit);
  const addToBag = useVeluneStore((s) => s.addToBag);
  const setBagOpen = useVeluneStore((s) => s.setBagOpen);
  const notify = useVeluneStore((s) => s.notify);
  const catalog = useCatalog();
  const [checks, setChecks] = useState<Record<string, SavedLookRevalidation>>({});
  const productFor = (id: string) => STORE_API_ENABLED
    ? catalog.find((p) => p.id === id)
    : productById(id);
  const addOutfit = async (outfitId: string, confirmPartial: boolean) => {
    const outfit = savedOutfits.find((o) => o.id === outfitId);
    if (!outfit) return;
    if (STORE_API_ENABLED && /^[0-9a-f-]{36}$/i.test(outfit.id)) {
      try {
        if (!confirmPartial) {
          const check = await customerApi.revalidateSavedLook(outfit.id);
          setChecks((c) => ({ ...c, [outfit.id]: check }));
          if (check.partial) {
            notify("Some pieces unavailable",
              "Review the outfit, then confirm adding the available pieces.");
            return;
          }
        }
        const added = await customerApi.addSavedLookToCart(
          outfit.id, confirmPartial);
        syncCartFromServer(added.cart);
        notify(added.revalidation.partial ? "Available pieces added" : "Outfit added to bag",
          outfit.title);
        setBagOpen(true);
      } catch (err) {
        notify("Outfit not added", err instanceof StoreApiError
          ? err.message : "Please try again.");
      }
      return;
    }
    outfit.productIds.forEach((id, i) => {
      const product = productFor(id);
      const variant = product?.variants.find(
        (v) => v.id === outfit.variantIds?.[i])
        ?? product?.variants.find((v) => v.stock > 0)
        ?? product?.variants[0];
      if (variant) addToBag(id, variant.id);
    });
    notify("Outfit added to bag", outfit.title);
    setBagOpen(true);
  };
  const totalCount = savedOutfits.length + savedLooks.length;
  return (
    <>
      <p className="mt-4 text-sm text-ink-muted">
        {totalCount} saved {totalCount === 1 ? "look" : "looks"}
      </p>
      {savedOutfits.length > 0 && (
        <div className="mt-6 grid grid-cols-1 gap-x-2 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {savedOutfits.map((outfit) => {
            const pieces = outfit.productIds
              .map((id) => productFor(id))
              .filter((p): p is Product => Boolean(p));
            return (
              <article key={outfit.id} className="min-w-0">
                <div className="relative grid aspect-[3/4] grid-cols-2 gap-0.5 overflow-hidden bg-product">
                  {pieces.slice(0, 4).map((product) => (
                    <Link
                      key={product.id}
                      href={`/products/${product.slug}`}
                      aria-label={`View ${product.name}`}
                      className="bg-cover bg-center"
                      style={{
                        backgroundImage: `url("${product.images[0]?.src}")`,
                        backgroundSize: product.images[0]?.crop?.size ?? "cover",
                        backgroundPosition: product.images[0]?.crop?.position ?? "center",
                        filter: product.images[0]?.filter,
                      }}
                    />
                  ))}
                  <button
                    type="button"
                    aria-label={`Remove ${outfit.title}`}
                    onClick={() => removeSavedOutfit(outfit.id)}
                    className="absolute top-2 right-2 grid size-9 cursor-pointer place-items-center bg-white/90 transition hover:text-crimson"
                  >
                    <Bookmark className="size-4.5 fill-ink" strokeWidth={1.5} />
                  </button>
                </div>
                <div className="flex items-baseline justify-between gap-3 pt-2.5">
                  <h3 className="min-w-0 truncate text-[15px] font-medium">{outfit.title}</h3>
                  <span className="text-[15px]">{money(outfit.total)}</span>
                </div>
                <p className="pt-0.5 text-[13px] text-ink-muted">
                  {outfit.productIds.length} pieces ·{" "}
                  {outfit.source === "atelier" ? "AI Atelier" : "Personal stylist"}
                </p>
                {checks[outfit.id]?.partial && (
                  <div role="status" className="mt-3 border border-line px-4 py-3 text-sm text-ink-soft">
                    Unavailable now: {checks[outfit.id].items
                      .filter((i) => !i.available)
                      .map((i) => `${i.product_slug} (${i.reason ?? "out of stock"})`)
                      .join(", ")}. Available total {money(checks[outfit.id].total_minor / 100)}.
                  </div>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void addOutfit(outfit.id, false)}
                    className="inline-flex h-10 cursor-pointer items-center rounded-[2px] bg-ink px-4 text-sm font-medium text-white transition hover:bg-crimson"
                  >
                    Add to bag
                  </button>
                  {checks[outfit.id]?.partial && (
                    <button
                      type="button"
                      onClick={() => void addOutfit(outfit.id, true)}
                      className="inline-flex h-10 cursor-pointer items-center border border-line px-4 text-sm font-medium transition hover:border-ink"
                    >
                      Add available only
                    </button>
                  )}
                  <Link
                    href="/atelier"
                    className="inline-flex h-10 items-center border border-line px-4 text-sm font-medium transition hover:border-ink"
                  >
                    Open in Atelier
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <h2 className="mt-14 border-t border-line pt-8 text-[22px] font-normal">
        Atelier colourways
      </h2>
      <div className="mt-6 grid grid-cols-1 gap-x-2 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
        {mockLooks.map((look) => {
          const saved = savedLooks.includes(look.id);
          return (
            <article key={look.id} className="min-w-0">
              <div className="relative aspect-[3/4] overflow-hidden bg-product">
                <div
                  role="img"
                  aria-label={`${look.name} runway look`}
                  className="absolute inset-0 bg-cover bg-[center_18%]"
                  style={{
                    backgroundImage: `url("${RUNWAY_PORTRAIT}")`,
                    filter: COLOURWAY_FILTERS[look.id],
                  }}
                />
                <button
                  type="button"
                  aria-pressed={saved}
                  aria-label={saved ? `Remove ${look.name} look` : `Save ${look.name} look`}
                  onClick={() => {
                    toggleSavedLook(look.id);
                    notify(saved ? "Removed from saved looks" : "Saved look", look.name);
                  }}
                  className="absolute top-2 right-2 grid size-9 cursor-pointer place-items-center bg-white/90 transition hover:text-crimson"
                >
                  <Bookmark className={`size-4.5 ${saved ? "fill-ink" : ""}`} strokeWidth={1.5} />
                </button>
              </div>
              <div className="flex items-baseline justify-between gap-3 pt-2.5">
                <h3 className="text-[15px] font-medium">{look.name} look</h3>
                <span className="text-[15px]">{money(lookTotal(look))}</span>
              </div>
              <p className="pt-0.5 text-[13px] text-ink-muted">
                Blazer, trousers &amp; mini tote · 3 pieces
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link
                  href={`/atelier?look=${look.id}`}
                  className="inline-flex h-10 items-center rounded-[2px] bg-ink px-4 text-sm font-medium text-white transition hover:bg-crimson"
                >
                  Open in Atelier
                </Link>
                <button
                  type="button"
                  aria-pressed={saved}
                  onClick={() => {
                    toggleSavedLook(look.id);
                    notify(saved ? "Removed from saved looks" : "Saved look", look.name);
                  }}
                  className="inline-flex h-10 cursor-pointer items-center border border-line px-4 text-sm font-medium transition hover:border-ink"
                >
                  {saved ? "Saved" : "Save look"}
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {STORE_API_ENABLED && (
        <>
          <h2 className="mt-14 border-t border-line pt-8 text-[22px] font-normal">
            Outfit suggestions
          </h2>
          <div className="mt-6">
            <PersonalizedSection limit={4} />
          </div>
        </>
      )}
    </>
  );
}
