import type { MetadataRoute } from "next";
import { mockProducts } from "@/lib/mock-data";
const base = "https://velune-ochre.vercel.app";
export default function sitemap(): MetadataRoute.Sitemap {
  const routes = ["", "/collections", "/men", "/women", "/new-arrivals", "/accessories", "/footwear", "/trending", "/atelier", "/stylist", "/search", "/saved-looks", "/wishlist", "/for-you", "/account"];
  return [...routes.map((r) => ({ url: `${base}${r}`, changeFrequency: "weekly" as const, priority: r === "" ? 1 : 0.8 })),
    ...mockProducts.map((p) => ({ url: `${base}/products/${p.slug}`, changeFrequency: "weekly" as const, priority: 0.6 }))];
}
