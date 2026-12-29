"use client";

import { Heart, ShoppingBag, Trash2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import ProductCard from "@/components/ui/ProductCard";
import { money } from "@/lib/format";
import { useCatalog } from "@/lib/useCatalog";
import { completeTheLook, recommendPersonalized, similarProducts } from "@/lib/personalization";
import type { Product } from "@/lib/types";
import { useVeluneStore } from "@/store/useVeluneStore";
import { STORE_API_ENABLED } from "@/lib/api/store-client";
import {
  CompleteTheLookSection, PersonalizedSection,
} from "@/components/ai/RecommendationRail";

export function useInteractions() {
  const recentlyViewed = useVeluneStore((s) => s.recentlyViewed);
  const wishlist = useVeluneStore((s) => s.wishlist);
  const bag = useVeluneStore((s) => s.bag);
  return useMemo(() => ({
    viewedIds: recentlyViewed, wishlistIds: wishlist,
    bagIds: [...new Set(bag.map((i) => i.productId))],
  }), [recentlyViewed, wishlist, bag]);
}

function Section({ title, italic, note, children }: {
  title: string; italic: string; note?: string; children: React.ReactNode;
}) {
  return (
    <section className="mt-14">
      <h2 className="display-title text-[34px] sm:text-[42px]">{title} <span className="display-italic">{italic}</span></h2>
      {note && <p className="mt-2 max-w-xl text-sm text-ink-soft">{note}</p>}
      {children}
    </section>
  );
}

function Grid({ items }: { items: { product: Product; reason?: string }[] }) {
  return (
    <div className="mt-6 grid grid-cols-2 gap-x-2 gap-y-10 md:grid-cols-3 xl:grid-cols-4">
      {items.map(({ product, reason }) => (
        <div key={product.id}>
          <ProductCard product={product} />
          {reason && <p className="px-1 pt-2 text-[12px] tracking-wide text-crimson">{reason}</p>}
        </div>
      ))}
    </div>
  );
}

export function ForYouContent() {
  const catalog = useCatalog();
  const productById = (id: string) => catalog.find((p) => p.id === id);
  const interactions = useInteractions();
  const recentlyViewed = useVeluneStore((s) => s.recentlyViewed);
  const recommended = recommendPersonalized(catalog, interactions, 8);
  const viewed = recentlyViewed.map(productById).filter((p): p is Product => Boolean(p));
  const anchor = viewed[0];
  if (STORE_API_ENABLED) {
    return (
      <>
        <Section title="Recommended" italic="for you"
          note="Ranked by the store API from your own account history, or a curated edit when there is none.">
          <PersonalizedSection limit={8} />
        </Section>
        {anchor && (
          <Section title="Complete" italic="the look" note={`To finish ${anchor.name}.`}>
            <CompleteTheLookSection slug={anchor.slug} limit={4} />
          </Section>
        )}
      </>
    );
  }
  return (
    <>
      <Section title="Recommended" italic="for you"
        note="Demo logic from your views, wishlist and bag on this device only — no account, no tracking server.">
        <Grid items={recommended} />
      </Section>
      <Section title="Recently" italic="viewed">
        {viewed.length === 0
          ? <p className="mt-4 text-sm text-ink-muted">Pieces you open will appear here. <Link href="/collections" className="underline underline-offset-4 hover:text-crimson">Browse collections</Link></p>
          : <Grid items={viewed.slice(0, 8).map((product) => ({ product }))} />}
      </Section>
      {anchor && (
        <>
          <Section title="Complete" italic="the look" note={`To finish ${anchor.name}.`}>
            <Grid items={completeTheLook(anchor, catalog, 4).map((product) => ({ product }))} />
          </Section>
          <Section title="Similar" italic="pieces" note={`Neighbours of ${anchor.name} in the catalog.`}>
            <Grid items={similarProducts(anchor, catalog, 4).map((product) => ({ product }))} />
          </Section>
        </>
      )}
    </>
  );
}

export function WishlistContent() {
  const catalog = useCatalog();
  const productById = (id: string) => catalog.find((p) => p.id === id);
  const wishlist = useVeluneStore((s) => s.wishlist);
  const toggleWishlist = useVeluneStore((s) => s.toggleWishlist);
  const addToBag = useVeluneStore((s) => s.addToBag);
  const setBagOpen = useVeluneStore((s) => s.setBagOpen);
  const notify = useVeluneStore((s) => s.notify);
  const [variantChoice, setVariantChoice] = useState<Record<string, string>>({});
  const items = wishlist.map(productById).filter((p): p is Product => Boolean(p));

  if (items.length === 0) return (
    <div className="glass-panel mt-12 max-w-xl rounded-[4px] p-8 sm:p-10">
      <Heart className="size-6 text-crimson" strokeWidth={1.5} />
      <p className="display-title mt-4 text-[32px]">Your wishlist is <span className="display-italic">empty.</span></p>
      <p className="mt-3 text-sm leading-relaxed text-ink-soft">Tap the heart on any piece and it will be saved here on this device.</p>
      <Link href="/collections" className="mt-6 inline-flex h-11 items-center rounded-[3px] bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson">Browse collections</Link>
    </div>
  );

  return (
    <div className="mt-10 grid gap-5 md:grid-cols-2">
      {items.map((product) => {
        const available = product.variants.filter((v) => v.stock > 0);
        const chosen = available.find((v) => v.id === variantChoice[product.id]) ?? available[0];
        return (
          <article key={product.id} className="glass-panel rounded-[4px] p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-[24px] leading-tight">
                  <Link href={`/products/${product.slug}`} className="transition hover:text-crimson">{product.name}</Link>
                </h3>
                <p className="mt-1 text-sm text-ink-muted">{product.collection} · {money(product.price)}</p>
              </div>
              <button type="button" aria-label={`Remove ${product.name} from wishlist`}
                onClick={() => { toggleWishlist(product.id); notify("Removed from wishlist", product.name); }}
                className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-[3px] bg-[#fffdfa] transition hover:bg-white">
                <Trash2 className="size-4" strokeWidth={1.6} />
              </button>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <label className="text-sm text-ink-soft">
                <span className="sr-only">Variant for {product.name}</span>
                <select value={chosen?.id ?? ""} disabled={!chosen}
                  onChange={(e) => setVariantChoice((c) => ({ ...c, [product.id]: e.target.value }))}
                  className="glass-soft h-11 cursor-pointer rounded-[3px] px-4 text-sm outline-none">
                  {available.length === 0 && <option>Sold out</option>}
                  {available.map((v) => <option key={v.id} value={v.id}>{v.color} · {v.size}</option>)}
                </select>
              </label>
              <button type="button" disabled={!chosen}
                onClick={() => { if (!chosen) return; addToBag(product.id, chosen.id); toggleWishlist(product.id); notify("Moved to bag", `${product.name} · ${chosen.color} · ${chosen.size}`); setBagOpen(true); }}
                className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-[3px] bg-ink px-5 text-sm font-medium text-ivory transition hover:bg-crimson disabled:cursor-not-allowed disabled:opacity-50">
                <ShoppingBag className="size-4" /> Move to bag
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}
