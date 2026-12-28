"use client";

import { motion, MotionConfig } from "framer-motion";
import { ArrowRight, Bell, ShoppingBag, Sparkles } from "lucide-react";
import { useState } from "react";
import Button from "@/components/ui/Button";
import { Drawer, Modal } from "@/components/ui/Dialog";
import GlassPanel, { Chip } from "@/components/ui/GlassPanel";
import ProductCard from "@/components/ui/ProductCard";
import { ProductCardSkeleton } from "@/components/ui/Skeleton";
import TextField from "@/components/ui/TextField";
import { RUNWAY_IMAGE } from "@/lib/assets";
import { mockLooks, mockProducts } from "@/lib/mock-data";
import { motionTokens } from "@/lib/tokens";
import { bagCount, useVeluneStore } from "@/store/useVeluneStore";

const fadeUp = {
  initial: { opacity: 0, y: 26 },
  animate: { opacity: 1, y: 0 },
};

const swatches = [
  { name: "Blush", hex: "#eadce8", className: "bg-blush-200" },
  { name: "Lavender", hex: "#d8c9e8", className: "bg-lavender-200" },
  { name: "Ivory", hex: "#faf6f2", className: "bg-ivory" },
  { name: "Crimson", hex: "#ac1024", className: "bg-crimson" },
  { name: "Ink", hex: "#100b0e", className: "bg-ink" },
];

/**
 * Step 1 proof page: the VÉLUNE design system on the supplied runway
 * artwork. This is intentionally not the Step 2 homepage or the Step 5
 * AI Atelier — those arrive in their own prompts.
 */
