import type { Metadata } from "next";
import CatalogPage from "@/components/catalog/CatalogPage";

export const metadata: Metadata = { title: "Accessories — VÉLUNE", description: "VÉLUNE accessories — totes, mini bags and evening pieces from the runway collection." };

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
        eyebrow="Accessories"
        title="The finishing"
        italic="touch."
        intro="Structured totes and clutches in black, plum, midnight and burgundy leather."
        base={{ category: "Accessories" }}
    />
  );
}
