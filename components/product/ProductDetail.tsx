"use client";

import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Heart,
  Minus,
  Plus,
  Sparkles,
  Star,
  ZoomIn,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/Dialog";
import ProductCard from "@/components/ui/ProductCard";
import {
  RUNWAY_LOWER,
  RUNWAY_PORTRAIT,
  RUNWAY_TORSO_DETAIL,
  colourwayFilter,
} from "@/lib/assets";
import { colourwayName, colourwayText, productColors, productStock, sortBySize } from "@/lib/catalog";
import { money } from "@/lib/format";
import { useCatalog } from "@/lib/useCatalog";
import {
  careInstructions,
  colourCompatibility,
  completeTheLook,
  mockReviews,
  recommendedForYou,
  similarProducts,
} from "@/lib/recommendations";
import type { Product, ProductImage } from "@/lib/types";
import {
  STORE_API_ENABLED, StoreApiError, storeApi, type ApiReview,
} from "@/lib/api/store-client";
import { ProductCardSkeleton } from "@/components/ui/Skeleton";
import {
  CompleteTheLookSection, PersonalizedSection, SimilarSection,
} from "@/components/ai/RecommendationRail";
import { useVeluneStore } from "@/store/useVeluneStore";

const container = "mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-10";

function imageStyle(image: ProductImage, colour: string) {
  return {
    backgroundImage: `url("${image.src}")`,
    backgroundSize: image.crop ? "1440% auto" : "cover",
    backgroundPosition: image.crop
      ? `79.2% ${image.crop.position.split(" ")[1] ?? "center"}`
      : (image.position ?? "center"),
    filter: image.exactColour
      ? undefined
      : (colourwayFilter(colour) ?? image.filter),
  } as const;
}

/**
 * Product details (Step 4): gallery with zoom/lightbox/swipe, colour and
 * size selection with stock, size guide, quantity, bag/wishlist,
 * accordions, mock reviews and simulated-AI styling sections.
 */
