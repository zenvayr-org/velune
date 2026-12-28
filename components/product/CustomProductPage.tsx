"use client";
import Link from "next/link";
import ProductDetail from "@/components/product/ProductDetail";
import { useCatalog } from "@/lib/useCatalog";
/** Admin-created products live in localStorage, so resolve their slug client-side. */
export default function CustomProductPage({ slug }: { slug: string }) {
  const catalog = useCatalog();
  const product = catalog.find((p) => p.slug === slug);
  if (!product) return <main className="mx-auto w-full max-w-[1600px] px-4 pt-40 pb-24 sm:px-6 lg:px-10">
    <p className="eyebrow text-ink-muted">404 · Lost on the runway</p>
    <h1 className="display-title mt-4 text-[52px]">This look <span className="display-italic">does not exist.</span></h1>
    <Link href="/collections" className="mt-8 inline-flex h-11 items-center rounded-full bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson">Collections</Link></main>;
  return <ProductDetail key={product.id} product={product} />;
}
