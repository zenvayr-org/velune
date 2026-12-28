"use client";

/**
 * Phase 5.4 API-mode recommendation rail. Rendered only when the store
 * API is enabled; the deployed demo keeps its labelled local logic.
 * Failures surface as an honest unavailable note — no fake fallback.
 * Adding to bag revalidates size/price/stock against the live catalog.
 */
import { useEffect, useState } from "react";
import ProductCard from "@/components/ui/ProductCard";
import {
  aiRecommendApi, aiSearchApi, toProduct,
  type AiSearchItem, type RecommendationResponse,
} from "@/lib/api/store-client";
import { useVeluneStore } from "@/store/useVeluneStore";

export function useRecommendations(
  kind: "personalized" | "complete", slug?: string, limit = 8,
) {
  const [data, setData] = useState<RecommendationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const load = kind === "personalized"
      ? aiRecommendApi.personalized(limit, controller.signal)
      : aiRecommendApi.completeTheLook(slug ?? "", limit, controller.signal);
    load.then(setData).catch((err: Error) => {
      if (err.name !== "AbortError") setError(err.message);
    });
    return () => controller.abort();
  }, [kind, slug, limit]);
  return { data, error };
}

export function RecommendationGrid({ items }: { items: AiSearchItem[] }) {
  const addToBag = useVeluneStore((s) => s.addToBag);
  const [notice, setNotice] = useState<string | null>(null);

  async function add(item: AiSearchItem) {
    const product = toProduct(item.product);
    const variant = product.variants.find(
      (v) => v.id === item.matching_variant_sku) ?? product.variants[0];
    if (!variant) return;
    try {
      // Size/price/stock revalidated live before the cart accepts it.
      await aiRecommendApi.validateVariantForCart(
        item.matching_variant_sku, item.product.price_minor);
      addToBag(product.id, variant.id, 1);
      setNotice(`${product.name} (${variant.size}) added to your bag.`);
      void aiRecommendApi.recordEvent("bag", product.slug).catch(() => {});
    } catch (err) {
      setNotice(err instanceof Error ? err.message
        : "That piece is no longer available.");
    }
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
        {items.map((item) => {
          const product = toProduct(item.product);
          return (
            <div key={product.id}>
              <ProductCard product={product} />
              {item.colors && item.colors.length > 0 && (
                <p className="flex items-center gap-1.5 px-1 pt-2"
                   aria-label={`Colours: ${item.colors.map((c) => c.name ?? c.hex).join(", ")}`}>
                  {item.colors.map((c) => (
                    <span key={c.hex} title={c.name ?? c.hex}
                      className="size-3.5 rounded-full border border-ink/15"
                      style={{ backgroundColor: c.hex }} />
                  ))}
                </p>
              )}
              {item.reason && (
                <p className="px-1 pt-2 text-[12px] tracking-wide text-crimson">
                  {item.role ? `${item.role} · ` : ""}{item.reason}
                </p>
              )}
              <button type="button" onClick={() => void add(item)}
                className="mx-1 mt-2 text-[12px] font-medium underline underline-offset-4 hover:text-crimson">
                Add to bag
              </button>
            </div>
          );
        })}
      </div>
      {notice && <p role="status" className="mt-4 text-sm text-ink-soft">{notice}</p>}
    </>
  );
}

/** Personalized/curated feed section (API mode). */
export function PersonalizedSection({ limit = 8 }: { limit?: number }) {
  const { data, error } = useRecommendations("personalized", undefined, limit);
  if (error) {
    return <p role="alert" className="text-sm text-ink-soft">
      Recommendations are unavailable right now ({error}). Browsing, cart
      and checkout still work.</p>;
  }
  if (!data) return <p className="text-sm text-ink-muted">Composing your edit…</p>;
  return (
    <>
      <RecommendationGrid items={data.results} />
      <p className="mt-6 text-[12px] text-ink-muted">
        {data.personalized
          ? "Ranked from your own account history — never another shopper's."
          : data.tracking_enabled
            ? "Curated edit — sign in and browse to personalize it."
            : "Curated edit — personalization is off in your preferences."}
      </p>
    </>
  );
}

/** Complete-the-Look outfit suggestions for one product (API mode). */
export function CompleteTheLookSection({ slug, limit = 4 }: {
  slug: string; limit?: number;
}) {
  const { data, error } = useRecommendations("complete", slug, limit);
  if (error) {
    return <p role="alert" className="text-sm text-ink-soft">
      Outfit suggestions are unavailable right now ({error}).</p>;
  }
  if (!data) return <p className="text-sm text-ink-muted">Composing the look…</p>;
  if (data.results.length === 0) {
    return <p className="text-sm text-ink-soft">
      No complementary pieces are in stock for this look right now.</p>;
  }
  return <RecommendationGrid items={data.results} />;
}

/** Similar pieces (5.3 text-embedding neighbours) — separate from
 *  Complete the Look, which only pairs complementary categories. */
export function SimilarSection({ slug, limit = 4 }: {
  slug: string; limit?: number;
}) {
  const [items, setItems] = useState<AiSearchItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    aiSearchApi.similar(slug, controller.signal)
      .then((r) => setItems(r.results.slice(0, limit)))
      .catch((err: Error) => {
        if (err.name !== "AbortError") setError(err.message);
      });
    return () => controller.abort();
  }, [slug, limit]);
  if (error) {
    return <p role="alert" className="text-sm text-ink-soft">
      Similar pieces are unavailable right now ({error}).</p>;
  }
  if (!items) return <p className="text-sm text-ink-muted">Finding similar pieces…</p>;
  return <RecommendationGrid items={items} />;
}
