import type { Metadata } from "next";
import CatalogPage from "@/components/catalog/CatalogPage";

export const metadata: Metadata = { title: "Women — VÉLUNE", description: "VÉLUNE womenswear — sculpted tailoring, evening looks and runway icons." };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") params.set(key, value);
    else if (value?.length) params.set(key, value.join(","));
  }
  const initialQuery = params.toString();
  return (
    <CatalogPage
        initialQuery={initialQuery}
        eyebrow="Women"
        title="Sculpted,"
        italic="scarlet, certain."
        intro="The signature suit, fluid trousers and evening pieces for women, plus unisex essentials."
        base={{ gender: "women" }}
    />
  );
}
