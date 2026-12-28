import type { Metadata } from "next";
import Link from "next/link";
import { BackHomeCta, RouteShell } from "@/components/RoutePage";
import { RUNWAY_PORTRAIT } from "@/lib/assets";

export const metadata: Metadata = { title: "AI Atelier — VÉLUNE" };

export default function AtelierPage() {
  return (
    <RouteShell
      eyebrow="AI Atelier · Virtual fitting room"
      title="Virtual"
      italic="Fitting Room"
      intro="The crimson runway look, styled around you: photo preview, colourway prompts, saved looks and shop-the-look — composed exactly as the reference design."
      stepNote="The full AI Atelier page is built in Step 5. Try Shop the Look on the homepage meanwhile."
    >
      <div className="mt-12 grid items-stretch gap-6 lg:grid-cols-2">
        <div
          role="img"
          aria-label="Model in a crimson suit on a mirrored runway"
          className="min-h-[420px] rounded-[1.8rem] bg-cover bg-[center_15%]"
          style={{ backgroundImage: `url("${RUNWAY_PORTRAIT}")` }}
        />
        <div className="glass-panel flex flex-col justify-center rounded-[1.8rem] p-8 sm:p-10">
          <p className="eyebrow text-ink-muted">Coming in Step 5</p>
          <p className="display-title mt-3 text-[36px]">
            Scarlet, midnight <span className="display-italic">or plum.</span>
          </p>
          <p className="mt-4 text-[15px] leading-relaxed text-ink-soft">
            Sculpted blazer $240, wide-leg trousers $160 and the mini tote
            $120 — the complete $520 look, with preset colourways and honest
            simulated try-on.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link
              href="/#shop-look"
              className="inline-flex h-11 items-center rounded-full bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson"
            >
              Shop the look now
            </Link>
            <Link
              href="/saved-looks"
              className="glass-soft inline-flex h-11 items-center rounded-full px-6 text-sm font-medium transition hover:bg-white/70"
            >
              Saved looks
            </Link>
          </div>
        </div>
      </div>
      <BackHomeCta />
    </RouteShell>
  );
}
