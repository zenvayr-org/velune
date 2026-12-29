"use client";

import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Heart,
  Plus,
} from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useRef, useState, type FormEvent, type ReactNode, type TouchEvent } from "react";
import ProductCard from "@/components/ui/ProductCard";
import { Chip } from "@/components/ui/GlassPanel";
import {
  CAMPAIGN_STYLIST,
  CAMPAIGN_SUMMER,
  CAMPAIGN_WINTER,
  COLOURWAY_FILTERS,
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
      initial={reduce ? false : { opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.45, delay, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

function SectionHead({
  title,
  href,
  linkLabel,
}: {
  eyebrow?: string;
  title: string;
  italic?: string;
  href?: string;
  linkLabel?: string;
}) {
  return (
    <Reveal className="mb-6 flex flex-wrap items-baseline justify-between gap-3">
      <h2 className="text-[24px] font-normal tracking-[-0.01em] sm:text-[28px]">{title}</h2>
      {href && (
        <Link href={href} className="group inline-flex items-center gap-1.5 text-sm underline-offset-4 transition hover:underline">
          {linkLabel ?? "View all"}
          <ArrowUpRight className="size-4" strokeWidth={1.5} />
        </Link>
      )}
    </Reveal>
  );
}

const container = "w-full px-4 sm:px-6 lg:px-10";
const sectionPad = "py-10 sm:py-14";

/* ------------------------------------------------------------------ Hero */
const CAMPAIGNS = [
  {
    title: "Winter 26",
    linkLabel: "Shop the collection",
    href: "/collections",
    src: CAMPAIGN_WINTER,
    alt: "Model in a burgundy wool coat in coastal mist, Winter 26 campaign",
    position: "68% 30%",
  },
  {
    title: "Summer tailoring",
    linkLabel: "Shop the collection",
    href: "/women",
    src: CAMPAIGN_SUMMER,
    alt: "Model in ivory summer tailoring carrying a red bag",
    position: "50% 25%",
  },
  {
    title: "Personal stylist",
    linkLabel: "Meet your stylist",
    href: "/stylist",
    src: CAMPAIGN_STYLIST,
    alt: "Model in a scarlet tailored suit with a black mini tote",
    position: "50% 20%",
  },
];

function Hero() {
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);
  const touchX = useRef<number | null>(null);
  const slide = CAMPAIGNS[index];
  const go = (next: number) =>
    setIndex(((next % CAMPAIGNS.length) + CAMPAIGNS.length) % CAMPAIGNS.length);
  const onTouchStart = (e: TouchEvent) => { touchX.current = e.touches[0].clientX; };
  const onTouchEnd = (e: TouchEvent) => {
    if (touchX.current === null) return;
    const dx = e.changedTouches[0].clientX - touchX.current;
    if (Math.abs(dx) > 48) go(index + (dx < 0 ? 1 : -1));
    touchX.current = null;
  };
  return (
    <section
      aria-label="VÉLUNE campaign"
      aria-roledescription="carousel"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") go(index + 1);
        if (e.key === "ArrowLeft") go(index - 1);
      }}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      className="relative h-[100svh] min-h-[560px] w-full overflow-hidden bg-espresso"
    >
      {CAMPAIGNS.map((item, i) => (
        /* eslint-disable-next-line @next/next/no-img-element -- local campaign crop, plain img paints before hydration */
        <img
          key={item.src}
          src={item.src}
          alt={i === index ? item.alt : ""}
          aria-hidden={i !== index}
          fetchPriority={i === 0 ? "high" : "low"}
          loading={i === 0 ? "eager" : "lazy"}
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
          style={{
            objectPosition: item.position,
            opacity: i === index ? 1 : 0,
            transition: reduce ? "none" : "opacity 550ms ease",
          }}
        />
      ))}
      <div className="absolute bottom-[max(2.75rem,env(safe-area-inset-bottom))] left-4 text-white sm:left-9 lg:left-10">
        <h1 className="text-[clamp(32px,4vw,44px)] leading-none font-normal tracking-[-0.01em]">
          {slide.title}
        </h1>
        <Link href={slide.href}
          className="mt-3 inline-block text-[15px] underline underline-offset-[6px] transition hover:text-white/70">
          {slide.linkLabel}
        </Link>
      </div>
      <div className="absolute right-4 bottom-[max(2.75rem,env(safe-area-inset-bottom))] flex items-center gap-5 text-white sm:right-9 lg:right-10">
        <button type="button" aria-label="Previous campaign" onClick={() => go(index - 1)}
          className="-m-2 cursor-pointer p-2.5 transition duration-150 hover:text-white/70">
          <ArrowLeft className="size-5" strokeWidth={1.5} />
        </button>
        <span aria-live="polite" className="text-[14px] tabular-nums">
          {String(index + 1).padStart(2, "0")} / {String(CAMPAIGNS.length).padStart(2, "0")}
        </span>
        <button type="button" aria-label="Next campaign" onClick={() => go(index + 1)}
          className="-m-2 cursor-pointer p-2.5 transition duration-150 hover:text-white/70">
          <ArrowRight className="size-5" strokeWidth={1.5} />
        </button>
      </div>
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
      <div className="grid overflow-hidden border border-line bg-white lg:grid-cols-2">
        <div className="relative min-h-[300px] lg:min-h-[480px]">
          <div
            role="img"
            aria-label="Model in scarlet tailoring on the mirrored runway"
            className="absolute inset-0 bg-cover bg-[center_20%]"
            style={{
              backgroundImage: `url("${RUNWAY_PORTRAIT_RIGHT}")`,
            }}
          />
          <span className="absolute top-5 left-5 bg-white px-3 py-1.5 text-[13px]">
            Personal stylist
          </span>
        </div>
        <div className="p-6 sm:p-10 lg:p-12">
          <p className="text-[13px] text-ink-muted">AI-powered personal stylist</p>
          <h2 className="mt-2 text-[26px] font-normal sm:text-[30px]">
            Tell it the occasion.{" "}
            It composes the look.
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
            <p className="text-[16px] leading-relaxed text-ink-soft">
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
                    <span className="text-[15px]">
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
                className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-[2px] bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson"
              >
                <Plus className="size-4" strokeWidth={1.8} />
                Add this look · {money(total)}
              </button>
              <Link
                href="/stylist"
                className="inline-flex h-11 items-center rounded-[2px] border border-ink/25 px-6 text-sm font-medium transition hover:border-ink hover:bg-ivory"
              >
                Open the AI stylist
              </Link>
              <Link
                href="/atelier"
                className="inline-flex h-11 items-center rounded-[2px] px-4 text-sm font-medium underline-offset-4 transition hover:text-crimson hover:underline"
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
        <Reveal className="relative min-h-[400px] overflow-hidden rounded-[2px] sm:min-h-[500px]">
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
          <span className="absolute top-5 left-5 bg-white px-3 py-1.5 text-[13px]">
            {look.name} look
          </span>
          <span className="absolute right-5 bottom-5 bg-white px-5 py-3">
            <span className="block text-[13px] text-ink-muted">Complete outfit</span>
            <span className="text-[22px]">{money(total)}</span>
          </span>
        </Reveal>

        <Reveal delay={0.1} className="flex flex-col border border-line bg-white p-6 sm:p-8">
          <p className="text-[13px] text-ink-muted">Choose a colourway</p>
          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Look colourway">
            {mockLooks.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={item.id === lookId}
                onClick={() => setLookId(item.id)}
                className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-[2px] px-4 text-sm transition ${
                  item.id === lookId
                    ? "bg-ink text-ivory"
                    : "surface-soft hover:bg-ivory"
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
          <p className="mt-5 text-[15px] text-ink-soft">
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
                    className="surface-soft aspect-[156/148] w-[72px] shrink-0 rounded-[2px] bg-cover bg-center"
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
                    <p className="text-[15px] leading-tight">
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
                    className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-[2px] bg-ink text-ivory transition hover:bg-crimson"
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
              className="inline-flex h-[52px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-[2px] bg-ink px-6 text-[15px] font-medium whitespace-nowrap text-ivory transition hover:bg-crimson"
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
              className={`inline-flex h-[52px] cursor-pointer items-center gap-2 rounded-[2px] px-6 text-[15px] font-medium transition ${
                saved ? "bg-crimson text-ivory" : "surface-soft hover:bg-ivory"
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
      <Reveal className="mx-auto max-w-3xl border border-line bg-ivory px-6 py-10 text-center sm:px-12">
        <p className="text-[13px] text-ink-muted">The VÉLUNE letter</p>
        <h2 className="mt-2 text-[26px] font-normal sm:text-[30px]">
          First looks, quietly delivered.
        </h2>
        <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-ink-soft">
          New collections, atelier previews and private styling notes. One
          letter, when there is something worth wearing.
        </p>
        {done ? (
          <p className="mx-auto mt-8 flex max-w-md items-center justify-center gap-2 rounded-[2px] bg-ink px-6 py-3.5 text-sm text-ivory">
            <Check className="size-4" strokeWidth={2} />
            You are on the list — preview signup saved locally.
          </p>
        ) : (
          <form onSubmit={submit} noValidate className="mx-auto mt-8 max-w-md">
            <div className="surface-soft flex items-center gap-2 rounded-[2px] p-1.5">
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
                className="h-11 shrink-0 cursor-pointer rounded-[2px] bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson"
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

      {/* New arrivals */}
      <section id="new-arrivals" className={`${container} ${sectionPad} scroll-mt-20`}>
        <SectionHead
          title="New arrivals"
          href="/new-arrivals"
        />
        <div className="grid grid-cols-2 gap-x-2 gap-y-8 lg:grid-cols-4">
          {newArrivals.slice(0, 4).map((product, index) => (
            <Reveal key={product.id} delay={index * 0.06}>
              <ProductCard product={product} />
            </Reveal>
          ))}
        </div>
      </section>

      {/* Men / women editorial */}
      <section className={`${container} ${sectionPad} pt-0`}>
        <div className="grid gap-x-2 gap-y-8 md:grid-cols-2">
          {[
            {
              href: "/women",
              eyebrow: "Women",
              title: "Women",
              image: CAMPAIGN_SUMMER,
              filter: undefined as string | undefined,
              alt: "Women's summer tailoring with a red bag",
            },
            {
              href: "/men",
              eyebrow: "Men",
              title: "Men",
              image: RUNWAY_TORSO_DETAIL,
              filter: "hue-rotate(215deg) saturate(0.5) brightness(0.7)",
              alt: "Men's midnight tailoring, garment detail",
            },
          ].map((panel, index) => (
            <Reveal key={panel.href} delay={index * 0.08}>
              <Link
                href={panel.href}
                className="group block"
              >
                <div
                  role="img"
                  aria-label={panel.alt}
                  className="aspect-[4/5] w-full bg-cover bg-[center_top] transition duration-300 group-hover:opacity-90 sm:aspect-[5/4] lg:aspect-[4/3]"
                  style={{
                    backgroundImage: `url("${panel.image}")`,
                    filter: panel.filter,
                  }}
                />
                <div className="flex items-baseline justify-between pt-3">
                  <p className="text-[18px]">{panel.title}</p>
                  <span className="inline-flex items-center gap-1.5 text-sm underline-offset-4 group-hover:underline">
                    Shop {panel.eyebrow.toLowerCase()}
                    <ArrowRight className="size-4" strokeWidth={1.5} />
                  </span>
                </div>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Featured collections */}
      <section id="collections" className={`${container} ${sectionPad} scroll-mt-20`}>
        <SectionHead
          title="Collections"
          href="/collections"
        />
        <div className="grid grid-cols-2 gap-x-2 gap-y-8 xl:grid-cols-4">
          {collectionCards.map((collection, index) => (
            <Reveal key={collection.id} delay={index * 0.08}>
              <Link
                href={`/collections?collection=${encodeURIComponent(collection.name)}`}
                className="group block"
              >
                <div
                  role="img"
                  aria-label={collection.image.alt}
                  className="aspect-[3/4] w-full overflow-hidden bg-product bg-cover transition duration-300 group-hover:opacity-90"
                  style={collection.image.src ? {
                    backgroundImage: `url("${collection.image.src}")`,
                    backgroundPosition: collection.image.position ?? "center",
                    filter: collection.image.filter,
                  } : undefined}
                />
                <div className="pt-3">
                  <p className="text-[16px]">
                    {collection.name}
                  </p>
                  <p className="mt-0.5 text-sm text-ink-muted">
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

      {/* Trending */}
      <section id="trending" className={`${container} ${sectionPad} scroll-mt-20 pt-0`}>
        <SectionHead
          title="Trending"
          href="/trending"
        />
        <div className="grid grid-cols-2 gap-x-2 gap-y-8 lg:grid-cols-4">
          {trendingProducts.slice(0, 4).map((product, index) => (
            <Reveal key={product.id} delay={index * 0.06}>
              <ProductCard product={product} />
            </Reveal>
          ))}
        </div>
      </section>

      <StylistIntro />
      <ShopTheLook />

      {/* Recommendations */}
      <section id="recommendations" className={`${container} ${sectionPad} scroll-mt-20 pt-0`}>
        <SectionHead
          title="Recommended for you"
          href="/for-you"
          linkLabel="Your For You page"
        />
        {STORE_API_ENABLED ? (
          <PersonalizedSection limit={4} />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-x-2 gap-y-8 lg:grid-cols-4">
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
          <SectionHead title="Recently viewed" href="/for-you" linkLabel="All for you" />
          <div className="grid grid-cols-2 gap-x-2 gap-y-8 lg:grid-cols-4">
            {viewedProducts.map((product) => product && <ProductCard key={product.id} product={product} />)}
          </div>
        </section>
      )}

      <Newsletter />
    </main>
  );
}
