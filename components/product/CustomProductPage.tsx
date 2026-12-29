"use client";
import Link from "next/link";
import ProductDetail from "@/components/product/ProductDetail";
import { STORE_API_ENABLED } from "@/lib/api/store-client";
import type { Product } from "@/lib/types";
import { useCatalog, useCatalogStatus } from "@/lib/useCatalog";

/**
 * Slugs outside the seed catalog. Demo: admin-created products live in
 * localStorage, resolved client-side. API mode (7.1): any slug is fetched
 * from FastAPI by ProductDetail — unknown/archived slugs get a real 404
 * state, never a mock product.
 */
export default function CustomProductPage({ slug }: { slug: string }) {
  const catalog = useCatalog();
  const { status } = useCatalogStatus();
  if (STORE_API_ENABLED) {
    const stub: Product = {
      id: slug, slug, name: slug, price: 0, category: "", gender: "unisex",
      collection: "", description: "", fabric: "", occasion: [],
      images: [], variants: [], rating: 0, reviewCount: 0,
    };
    return <ProductDetail key={slug} product={stub} />;
  }
  const product = catalog.find((p) => p.slug === slug);
  if (!product && status === "loading") {
    return <main className="mx-auto w-full max-w-[1600px] px-4 pt-40 pb-24 sm:px-6 lg:px-10"
      role="status"><p className="text-sm text-ink-soft">Loading…</p></main>;
  }
  if (!product) return <main className="mx-auto w-full max-w-[1600px] px-4 pt-40 pb-24 sm:px-6 lg:px-10">
    <p className="eyebrow text-ink-muted">404 · Lost on the runway</p>
    <h1 className="display-title mt-4 text-[40px] min-[390px]:text-[52px]">This look <span className="display-italic">does not exist.</span></h1>
    <Link href="/collections" className="mt-8 inline-flex h-11 items-center rounded-[3px] bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson">Collections</Link></main>;
  return <ProductDetail key={product.id} product={product} />;
}
