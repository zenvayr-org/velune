import type { Metadata } from "next";
import Link from "next/link";
import { BackHomeCta, RouteShell } from "@/components/RoutePage";

export const metadata: Metadata = { title: "Account — VÉLUNE" };

export default function AccountPage() {
  return (
    <RouteShell
      eyebrow="Account"
      title="Your VÉLUNE"
      italic="account."
      intro="Orders, saved addresses, wishlist, saved AI outfits and fashion preferences will live here. No sign-in is collected in this frontend demo."
      stepNote="Mock authentication and the customer dashboard arrive in Step 10."
    >
      <div className="glass-panel mt-12 max-w-xl rounded-[1.8rem] p-8 sm:p-10">
        <p className="eyebrow text-ink-muted">Demo account preview</p>
        <p className="display-title mt-3 text-[34px]">
          Guest <span className="display-italic">of the house.</span>
        </p>
        <p className="mt-4 text-[15px] leading-relaxed text-ink-soft">
          Browse as a guest for now — your bag and saved looks work in this
          session without an account.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link
            href="/collections"
            className="inline-flex h-11 items-center rounded-full bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson"
          >
            Continue shopping
          </Link>
          <Link
            href="/wishlist"
            className="glass-soft inline-flex h-11 items-center rounded-full px-6 text-sm font-medium transition hover:bg-white/70"
          >
            Wishlist
          </Link>
          <Link
            href="/for-you"
            className="glass-soft inline-flex h-11 items-center rounded-full px-6 text-sm font-medium transition hover:bg-white/70"
          >
            For you
          </Link>
          <Link
            href="/saved-looks"
            className="glass-soft inline-flex h-11 items-center rounded-full px-6 text-sm font-medium transition hover:bg-white/70"
          >
            Saved looks
          </Link>
        </div>
      </div>
      <BackHomeCta />
    </RouteShell>
  );
}
