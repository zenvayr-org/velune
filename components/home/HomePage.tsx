"use client";

import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Heart,
  Plus,
  Sparkles,
} from "lucide-react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import Link from "next/link";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import ProductCard from "@/components/ui/ProductCard";
import { Chip } from "@/components/ui/GlassPanel";
import {
  COLOURWAY_FILTERS,
  RUNWAY_HERO,
  RUNWAY_PORTRAIT,
  RUNWAY_PORTRAIT_RIGHT,
  RUNWAY_TORSO_DETAIL,
} from "@/lib/assets";
import { money } from "@/lib/format";
import { mockCollections, mockLooks } from "@/lib/mock-data";
import { useCatalog, useRemoteCollections } from "@/lib/useCatalog";
import { recommendPersonalized } from "@/lib/personalization";
import { STORE_API_ENABLED } from "@/lib/api/store-client";
import { PersonalizedSection } from "@/components/ai/RecommendationRail";
import { useVeluneStore } from "@/store/useVeluneStore";

const EASE = [0.22, 1, 0.36, 1] as const;

function Reveal({
  children,
  className = "",
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.8, delay, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

function SectionHead({
  eyebrow,
  title,
  italic,
  href,
  linkLabel,
}: {
  eyebrow: string;
  title: string;
  italic?: string;
  href?: string;
  linkLabel?: string;
}) {
  return (
    <Reveal className="mb-8 flex flex-wrap items-end justify-between gap-4 sm:mb-10">
      <div>
        <p className="eyebrow text-ink-muted">{eyebrow}</p>
        <h2 className="display-title mt-3 text-[40px] sm:text-[54px]">
          {title}{" "}
          {italic && <span className="display-italic">{italic}</span>}
        </h2>
      </div>
      {href && (
        <Link
          href={href}
          className="group inline-flex items-center gap-1.5 text-sm font-medium transition hover:text-crimson"
        >
          {linkLabel ?? "View all"}
          <ArrowUpRight
            className="size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
            strokeWidth={1.6}
          />
        </Link>
      )}
    </Reveal>
  );
}

const container = "mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-10";
const sectionPad = "py-12 sm:py-16";

/* ------------------------------------------------------------------ Hero */
function Hero() {
  const ref = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start start", "end start"],
  });
  const bgY = useTransform(scrollYProgress, [0, 1], ["0%", reduce ? "0%" : "14%"]);
  const fade = useTransform(scrollYProgress, [0, 0.85], [1, 0.25]);

  return (
    <section
      ref={ref}
      aria-label="VÉLUNE runway hero"
      className="relative min-h-svh overflow-hidden bg-[linear-gradient(160deg,#f1e2ec_0%,#eadce8_45%,#d8c9e8_100%)]"
    >
      <motion.div
        aria-hidden
        style={{ y: bgY }}
        className="absolute inset-0"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- hero artwork is a Cloudinary delivery URL; a plain img with fetchPriority paints before hydration */}
        <img
          src={RUNWAY_HERO}
          alt=""
          fetchPriority="high"
          loading="eager"
          decoding="async"
          className="h-full w-full object-cover object-[68%_4%] sm:object-[center_6%]"
        />
      </motion.div>
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-blush-100/70 to-transparent"
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-r from-blush-200/90 via-blush-200/45 to-transparent"
      />
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-blush-200/80 to-transparent"
      />

      <motion.div
        style={{ opacity: fade }}
        className={`${container} relative flex min-h-svh flex-col justify-end pb-24 pt-32 sm:justify-center sm:pb-16`}
      >
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: EASE }}
          className="max-w-[640px]"
        >
          <p className="eyebrow flex items-center gap-2 text-ink-soft [text-shadow:0_1px_12px_rgb(250_246_242/0.95)]">
            <Sparkles className="size-4" strokeWidth={1.5} />
            AI styling studio · New season
          </p>
          <h1 className="display-title mt-5 text-[64px] leading-[0.92] [text-shadow:0_2px_28px_rgb(250_246_242/0.95),0_1px_6px_rgb(250_246_242/0.9)] sm:text-[96px] lg:text-[118px]">
            Luxury,
            <br />
            <span className="display-italic">tailored</span> by
            <br />
            intelligence.
          </h1>
          <p className="mt-6 max-w-md text-[15px] leading-relaxed text-ink-soft [text-shadow:0_1px_14px_rgb(250_246_242/0.95)] sm:text-base">
            Sculpted tailoring from the runway, styled around you by the
            VÉLUNE atelier. Try the look, save your edit, make it yours.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/atelier"
              className="inline-flex h-[52px] items-center gap-2 rounded-full bg-ink px-7 text-[15px] font-medium text-ivory transition hover:bg-crimson"
            >
              Enter the AI Atelier
              <ArrowRight className="size-4" strokeWidth={1.8} />
            </Link>
            <Link
              href="/collections"
              className="glass-soft inline-flex h-[52px] items-center rounded-full px-7 text-[15px] font-medium transition hover:bg-white/70"
            >
              Explore collections
            </Link>
          </div>
        </motion.div>

        <motion.a
          href="#collections"
          initial={reduce ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.9, duration: 0.8 }}
          className="eyebrow absolute bottom-7 left-1/2 hidden -translate-x-1/2 items-center gap-3 text-ink-muted transition hover:text-ink md:flex"
        >
          Scroll
          <span aria-hidden className="block h-px w-14 bg-ink/30" />
          The collections
        </motion.a>
      </motion.div>
    </section>
  );
}

