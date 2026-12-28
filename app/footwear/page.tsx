import type { Metadata } from "next";
import CatalogPage from "@/components/catalog/CatalogPage";

export const metadata: Metadata = { title: "Footwear — VÉLUNE", description: "VÉLUNE footwear — pointed evening heels in black, burgundy, scarlet and midnight." };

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
        eyebrow="Footwear"
        title="Pointed,"
        italic="polished, certain."
        intro="Evening heels and pointed shoes from the runway looks."
        base={{ category: "Footwear" }}
    />
  );
}
