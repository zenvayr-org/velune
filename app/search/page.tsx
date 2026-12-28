import type { Metadata } from "next";
import { Suspense } from "react";
import { RouteShell } from "@/components/RoutePage";
import SearchExperience from "@/components/search/SearchExperience";

export const metadata: Metadata = {
  title: "Search — VÉLUNE",
  description: "Natural-language and visual search over the VÉLUNE catalog.",
};

export default function SearchPage() {
  return (
    <RouteShell eyebrow="AI search" title="Find" italic="your piece."
      intro="Describe the look in your own words, or search by image."
      stepNote="Semantic (MiniLM) + visual (SigLIP 2) search when the store backend is connected; labelled simulation in the public demo.">
      <Suspense fallback={<p className="mt-10 text-sm text-ink-muted">Loading search…</p>}>
        <SearchExperience />
      </Suspense>
    </RouteShell>
  );
}