/* -------------------------------------------------------- AI stylist intro */
const STYLIST_PROMPTS = [
  {
    label: "A wedding outfit under $300",
    reply:
      "For a wedding, I would soften the tailoring: the navy evening blazer with the wide-leg trousers, finished with the mini tote.",
    productIds: ["navy-evening-blazer", "wide-leg-trousers", "mini-tote"],
  },
  {
    label: "A business meeting look",
    reply:
      "Sharp and composed: midnight tailoring, clean lines, nothing extra. The midnight blazer carries the room.",
    productIds: ["midnight-blazer", "wide-leg-trousers"],
  },
  {
    label: "What goes with a scarlet blazer?",
    reply:
      "Let scarlet lead. Wide-leg trousers in the same tone and a black mini tote keep the silhouette long and quiet.",
    productIds: ["sculpted-blazer", "wide-leg-trousers", "mini-tote"],
  },
];

function StylistIntro() {
  const catalog = useCatalog();
  const productById = (id: string) => catalog.find((p) => p.id === id);
  const [active, setActive] = useState(0);
  const prompt = STYLIST_PROMPTS[active];
  const addToBag = useVeluneStore((s) => s.addToBag);
  const notify = useVeluneStore((s) => s.notify);
  const setBagOpen = useVeluneStore((s) => s.setBagOpen);
  const total = prompt.productIds.reduce(
    (sum, id) => sum + (productById(id)?.price ?? 0),
    0,
  );

  return (
    <section id="stylist" className={`${container} ${sectionPad} scroll-mt-20 pt-0`}>
      <div className="glass-panel grid overflow-hidden rounded-[1.8rem] lg:grid-cols-2">
        <div className="relative min-h-[320px] lg:min-h-[560px]">
          <div
            role="img"
            aria-label="Model in scarlet tailoring on the mirrored runway"
            className="absolute inset-0 bg-cover bg-[center_20%]"
            style={{
              backgroundImage: `url("${RUNWAY_PORTRAIT_RIGHT}")`,
              filter: "saturate(0.72) brightness(1.04)",
            }}
          />
          <span className="glass-soft eyebrow absolute top-5 left-5 rounded-full px-4 py-2">
            Personal stylist
          </span>
        </div>
        <div className="p-6 sm:p-10 lg:p-12">
          <p className="eyebrow text-ink-muted">AI-powered personal stylist</p>
          <h2 className="display-title mt-3 text-[38px] sm:text-[50px]">
            Tell it the occasion.{" "}
            <span className="display-italic">It composes the look.</span>
          </h2>
          <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-ink-soft">
            Choose a prompt to preview a composed outfit, then open the
            full conversational stylist — a simulated demo that matches
            your occasion, colours and budget against the collection.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            {STYLIST_PROMPTS.map((item, index) => (
              <Chip
                key={item.label}
                active={index === active}
                onClick={() => setActive(index)}
              >
                {item.label}
              </Chip>
            ))}
          </div>
          <motion.div
            key={prompt.label}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: EASE }}
            className="mt-7"
          >
            <p className="display-italic text-[21px] leading-snug text-ink-soft">
              “{prompt.reply}”
            </p>
            <ul className="mt-5 space-y-2.5">
              {prompt.productIds.map((id) => {
                const product = productById(id);
                if (!product) return null;
                return (
                  <li
                    key={id}
                    className="flex items-baseline justify-between gap-4 border-b hairline pb-2.5 text-sm"
                  >
                    <span className="font-display text-[17px]">
                      {product.name}
                    </span>
                    <span>{money(product.price)}</span>
                  </li>
                );
              })}
            </ul>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  prompt.productIds.forEach((id) => {
                    const product = productById(id);
                    if (product) addToBag(id, product.variants[0].id);
                  });
                  notify("Look added to bag", `${prompt.label} · ${money(total)}`);
                  setBagOpen(true);
                }}
                className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson"
              >
                <Plus className="size-4" strokeWidth={1.8} />
                Add this look · {money(total)}
              </button>
              <Link
                href="/stylist"
                className="inline-flex h-11 items-center rounded-full border border-ink/25 px-6 text-sm font-medium transition hover:border-ink hover:bg-white/40"
              >
                Open the AI stylist
              </Link>
              <Link
                href="/atelier"
                className="inline-flex h-11 items-center rounded-full px-4 text-sm font-medium underline-offset-4 transition hover:text-crimson hover:underline"
              >
                Try it in the Atelier
              </Link>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------ Shop the look */