function ProductDetailView({ product: seedProduct }: { product: Product }) {
  const catalog = useCatalog();
  // API mode: seedProduct was just fetched by slug from FastAPI and is
  // authoritative (price/stock); demo mode applies local admin overrides.
  const product = STORE_API_ENABLED
    ? seedProduct
    : catalog.find((p) => p.id === seedProduct.id) ?? seedProduct;
  const addToBag = useVeluneStore((s) => s.addToBag);
  const setBagOpen = useVeluneStore((s) => s.setBagOpen);
  const wishlist = useVeluneStore((s) => s.wishlist);
  const toggleWishlist = useVeluneStore((s) => s.toggleWishlist);
  const notify = useVeluneStore((s) => s.notify);
  const wished = wishlist.includes(product.id);

  const colors = productColors(product);
  const [colour, setColour] = useState(colors[0]?.color ?? "");
  const sizes = sortBySize(product.variants.filter((v) => v.color === colour));
  const [size, setSize] = useState(
    () => sizes.find((v) => v.size === "M" && v.stock > 0)?.size ??
      sizes.find((v) => v.stock > 0)?.size ?? sizes[0]?.size ?? "",
  );
  const recordView = useVeluneStore((s) => s.recordView);
  useEffect(() => { recordView(product.id); }, [product.id, recordView]);
  const [quantity, setQuantity] = useState(1);
  const [guideOpen, setGuideOpen] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [origin, setOrigin] = useState("50% 50%");
  const [zooming, setZooming] = useState(false);
  const touchX = useRef<number | null>(null);

  const displayName = colourwayName(product.name, colour, colors.map((c) => c.color));
  const variant = sizes.find((v) => v.size === size) ?? sizes[0];
  const totalStock = productStock(product);

  const gallery: ProductImage[] = (() => {
    const base = [...product.images];
    if (!STORE_API_ENABLED && product.category !== "Footwear") {
      base.push(
        { src: RUNWAY_PORTRAIT, alt: `${displayName} on the runway` },
        { src: RUNWAY_TORSO_DETAIL, alt: `${displayName} garment detail` },
        { src: RUNWAY_LOWER, alt: `${displayName} styled look` },
      );
    }
    const seen = new Set<string>();
    return base.filter((img) => {
      const key = img.src + (img.crop?.position ?? "");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  })();
  const image = gallery[Math.min(index, gallery.length - 1)];

  const complete = completeTheLook(product, catalog, 3, colour);
  const similar = similarProducts(product, catalog, 4);
  const taste = wishlist
    .map((id) => catalog.find((p) => p.id === id)?.category)
    .filter((c): c is string => Boolean(c));
  const recommended = recommendedForYou(catalog, 4, [product.id], taste);
  const demoReviews = mockReviews(product);
  const [apiReviews, setApiReviews] = useState<ApiReview[] | null>(null);
  useEffect(() => {
    if (!STORE_API_ENABLED) return;
    const controller = new AbortController();
    storeApi.reviews(product.slug, controller.signal)
      .then((page) => setApiReviews(page.items))
      .catch(() => { if (!controller.signal.aborted) setApiReviews([]); });
    return () => controller.abort();
  }, [product.slug]);

  const step = (delta: number) =>
    setIndex((i) => (i + delta + gallery.length) % gallery.length);

  return (
    <main className="overflow-x-clip">
      <section className={`${container} pt-28 pb-16 sm:pt-36 sm:pb-24`}>
        <nav aria-label="Breadcrumb" className="text-[13px] text-ink-muted">
          <Link href="/" className="transition hover:text-crimson">Home</Link>
          {" · "}
          <Link href="/collections" className="transition hover:text-crimson">Collections</Link>
          {" · "}
          <Link
            href={`/collections?category=${encodeURIComponent(product.category)}`}
            className="transition hover:text-crimson"
          >
            {product.category}
          </Link>
          {" · "}
          <span aria-current="page" className="text-ink">{displayName}</span>
        </nav>

        <div className="mt-8 grid gap-10 lg:grid-cols-2 lg:gap-16">
          {/* Gallery */}
          <div>
            <div
              className="glass-soft relative aspect-[3/4] overflow-hidden rounded-[1.8rem] bg-[#e3cfdd]"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setOrigin(
                  `${((e.clientX - rect.left) / rect.width) * 100}% ${((e.clientY - rect.top) / rect.height) * 100}%`,
                );
              }}
              onMouseEnter={() => setZooming(true)}
              onMouseLeave={() => setZooming(false)}
              onTouchStart={(e) => {
                touchX.current = e.touches[0].clientX;
              }}
              onTouchEnd={(e) => {
                if (touchX.current === null) return;
                const delta = e.changedTouches[0].clientX - touchX.current;
                if (Math.abs(delta) > 40) step(delta < 0 ? 1 : -1);
                touchX.current = null;
              }}
            >
              <div
                role="img"
                aria-label={image ? `${displayName} in ${colour} — image ${index + 1} of ${gallery.length}` : `${displayName} — photography coming soon`}
                className="absolute inset-0 bg-cover bg-center transition-transform duration-300"
                style={{
                  ...(image ? imageStyle(image, colour) : {}),
                  transform: zooming ? "scale(1.7)" : "scale(1)",
                  transformOrigin: origin,
                }}
              />
              {product.isNew && totalStock > 0 && (
                <span className="eyebrow absolute top-4 left-4 rounded-full bg-white/85 px-3 py-1 text-[10px] backdrop-blur">
                  New
                </span>
              )}
              {totalStock === 0 && (
                <span className="eyebrow absolute top-4 left-4 rounded-full bg-ink/85 px-3 py-1 text-[10px] text-ivory">
                  Sold out
                </span>
              )}
              <button
                type="button"
                aria-label="Zoom image"
                onClick={() => setZoomOpen(true)}
                className="absolute right-4 bottom-4 grid size-10 cursor-pointer place-items-center rounded-full bg-white/85 backdrop-blur transition hover:bg-white"
              >
                <ZoomIn className="size-5" strokeWidth={1.6} />
              </button>
              {gallery.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous image"
                    onClick={() => step(-1)}
                    className="absolute top-1/2 left-3 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-white/80 backdrop-blur transition hover:bg-white"
                  >
                    <ChevronLeft className="size-5" strokeWidth={1.6} />
                  </button>
                  <button
                    type="button"
                    aria-label="Next image"
                    onClick={() => step(1)}
                    className="absolute top-1/2 right-3 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-white/80 backdrop-blur transition hover:bg-white"
                  >
                    <ChevronRight className="size-5" strokeWidth={1.6} />
                  </button>
                </>
              )}
            </div>
            <div className="mt-4 flex gap-3" role="group" aria-label="Product images">
              {gallery.map((thumb, i) => (
                <button
                  key={thumb.src + i}
                  type="button"
                  aria-label={`Show image ${i + 1}: ${thumb.alt}`}
                  aria-pressed={i === index}
                  onClick={() => setIndex(i)}
                  className={`relative aspect-[3/4] w-16 cursor-pointer overflow-hidden rounded-xl bg-cover bg-center transition sm:w-20 ${
                    i === index ? "ring-2 ring-ink ring-offset-2 ring-offset-blush-200" : "opacity-75 hover:opacity-100"
                  }`}
                  style={imageStyle(thumb, colour)}
                />
              ))}
            </div>
            <p className="mt-3 text-[12px] text-ink-muted">
              Hover to magnify, tap zoom for full view, swipe on mobile.
              {product.category === "Footwear"
                ? " Footwear imagery is AI-generated demo product imagery."
                : " Colourways are preset previews of the supplied artwork."}
            </p>
          </div>

          {/* Details */}
          <div>
            <p className="eyebrow text-ink-muted">
              {product.collection} · {product.category} · {product.gender}
            </p>
            <h1 className="display-title mt-3 text-[44px] sm:text-[60px]">{displayName}</h1>
            <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
              <span className="flex" aria-label={`Rated ${product.rating} out of 5`}>
                {Array.from({ length: 5 }, (_, i) => (
                  <Star
                    key={i}
                    className={`size-4 ${i < Math.round(product.rating) ? "fill-gold text-gold" : "text-ink-muted"}`}
                    strokeWidth={1.5}
                  />
                ))}
              </span>
              {product.rating.toFixed(1)} · {product.reviewCount} reviews{STORE_API_ENABLED ? "" : " (demo)"}
            </p>
            <p className="font-display mt-4 text-[36px] leading-none">{money(variant?.price ?? product.price)}</p>
            <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-ink-soft">
              {colourwayText(product.description, colour, colors.map((c) => c.color))}
            </p>
            <p className="mt-2 text-[13px] text-ink-muted">
              {product.fabric} · {product.occasion.join(" · ")}
            </p>

            <p className="mt-7 text-[13px] font-medium tracking-wide">
              Colour — <span className="text-ink-soft">{colour}</span>
            </p>
            <div className="mt-2.5 flex gap-2.5">
              {colors.map((c) => (
                <button
                  key={c.color}
                  type="button"
                  aria-label={`Colour ${c.color}`}
                  title={c.color}
                  aria-pressed={colour === c.color}
                  onClick={() => {
                    setColour(c.color);
                    const next = sortBySize(product.variants.filter((v) => v.color === c.color));
                    setSize(next.find((v) => v.size === "M" && v.stock > 0)?.size ?? next.find((v) => v.stock > 0)?.size ?? next[0]?.size ?? "");
                  }}
                  className={`size-10 cursor-pointer rounded-full border-2 transition ${
                    colour === c.color ? "scale-110 border-ink" : "border-white/90"
                  }`}
                  style={{ background: c.colorHex }}
                />
              ))}
            </div>
            <p className="glass-soft mt-4 rounded-2xl px-5 py-4 text-sm leading-relaxed text-ink-soft">
              <span className="eyebrow mr-2 text-ink-muted">Colour pairing · demo AI</span>
              {colourCompatibility(colour)}
            </p>

            <div className="mt-7 flex items-center justify-between gap-4">
              <p className="text-[13px] font-medium tracking-wide">Size</p>
              <button
                type="button"
                onClick={() => setGuideOpen(true)}
                className="cursor-pointer text-[13px] underline-offset-4 transition hover:text-crimson hover:underline"
              >
                Size guide
              </button>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {sizes.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  disabled={v.stock === 0}
                  aria-pressed={size === v.size}
                  aria-label={`Size ${v.size}${v.stock === 0 ? ", sold out" : v.stock <= 5 ? `, only ${v.stock} left` : ""}`}
                  onClick={() => setSize(v.size)}
                  className={`h-11 min-w-12 cursor-pointer rounded-full px-4 text-sm transition disabled:cursor-not-allowed disabled:line-through disabled:opacity-40 ${
                    size === v.size ? "bg-ink text-ivory" : "bg-white/70 text-ink hover:bg-white"
                  }`}
                >
                  {v.size}
                </button>
              ))}
            </div>
            <p className="mt-3 text-[13px] text-ink-muted" role="status">
              {totalStock === 0
                ? "Sold out in every colour and size."
                : variant && variant.stock > 0
                  ? variant.stock <= 5
                    ? `Only ${variant.stock} left in ${colour} · ${size}.`
                    : `In stock — ${colour} · ${size} ready to ship (demo).`
                  : "This size is sold out in the selected colour."}
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1 rounded-full bg-white/70 p-1">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="grid size-10 cursor-pointer place-items-center rounded-full transition hover:bg-white"
                >
                  <Minus className="size-4" strokeWidth={1.6} />
                </button>
                <span className="min-w-7 text-center text-sm font-medium" aria-label={`Quantity ${quantity}`}>
                  {quantity}
                </span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  onClick={() => setQuantity((q) => Math.min(variant?.stock ?? 9, q + 1))}
                  className="grid size-10 cursor-pointer place-items-center rounded-full transition hover:bg-white"
                >
                  <Plus className="size-4" strokeWidth={1.6} />
                </button>
              </div>
              <button
                type="button"
                disabled={!variant || variant.stock === 0}
                onClick={() => {
                  if (!variant) return;
                  addToBag(product.id, variant.id, quantity);
                  notify("Added to bag", `${displayName} · ${colour} · ${size} × ${quantity}`);
                  setBagOpen(true);
                }}
                className="h-[52px] flex-1 cursor-pointer rounded-full bg-ink px-6 text-[15px] font-medium whitespace-nowrap text-ivory transition hover:bg-crimson disabled:cursor-not-allowed disabled:opacity-50"
              >
                Add to bag · {money((variant?.price ?? product.price) * quantity)}
              </button>
              <button
                type="button"
                aria-label={wished ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
                aria-pressed={wished}
                onClick={() => toggleWishlist(product.id)}
                className="grid size-[52px] cursor-pointer place-items-center rounded-full bg-white/70 transition hover:bg-white"
              >
                <Heart className={`size-5 ${wished ? "fill-crimson text-crimson" : "text-ink"}`} strokeWidth={1.6} />
              </button>
            </div>

            <div className="mt-9 divide-y divide-ink/10 border-y hairline">
              {[
                {
                  title: "Description & fit",
                  body: `${colourwayText(product.description, colour, colors.map((c) => c.color))} Cut in ${product.fabric.toLowerCase()} for ${product.occasion.join(", ")}. Model wears size M. True to size — size up for an oversized runway line.`,
                },
                { title: "Materials & care", body: `${product.fabric}. ${careInstructions(product)}` },
                {
                  title: "Delivery & returns",
                  body: "Demo storefront: no real orders yet. Planned: nationwide delivery in Pakistan in 3–5 working days, international in 7–12, free returns within 14 days of delivery on unworn pieces with tags.",
                },
              ].map((section) => (
                <details key={section.title} className="group py-4">
                  <summary className="font-display cursor-pointer list-none text-[20px] transition hover:text-crimson [&::-webkit-details-marker]:hidden">
                    {section.title}
                    <span aria-hidden className="float-right text-ink-muted transition group-open:rotate-45">+</span>
                  </summary>
                  <p className="mt-2.5 max-w-lg text-sm leading-relaxed text-ink-soft">{section.body}</p>
                </details>
              ))}
            </div>

            <div className="glass-panel mt-8 rounded-[1.5rem] p-6">
              <p className="eyebrow flex items-center gap-2 text-ink-muted">
                <Sparkles className="size-4" strokeWidth={1.5} /> Style with AI · simulated demo
              </p>
              <p className="display-italic mt-2.5 text-[20px] leading-snug text-ink-soft">
                See the {colour.toLowerCase()} look in the Virtual Fitting Room, or ask the stylist what completes it.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Link href="/atelier" className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson">
                  Open AI Atelier <ArrowRight className="size-4" strokeWidth={1.8} />
                </Link>
                <Link href="/stylist" className="glass-soft inline-flex h-11 items-center rounded-full px-6 text-sm font-medium transition hover:bg-white/70">
                  Ask the AI stylist
                </Link>
              </div>
            </div>
          </div>
        </div>

        {STORE_API_ENABLED ? (
          <>
            <section className="mt-20">
              <h2 className="display-title text-[34px] sm:text-[42px]">
                Complete <span className="display-italic">the look</span>
              </h2>
              <p className="mt-2 text-sm text-ink-soft">
                Complementary pieces from the live catalog; colour harmony
                is a styling suggestion.
              </p>
              <div className="mt-6">
                <CompleteTheLookSection slug={product.slug} limit={4} />
              </div>
            </section>
            <section className="mt-20">
              <h2 className="display-title text-[34px] sm:text-[42px]">
                Similar <span className="display-italic">pieces</span>
              </h2>
              <div className="mt-6">
                <SimilarSection slug={product.slug} limit={4} />
              </div>
            </section>
            <section className="mt-20">
              <h2 className="display-title text-[34px] sm:text-[42px]">
                Recommended <span className="display-italic">for you</span>
              </h2>
              <div className="mt-6">
                <PersonalizedSection limit={4} />
              </div>
            </section>
          </>
        ) : (
          <>
            <ProductRow title="Complete" italic="the look" note="Simulated AI pairing from the catalog" products={complete} />
            <ProductRow title="Similar" italic="pieces" products={similar} />
            <ProductRow title="Recommended" italic="for you" note="Demo recommendations from your wishlist and views on this device" products={recommended} />
          </>
        )}

        {/* Reviews */}
        <section aria-labelledby="reviews-title" className="mt-20">
          <p className="eyebrow text-ink-muted">Reviews{STORE_API_ENABLED ? "" : " · demo"}</p>
          <h2 id="reviews-title" className="display-title mt-3 text-[38px] sm:text-[50px]">
            Worn &amp; <span className="display-italic">loved.</span>
          </h2>
          <p className="mt-3 flex items-center gap-2 text-sm text-ink-soft">
            <Star className="size-4 fill-gold text-gold" strokeWidth={1.5} />
            {product.rating.toFixed(1)} average from {product.reviewCount} {STORE_API_ENABLED ? "" : "demo "}reviews
          </p>
          {STORE_API_ENABLED && apiReviews !== null && apiReviews.length === 0 && (
            <p className="glass-panel mt-8 max-w-xl rounded-[1.5rem] p-7 text-sm text-ink-soft">
              No approved reviews yet for this piece.
            </p>
          )}
          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {(STORE_API_ENABLED
              ? (apiReviews ?? []).map((r) => ({
                  author: r.author_name, title: r.title || "Review",
                  body: r.body, rating: r.rating,
                  date: new Date(r.created_at).toLocaleDateString(),
                }))
              : demoReviews).map((review) => (
              <article key={review.author + review.title} className="glass-panel rounded-[1.5rem] p-6">
                <p className="flex" aria-label={`${review.rating} out of 5 stars`}>
                  {Array.from({ length: 5 }, (_, i) => (
                    <Star key={i} className={`size-4 ${i < review.rating ? "fill-gold text-gold" : "text-ink-muted"}`} strokeWidth={1.5} />
                  ))}
                </p>
                <h3 className="font-display mt-3 text-[22px]">{review.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">{review.body}</p>
                <p className="mt-4 text-[12px] tracking-wide text-ink-muted">
                  {review.author} · {review.date}
                </p>
              </article>
            ))}
          </div>
        </section>
      </section>

      <Modal open={guideOpen} title="Size guide" onClose={() => setGuideOpen(false)}>
        <p className="text-sm leading-relaxed text-ink-soft">
          VÉLUNE tailoring is cut true to size with a sculpted shoulder.
          Between sizes, choose the larger for the runway line.
        </p>
        <table className="mt-5 w-full text-left text-sm">
          <thead>
            <tr className="border-b hairline text-ink-muted">
              <th className="py-2 pr-3 font-medium">Size</th>
              <th className="py-2 pr-3 font-medium">Chest (in)</th>
              <th className="py-2 pr-3 font-medium">Waist (in)</th>
              <th className="py-2 font-medium">Footwear</th>
            </tr>
          </thead>
          <tbody>
            {[
              ["XS", "32–34", "25–27", "UK 6"],
              ["S", "34–36", "27–29", "UK 7"],
              ["M", "36–38", "29–31", "UK 8"],
              ["L", "38–41", "31–34", "UK 9"],
              ["XL", "41–44", "34–37", "UK 10"],
            ].map((row) => (
              <tr key={row[0]} className="border-b hairline last:border-0">
                {row.map((cell, i) => (
                  <td key={cell} className={`py-2.5 pr-3 ${i === 0 ? "font-medium" : "text-ink-soft"}`}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-4 text-[12px] text-ink-muted">Demo measurements for the frontend preview.</p>
      </Modal>

      <Modal open={zoomOpen} title={displayName} onClose={() => setZoomOpen(false)}>
        <div
          role="img"
          aria-label={`${displayName} in ${colour}, enlarged`}
          className="relative aspect-[3/4] overflow-hidden rounded-[1.2rem] bg-cover bg-center"
          style={imageStyle(image, colour)}
        />
        <div className="mt-4 flex items-center justify-between">
          <button type="button" onClick={() => step(-1)} className="inline-flex h-10 cursor-pointer items-center gap-1 rounded-full bg-white/70 px-4 text-sm transition hover:bg-white">
            <ChevronLeft className="size-4" /> Previous
          </button>
          <span className="text-sm text-ink-muted">{index + 1} / {gallery.length}</span>
          <button type="button" onClick={() => step(1)} className="inline-flex h-10 cursor-pointer items-center gap-1 rounded-full bg-white/70 px-4 text-sm transition hover:bg-white">
            Next <ChevronRight className="size-4" />
          </button>
        </div>
      </Modal>
    </main>
  );
}

function ProductRow({
  title,
  italic,
  note,
  products,
}: {
  title: string;
  italic: string;
  note?: string;
  products: Product[];
}) {
  if (products.length === 0) return null;
  return (
    <section className="mt-20" aria-label={`${title} ${italic}`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="display-title text-[38px] sm:text-[50px]">
          {title} <span className="display-italic">{italic}</span>
        </h2>
        {note && <p className="text-[13px] text-ink-muted">{note}</p>}
      </div>
      <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
        {products.map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </div>
    </section>
  );
}

/**
 * Phase 7.1: in API mode the detail page always fetches the product by
 * slug from FastAPI (fresh price/stock, archived = 404) and never falls
 * back to the seed/mock product. Demo mode keeps the seed behaviour.
 */
export default function ProductDetail({ product: seedProduct }: { product: Product }) {
  const [remote, setRemote] = useState<Product | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">(
    STORE_API_ENABLED ? "loading" : "ready");
  const [error, setError] = useState("");
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!STORE_API_ENABLED) return;
    const controller = new AbortController();
    storeApi.getProduct(seedProduct.slug, controller.signal)
      .then((product) => { setRemote(product); setState("ready"); })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof StoreApiError && err.status === 404) {
          setState("missing");
        } else {
          setState("error");
          setError(err instanceof Error ? err.message : "Product could not load.");
        }
      });
    return () => controller.abort();
  }, [seedProduct.slug, nonce]);

  if (!STORE_API_ENABLED) return <ProductDetailView product={seedProduct} />;
  if (state === "loading") {
    return (
      <main className={`${container} pt-36 pb-24`} role="status" aria-label="Loading product">
        <div className="grid gap-10 lg:grid-cols-2">
          <ProductCardSkeleton />
          <div className="space-y-4">
            <ProductCardSkeleton />
          </div>
        </div>
      </main>
    );
  }
  if (state === "missing") {
    return (
      <main className={`${container} pt-40 pb-24`}>
        <p className="eyebrow text-ink-muted">404 · Lost on the runway</p>
        <h1 className="display-title mt-4 text-[52px]">
          This look <span className="display-italic">does not exist.</span>
        </h1>
        <p className="mt-4 max-w-md text-sm text-ink-soft">
          It may have been archived or the link is incorrect.
        </p>
        <Link href="/collections" className="mt-8 inline-flex h-11 items-center rounded-full bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson">
          Collections
        </Link>
      </main>
    );
  }
  if (state === "error" || !remote) {
    return (
      <main className={`${container} pt-40 pb-24`}>
        <div role="alert" className="glass-panel max-w-xl rounded-[1.5rem] p-8">
          <h1 className="font-display text-[30px]">This piece could not load.</h1>
          <p className="mt-3 text-sm text-ink-soft">{error}</p>
          <button type="button" onClick={() => { setState("loading"); setNonce((n) => n + 1); }}
            className="mt-6 h-11 cursor-pointer rounded-full bg-ink px-7 text-sm font-medium text-ivory transition hover:bg-crimson">
            Retry
          </button>
        </div>
      </main>
    );
  }
  return <ProductDetailView key={remote.id} product={remote} />;
}
