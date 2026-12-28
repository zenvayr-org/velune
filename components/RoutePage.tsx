"use client";

import { ArrowRight, Sparkles } from "lucide-react";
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

const container = "mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-10";

/**
 * Elegant destination pages for Step 2 navigation. Each route is honest
 * about which later step completes it; none fakes full catalog, Atelier
 * or account functionality.
 */
export function RouteShell({
  eyebrow,
  title,
  italic,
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
      <section className={`${container} pt-36 pb-16 sm:pt-44 sm:pb-24`}>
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
        <p className="glass-soft mt-7 inline-block rounded-full px-5 py-2.5 text-[13px] text-ink-soft">
          {stepNote}
        </p>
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
    <div className="mt-12 grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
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
      className="mt-10 inline-flex h-11 items-center gap-2 rounded-full bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson"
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
  return (
    <>
      {savedOutfits.length > 0 && (
        <>
          <h2 className="display-title mt-12 text-[34px] sm:text-[42px]">
            Saved <span className="display-italic">outfits</span>
          </h2>
          <div className="mt-6 grid gap-5 md:grid-cols-3">
            {savedOutfits.map((outfit) => (
              <article key={outfit.id} className="glass-panel rounded-[1.5rem] p-6">
                <p className="eyebrow text-ink-muted">
                  {outfit.source === "atelier" ? "AI Atelier" : "AI stylist"}{STORE_API_ENABLED ? " · saved to your account" : " · simulated demo"}
                </p>
                <h3 className="font-display mt-3 text-[26px]">{outfit.title}</h3>
                <ul className="mt-3 space-y-1.5 text-sm text-ink-soft">
                  {outfit.productIds.map((id) => {
                    const product = productFor(id);
                    return product ? (
                      <li key={id} className="flex items-baseline justify-between gap-3">
                        <Link href={`/products/${product.slug}`} className="transition hover:text-crimson">
                          {product.name}
                        </Link>
                        <span>{money(product.price)}</span>
                      </li>
                    ) : null;
                  })}
                </ul>
                <p className="mt-3 text-sm font-medium">Total · {money(outfit.total)}</p>
                {checks[outfit.id]?.partial && (
                  <div role="status" className="mt-3 rounded-2xl bg-white/60 px-4 py-3 text-sm text-ink-soft">
                    Unavailable now: {checks[outfit.id].items
                      .filter((i) => !i.available)
                      .map((i) => `${i.product_slug} (${i.reason ?? "out of stock"})`)
                      .join(", ")}. Available total {money(checks[outfit.id].total_minor / 100)}.
                  </div>
                )}
                <div className="mt-5 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => void addOutfit(outfit.id, false)}
                    className="inline-flex h-11 cursor-pointer items-center rounded-full bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson"
                  >
                    Add outfit to bag
                  </button>
                  {checks[outfit.id]?.partial && (
                    <button
                      type="button"
                      onClick={() => void addOutfit(outfit.id, true)}
                      className="glass-soft inline-flex h-11 cursor-pointer items-center rounded-full px-5 text-sm font-medium transition hover:bg-white/70"
                    >
                      Add available pieces only
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => removeSavedOutfit(outfit.id)}
                    className="glass-soft inline-flex h-11 cursor-pointer items-center rounded-full px-5 text-sm font-medium transition hover:bg-white/70"
                  >
                    Remove
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
      <h2 className="display-title mt-14 text-[34px] sm:text-[42px]">
        Atelier <span className="display-italic">colourways</span>
      </h2>
      <div className="mt-6 grid gap-5 md:grid-cols-3">
        {mockLooks.map((look) => {
          const saved = savedLooks.includes(look.id);
          return (
            <article key={look.id} className="glass-panel rounded-[1.5rem] p-6">
              <span
                aria-hidden
                className="block size-10 rounded-full border border-white/80"
                style={{ background: look.swatch }}
              />
              <h3 className="font-display mt-4 text-[28px]">{look.name} look</h3>
              <p className="display-italic mt-1 text-[17px] text-ink-soft">
                “{look.prompt}”
              </p>
              <p className="mt-3 text-sm text-ink-muted">
                Blazer, trousers &amp; mini tote · {money(lookTotal(look))}
              </p>
              <div className="mt-5 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  aria-pressed={saved}
                  onClick={() => {
                    toggleSavedLook(look.id);
                    notify(
                      saved ? "Removed from saved looks" : "Saved look",
                      look.name,
                    );
                  }}
                  className={`inline-flex h-11 cursor-pointer items-center rounded-full px-6 text-sm font-medium transition ${
                    saved
                      ? "bg-crimson text-ivory"
                      : "bg-ink text-ivory hover:bg-ink-soft"
                  }`}
                >
                  {saved ? "Saved — tap to remove" : "Save this look"}
                </button>
                <Link
                  href={`/atelier?look=${look.id}`}
                  className="glass-soft inline-flex h-11 items-center rounded-full px-5 text-sm font-medium transition hover:bg-white/70"
                >
                  Open in Atelier
                </Link>
              </div>
            </article>
          );
        })}
      </div>
      {STORE_API_ENABLED && (
        <>
          <h2 className="display-title mt-14 text-[34px] sm:text-[42px]">
            Outfit <span className="display-italic">suggestions</span>
          </h2>
          <p className="mt-2 max-w-xl text-sm text-ink-soft">
            Pieces to build your next saved look, ranked from your own
            account history or a curated edit.
          </p>
          <div className="mt-6">
            <PersonalizedSection limit={4} />
          </div>
        </>
      )}
    </>
  );
}