export default function DesignSystemPreview() {
  const bag = useVeluneStore((s) => s.bag);
  const notify = useVeluneStore((s) => s.notify);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [look, setLook] = useState("scarlet");

  return (
    <MotionConfig reducedMotion="user">
      <main className="min-h-svh overflow-x-clip bg-blush-200 text-ink">
        {/* Cinematic foundation hero on the supplied runway photograph */}
        <section className="relative flex min-h-svh flex-col">
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-cover bg-[62%_center] lg:bg-center"
            style={{ backgroundImage: `url("${RUNWAY_IMAGE}")` }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-blush-100/70 via-transparent to-transparent"
          />

          <header className="relative z-10 flex items-center justify-between px-5 pt-5 sm:px-10 lg:px-14">
            <p className="font-display text-[34px] leading-none tracking-[0.04em] sm:text-[42px]">
              VÉLUNE
            </p>
            <div className="flex items-center gap-3">
              <span className="eyebrow glass-soft hidden rounded-full px-4 py-2 sm:block">
                Step 01 · Foundation
              </span>
              <span className="glass-soft inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm">
                <ShoppingBag className="size-4" strokeWidth={1.6} />
                Bag ({bagCount(bag)})
              </span>
            </div>
          </header>

          <div className="relative z-10 grid flex-1 items-end gap-8 px-5 pt-16 pb-10 sm:px-10 lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:px-14">
            <motion.div
              {...fadeUp}
              transition={{ duration: motionTokens.duration.slow, ease: motionTokens.easeOut }}
            >
              <p className="eyebrow mb-5">AI Atelier · Design System</p>
              <h1 className="display-title text-[clamp(3.4rem,9vw,8.5rem)]">
                Luxury, tailored
                <span className="display-italic block text-[0.82em]">
                  by intelligence.
                </span>
              </h1>
              <p className="mt-6 max-w-md text-[15px] leading-relaxed text-ink-soft sm:text-base">
                The foundation is set: editorial serif type, blush and
                lavender light, frosted glass, and crimson tailoring — ready
                for the homepage, catalog and AI Atelier to come.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Button
                  size="lg"
                  onClick={() =>
                    document
                      .getElementById("components")
                      ?.scrollIntoView({ behavior: "smooth" })
                  }
                >
                  Explore components
                  <ArrowRight className="size-4" strokeWidth={1.8} />
                </Button>
                <Button size="lg" variant="glass" onClick={() => setDrawerOpen(true)}>
                  <Sparkles className="size-4" strokeWidth={1.6} />
                  Open drawer
                </Button>
              </div>
            </motion.div>

            <motion.div
              {...fadeUp}
              transition={{
                duration: motionTokens.duration.slow,
                delay: 0.15,
                ease: motionTokens.easeOut,
              }}
              className="lg:justify-self-end"
            >
              <GlassPanel className="w-full max-w-[430px] p-6 sm:p-7">
                <p className="eyebrow text-ink-muted">Color tokens</p>
                <div className="mt-4 flex gap-2.5">
                  {swatches.map((swatch) => (
                    <div key={swatch.name} className="flex-1">
                      <div
                        className={`h-14 rounded-xl border border-white/80 ${swatch.className}`}
                      />
                      <p className="mt-2 text-[11px] font-medium tracking-wide">
                        {swatch.name}
                      </p>
                      <p className="text-[11px] text-ink-muted">{swatch.hex}</p>
                    </div>
                  ))}
                </div>
                <div className="hairline mt-6 border-t pt-5">
                  <p className="eyebrow text-ink-muted">Typography</p>
                  <p className="font-display mt-3 text-[40px] leading-none">
                    Virtual{" "}
                    <span className="display-italic">Fitting Room</span>
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-ink-soft">
                    High-contrast serif for display, elegant italic for
                    emphasis, clean sans for interface text.
                  </p>
                </div>
              </GlassPanel>
            </motion.div>
          </div>
        </section>

        {/* Reusable component samples */}
        <section
          id="components"
          className="bg-gradient-to-b from-blush-100 via-ivory to-blush-50 px-5 py-16 sm:px-10 lg:px-14 lg:py-24"
        >
          <div className="mx-auto max-w-[1400px]">
            <p className="eyebrow text-ink-muted">Reusable components</p>
            <h2 className="display-title mt-4 text-[clamp(2.4rem,5vw,4.5rem)]">
              The edit, <span className="display-italic">in pieces.</span>
            </h2>

            <div className="mt-12 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
              {mockProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
              <div>
                <ProductCardSkeleton />
                <p className="px-1 pt-3 text-[13px] tracking-wide text-ink-muted">
                  Loading skeleton
                </p>
              </div>
            </div>

            <div className="mt-14 grid gap-6 lg:grid-cols-2">
              <GlassPanel soft className="p-6 sm:p-8">
                <p className="eyebrow text-ink-muted">Buttons &amp; colorways</p>
                <div className="mt-5 flex flex-wrap gap-3">
                  <Button>Primary</Button>
                  <Button variant="crimson">Crimson</Button>
                  <Button variant="outline">Outline</Button>
                  <Button variant="glass">Glass</Button>
                </div>
                <div className="mt-6 flex flex-wrap gap-2.5">
                  {mockLooks.map((item) => (
                    <Chip
                      key={item.id}
                      active={look === item.id}
                      onClick={() => setLook(item.id)}
                    >
                      <span
                        className="size-3.5 rounded-full border border-white/70"
                        style={{ background: item.swatch }}
                      />
                      {item.name}
                    </Chip>
                  ))}
                </div>
                <div className="mt-8 flex flex-wrap gap-3">
                  <Button
                    variant="outline"
                    onClick={() => notify("Saved to wishlist", "Scarlet tailoring")}
                  >
                    <Bell className="size-4" strokeWidth={1.6} />
                    Notification
                  </Button>
                  <Button variant="outline" onClick={() => setModalOpen(true)}>
                    Open modal
                  </Button>
                </div>
              </GlassPanel>

              <GlassPanel soft className="p-6 sm:p-8">
                <p className="eyebrow text-ink-muted">Inputs</p>
                <div className="mt-5 grid gap-5 sm:grid-cols-2">
                  <TextField
                    label="Describe a look"
                    placeholder="Navy for an evening event"
                  />
                  <TextField
                    label="Email"
                    type="email"
                    placeholder="you@example.com"
                  />
                </div>
                <p className="mt-6 text-sm leading-relaxed text-ink-soft">
                  Mock data only in this phase. Typed API interfaces are ready
                  for the future FastAPI and Gemini services — no keys, no
                  backend, no real AI calls yet.
                </p>
              </GlassPanel>
            </div>

            <footer className="hairline mt-16 flex flex-wrap items-center justify-between gap-3 border-t pt-6 text-[13px] tracking-wide text-ink-muted">
              <p className="font-display text-lg text-ink">VÉLUNE</p>
              <p>Step 01 foundation complete · Homepage arrives in Step 02</p>
            </footer>
          </div>
        </section>

        <Drawer
          open={drawerOpen}
          title="Your bag"
          onClose={() => setDrawerOpen(false)}
        >
          <p className="text-[15px] leading-relaxed text-ink-soft">
            {bagCount(bag) === 0
              ? "Your bag is empty. Add a piece from the component samples to see the count update."
              : `${bagCount(bag)} item${bagCount(bag) === 1 ? "" : "s"} in your bag. The full bag drawer arrives with Step 09.`}
          </p>
          <Button className="mt-6 w-full" onClick={() => setDrawerOpen(false)}>
            Continue
          </Button>
        </Drawer>

        <Modal
          open={modalOpen}
          title="The Tailoring Edit"
          onClose={() => setModalOpen(false)}
        >
          <p className="text-[15px] leading-relaxed text-ink-soft">
            Sculpted suits in scarlet, midnight and plum. Collections and the
            full catalog arrive in Steps 02 and 03.
          </p>
          <Button className="mt-6 w-full" onClick={() => setModalOpen(false)}>
            Close
          </Button>
        </Modal>
      </main>
    </MotionConfig>
  );
}