const LOOK_FILTERS = COLOURWAY_FILTERS;

function ShopTheLook() {
  const catalog = useCatalog();
  const productById = (id: string) => catalog.find((p) => p.id === id);
  const [lookId, setLookId] = useState("scarlet");
  const look = mockLooks.find((l) => l.id === lookId) ?? mockLooks[0];
  const addToBag = useVeluneStore((s) => s.addToBag);
  const notify = useVeluneStore((s) => s.notify);
  const setBagOpen = useVeluneStore((s) => s.setBagOpen);
  const savedLooks = useVeluneStore((s) => s.savedLooks);
  const toggleSavedLook = useVeluneStore((s) => s.toggleSavedLook);
  const saved = savedLooks.includes(look.id);
  const total = look.productIds.reduce((sum, id) => sum + (productById(id)?.price ?? 0), 0);

  const variantFor = (productId: string) => {
    const product = productById(productId);
    if (!product) return undefined;
    return (
      product.variants.find(
        (v) => v.color.toLowerCase() === look.name.toLowerCase(),
      ) ?? product.variants[0]
    );
  };

  return (
    <section id="shop-look" className={`${container} ${sectionPad} scroll-mt-20 pt-0`}>
      <SectionHead
        eyebrow="Interactive"
        title="Shop"
        italic="the look"
        href="/atelier"
        linkLabel="Open in AI Atelier"
      />
      <div className="grid items-stretch gap-6 lg:grid-cols-[1.15fr_1fr]">
        <Reveal className="relative min-h-[440px] overflow-hidden rounded-[1.8rem] sm:min-h-[560px]">
          <motion.div
            aria-hidden
            className="absolute inset-0 bg-cover bg-[center_15%]"
            style={{
              backgroundImage: `url("${RUNWAY_PORTRAIT}")`,
              filter: LOOK_FILTERS[look.id],
            }}
            animate={{ scale: 1.02 }}
            transition={{ duration: 1.2, ease: EASE }}
            key={look.id}
          />
          <span className="glass-soft eyebrow absolute top-5 left-5 rounded-full px-4 py-2">
            {look.name} look
          </span>
          <span className="glass-panel absolute right-5 bottom-5 rounded-2xl px-5 py-3">
            <span className="eyebrow block text-ink-muted">Complete outfit</span>
            <span className="font-display text-[28px]">{money(total)}</span>
          </span>
        </Reveal>

        <Reveal delay={0.1} className="glass-panel flex flex-col rounded-[1.8rem] p-6 sm:p-8">
          <p className="eyebrow text-ink-muted">Choose a colourway</p>
          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Look colourway">
            {mockLooks.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={item.id === lookId}
                onClick={() => setLookId(item.id)}
                className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-full px-4 text-sm transition ${
                  item.id === lookId
                    ? "bg-ink text-ivory"
                    : "glass-soft hover:bg-white/70"
                }`}
              >
                <span
                  aria-hidden
                  className="size-3.5 rounded-full border border-white/70"
                  style={{ background: item.swatch }}
                />
                {item.name}
              </button>
            ))}
          </div>
          <p className="display-italic mt-5 text-[20px] text-ink-soft">
            “{look.prompt}”
          </p>

          <ul className="mt-6 flex-1 space-y-1">
            {look.productIds.map((id) => {
              const product = productById(id);
              if (!product) return null;
              const image = product.images[0];
              const variant = variantFor(id);
              return (
                <li
                  key={id}
                  className="flex items-center gap-4 border-b hairline py-3.5"
                >
                  <div
                    role="img"
                    aria-label={`${variant?.color ?? look.name} ${product.name}`}
                    className="glass-soft aspect-[156/148] w-[72px] shrink-0 rounded-xl bg-cover bg-center"
                    style={{
                      backgroundImage: `url("${image.src}")`,
                      backgroundSize: image.crop?.size ?? "cover",
                      backgroundPosition: image.crop?.position ?? "center",
                      filter:
                        product.category === "Accessories"
                          ? image.filter
                          : LOOK_FILTERS[look.id],
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-[19px] leading-tight">
                      {product.name}
                    </p>
                    <p className="text-[12px] tracking-wide text-ink-muted">
                      {variant ? `${variant.color} · ${variant.size}` : ""}
                    </p>
                  </div>
                  <p className="text-sm">{money(product.price)}</p>
                  <button
                    type="button"
                    aria-label={`Add ${product.name} to bag`}
                    onClick={() => {
                      if (variant) addToBag(id, variant.id);
                      notify("Added to bag", product.name);
                    }}
                    className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full bg-ink text-ivory transition hover:bg-crimson"
                  >
                    <Plus className="size-4" strokeWidth={1.8} />
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                look.productIds.forEach((id) => {
                  const variant = variantFor(id);
                  if (variant) addToBag(id, variant.id);
                });
                notify("Look added to bag", `${look.name} · ${money(total)}`);
                setBagOpen(true);
              }}
              className="inline-flex h-[52px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-ink px-6 text-[15px] font-medium whitespace-nowrap text-ivory transition hover:bg-crimson"
            >
              Add look to bag · {money(total)}
            </button>
            <button
              type="button"
              aria-pressed={saved}
              onClick={() => {
                toggleSavedLook(look.id);
                notify(
                  saved ? "Removed from saved looks" : "Saved look",
                  `${look.name} · ${money(total)}`,
                );
              }}
              className={`inline-flex h-[52px] cursor-pointer items-center gap-2 rounded-full px-6 text-[15px] font-medium transition ${
                saved ? "bg-crimson text-ivory" : "glass-soft hover:bg-white/70"
              }`}
            >
              <Heart
                className={`size-4 ${saved ? "fill-ivory" : ""}`}
                strokeWidth={1.6}
              />
              {saved ? "Saved" : "Save look"}
            </button>
          </div>
          <p className="mt-4 text-[12px] text-ink-muted">
            Colourways are preset previews in this frontend demo. Open the
            AI Atelier for the full Virtual Fitting Room.
          </p>
        </Reveal>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- Newsletter */
function Newsletter() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [done, setDone] = useState(false);
  const notify = useVeluneStore((s) => s.notify);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
      setError("Please enter a valid email address.");
      return;
    }
    setError(undefined);
    setDone(true);
    notify("Welcome to VÉLUNE", "Newsletter preview signup saved on this device.");
  };

  return (
    <section id="newsletter" className={`${container} ${sectionPad} scroll-mt-20 pt-0`}>
      <Reveal className="glass-panel mx-auto max-w-3xl rounded-[1.8rem] px-6 py-12 text-center sm:px-12">
        <p className="eyebrow text-ink-muted">The VÉLUNE letter</p>
        <h2 className="display-title mt-3 text-[38px] sm:text-[50px]">
          First looks, <span className="display-italic">quietly delivered.</span>
        </h2>
        <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-ink-soft">
          New collections, atelier previews and private styling notes. One
          letter, when there is something worth wearing.
        </p>
        {done ? (
          <p className="mx-auto mt-8 flex max-w-md items-center justify-center gap-2 rounded-full bg-ink px-6 py-3.5 text-sm text-ivory">
            <Check className="size-4" strokeWidth={2} />
            You are on the list — preview signup saved locally.
          </p>
        ) : (
          <form onSubmit={submit} noValidate className="mx-auto mt-8 max-w-md">
            <div className="glass-soft flex items-center gap-2 rounded-full p-1.5">
              <label className="sr-only" htmlFor="newsletter-email">
                Email address
              </label>
              <input
                id="newsletter-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="your@email.com"
                aria-invalid={Boolean(error)}
                className="h-11 min-w-0 flex-1 bg-transparent px-4 text-[15px] outline-none placeholder:text-ink-muted/70"
              />
              <button
                type="submit"
                className="h-11 shrink-0 cursor-pointer rounded-full bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson"
              >
                Subscribe
              </button>
            </div>
            {error && (
              <p role="alert" className="mt-3 text-sm text-crimson">
                {error}
              </p>
            )}
          </form>
        )}
        <p className="mt-5 text-[12px] text-ink-muted">
          Demo signup — your email stays in this browser and is not sent or
          stored on a server yet.
        </p>
      </Reveal>
    </section>
  );
}

/* ---------------------------------------------------------------- Homepage */
export default function HomePage() {
  const catalog = useCatalog();
  const productById = (id: string) => catalog.find((p) => p.id === id);
  const newArrivals = catalog.filter((p) => p.isNew);
  const trendingProducts = catalog.filter((p) => p.isTrending);
  const wishlist = useVeluneStore((s) => s.wishlist);
  const recentlyViewed = useVeluneStore((s) => s.recentlyViewed);
  const bag = useVeluneStore((s) => s.bag);
  const trendingIds = new Set(trendingProducts.slice(0, 4).map((p) => p.id));
  const recommended = recommendPersonalized(catalog, {
    viewedIds: recentlyViewed, wishlistIds: wishlist,
    bagIds: [...new Set(bag.map((i) => i.productId))],
  }, 12).filter((r) => !trendingIds.has(r.product.id)).slice(0, 4);
  const viewedProducts = recentlyViewed.map(productById).filter(Boolean).slice(0, 4);
  const remoteCollections = useRemoteCollections();
  const collectionCards = STORE_API_ENABLED
    ? (remoteCollections ?? []).map((c) => ({
        id: c.slug, name: c.name, tagline: c.tagline ?? "",
        image: { src: c.image_src ?? "", alt: c.image_alt ?? c.name,
                 position: undefined as string | undefined,
                 filter: undefined as string | undefined },
      }))
    : mockCollections;

  return (
    <main className="overflow-x-clip">
      <Hero />

      {/* Featured collections */}
      <section id="collections" className={`${container} ${sectionPad} scroll-mt-20`}>
        <SectionHead
          eyebrow="Featured collections"
          title="The season,"
          italic="composed"
          href="/collections"
        />
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {collectionCards.map((collection, index) => (
            <Reveal key={collection.id} delay={index * 0.08}>
              <Link
                href={`/collections?collection=${encodeURIComponent(collection.name)}`}
                className="group relative block overflow-hidden rounded-[1.5rem]"
              >
                <div
                  role="img"
                  aria-label={collection.image.alt}
                  className="aspect-[3/4] w-full bg-[#d9c3d4] bg-cover transition duration-700 group-hover:scale-[1.05]"
                  style={collection.image.src ? {
                    backgroundImage: `url("${collection.image.src}")`,
                    backgroundPosition: collection.image.position ?? "center",
                    filter: collection.image.filter,
                  } : undefined}
                />
                <div
                  aria-hidden
                  className="absolute inset-0 bg-gradient-to-t from-ink/55 via-transparent to-transparent"
                />
                <div className="absolute inset-x-0 bottom-0 p-6 text-ivory">
                  <p className="font-display text-[28px] leading-tight">
                    {collection.name}
                  </p>
                  <p className="mt-1 text-sm text-ivory/85">
                    {collection.tagline}
                  </p>
                  <span className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium">
                    Explore
                    <ArrowRight
                      className="size-3.5 transition-transform group-hover:translate-x-1"
                      strokeWidth={1.8}
                    />
                  </span>
                </div>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      {/* New arrivals */}
      <section id="new-arrivals" className={`${container} ${sectionPad} scroll-mt-20 pt-0`}>
        <SectionHead
          eyebrow="Just landed"
          title="New"
          italic="arrivals"
          href="/new-arrivals"
        />
        <div className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
          {newArrivals.slice(0, 4).map((product, index) => (
            <Reveal key={product.id} delay={index * 0.06}>
              <ProductCard product={product} />
            </Reveal>
          ))}
        </div>
      </section>

      <StylistIntro />
      <ShopTheLook />

      {/* Trending */}
      <section id="trending" className={`${container} ${sectionPad} scroll-mt-20 pt-0`}>
        <SectionHead
          eyebrow="Most wanted"
          title="Trending"
          italic="now"
          href="/trending"
        />
        <div className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
          {trendingProducts.slice(0, 4).map((product, index) => (
            <Reveal key={product.id} delay={index * 0.06}>
              <ProductCard product={product} />
            </Reveal>
          ))}
        </div>
      </section>

      {/* Men / women editorial */}
      <section className={`${container} ${sectionPad} pt-0`}>
        <div className="grid gap-5 md:grid-cols-2">
          {[
            {
              href: "/women",
              eyebrow: "Women",
              title: "Sculpted,",
              italic: "scarlet, certain.",
              image: RUNWAY_PORTRAIT,
              filter: undefined as string | undefined,
              alt: "Women's scarlet tailoring on the runway",
            },
            {
              href: "/men",
              eyebrow: "Men",
              title: "Midnight",
              italic: "tailoring.",
              image: RUNWAY_TORSO_DETAIL,
              filter: "hue-rotate(215deg) saturate(0.5) brightness(0.7)",
              alt: "Men's midnight tailoring, garment detail",
            },
          ].map((panel, index) => (
            <Reveal key={panel.href} delay={index * 0.08}>
              <Link
                href={panel.href}
                className="group relative block overflow-hidden rounded-[1.8rem]"
              >
                <div
                  role="img"
                  aria-label={panel.alt}
                  className="aspect-[4/5] w-full bg-cover bg-[center_top] transition duration-700 group-hover:scale-[1.04] sm:aspect-[5/4] lg:aspect-[4/3]"
                  style={{
                    backgroundImage: `url("${panel.image}")`,
                    filter: panel.filter,
                  }}
                />
                <div
                  aria-hidden
                  className="absolute inset-0 bg-gradient-to-t from-ink/60 via-ink/5 to-transparent"
                />
                <div className="absolute inset-x-0 bottom-0 p-7 text-ivory sm:p-9">
                  <p className="eyebrow text-ivory/80">{panel.eyebrow}</p>
                  <p className="display-title mt-2 text-[40px] sm:text-[52px]">
                    {panel.title}{" "}
                    <span className="display-italic">{panel.italic}</span>
                  </p>
                  <span className="glass-soft mt-5 inline-flex h-11 items-center gap-2 rounded-full px-6 text-sm font-medium text-ink transition group-hover:bg-white/80">
                    Shop {panel.eyebrow.toLowerCase()}
                    <ArrowRight className="size-4" strokeWidth={1.8} />
                  </span>
                </div>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Recommendations */}
      <section id="recommendations" className={`${container} ${sectionPad} scroll-mt-20 pt-0`}>
        <SectionHead
          eyebrow="Personalized preview"
          title="Recommended"
          italic="for you"
          href="/for-you"
          linkLabel="Your For You page"
        />
        {STORE_API_ENABLED ? (
          <PersonalizedSection limit={4} />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
              {recommended.map(({ product, reason }, index) => (
                <Reveal key={product.id} delay={index * 0.06}>
                  <ProductCard product={product} />
                  <p className="px-1 pt-2 text-[12px] tracking-wide text-crimson">{reason}</p>
                </Reveal>
              ))}
            </div>
            <p className="mt-6 text-[12px] text-ink-muted">
              Demo logic from your views, wishlist and bag on this device only.
            </p>
          </>
        )}
      </section>

      {viewedProducts.length > 0 && (
        <section className={`${container} ${sectionPad} pt-0`}>
          <SectionHead eyebrow="Recently viewed" title="Pick up" italic="where you left off" href="/for-you" linkLabel="All for you" />
          <div className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
            {viewedProducts.map((product) => product && <ProductCard key={product.id} product={product} />)}
          </div>
        </section>
      )}

      <Newsletter />
    </main>
  );
}
