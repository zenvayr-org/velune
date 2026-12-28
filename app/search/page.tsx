import type { Metadata } from "next";
import { Suspense } from "react";
import { RouteShell } from "@/components/RoutePage";
import SearchExperience from "@/components/search/SearchExperience";

export const metadata: Metadata = {
  title: "Search — VÉLUNE",
  description: "Natural-language and visual search over the VÉLUNE mock catalog. Simulated demo; images stay on your device.",
};

export default function SearchPage() {
  return (
    <RouteShell eyebrow="AI search · simulated demo" title="Find" italic="your piece."
      intro="Describe the look in your own words, or search by image. Matching runs locally over the mock catalog in this frontend demo."
      stepNote="Step 7: semantic + visual search (simulated, ready for SigLIP 2 / MiniLM later).">
      <Suspense fallback={<p className="mt-10 text-sm text-ink-muted">Loading search…</p>}>
        <SearchExperience />
      </Suspense>
    </RouteShell>
  );
}
