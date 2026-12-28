import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ProductDetail from "@/components/product/ProductDetail";
import { mockProducts } from "@/lib/mock-data";
import { productBySlug } from "@/lib/recommendations";

export function generateStaticParams() {
  return mockProducts.map((product) => ({ slug: product.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const product = productBySlug(mockProducts, slug);
  if (!product) return { title: "Product not found — VÉLUNE" };
  return {
    title: `${product.name} — VÉLUNE`,
    description: product.description,
  };
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const product = productBySlug(mockProducts, slug);
  if (!product) notFound();
  return <ProductDetail key={product.id} product={product} />;
}
