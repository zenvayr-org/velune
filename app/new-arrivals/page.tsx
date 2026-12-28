import type { Metadata } from "next";
import CatalogPage from "@/components/catalog/CatalogPage";

export const metadata: Metadata = { title: "New Arrivals — VÉLUNE", description: "New arrivals at VÉLUNE — the latest runway tailoring and evening pieces." };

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
        eyebrow="New arrivals"
        title="Just"
        italic="landed."
        intro="The newest pieces in the VÉLUNE catalog, fresh from the runway series."
        base={{ flag: "isNew" }}
    />
  );
}
