import type { Metadata } from "next";
import ProductDetail from "@/components/product/ProductDetail";
import CustomProductPage from "@/components/product/CustomProductPage";
import { mockProducts } from "@/lib/mock-data";
import { productBySlug } from "@/lib/recommendations";

export const dynamicParams = true;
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
    openGraph: { title: `${product.name} — VÉLUNE`, description: product.description, images: [{ url: product.images[0].src, alt: product.images[0].alt }] },
  };
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const product = productBySlug(mockProducts, slug);
  if (!product) return <CustomProductPage slug={slug} />;
  return <ProductDetail key={product.id} product={product} />;
}
