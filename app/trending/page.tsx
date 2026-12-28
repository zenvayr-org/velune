import type { Metadata } from "next";
import CatalogPage from "@/components/catalog/CatalogPage";

export const metadata: Metadata = { title: "Trending — VÉLUNE", description: "Trending at VÉLUNE — the runway pieces everyone is saving." };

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
        eyebrow="Trending"
        title="Most"
        italic="wanted."
        intro="The pieces everyone is saving, styling and adding to bag right now."
        base={{ flag: "isTrending" }}
    />
  );
}
