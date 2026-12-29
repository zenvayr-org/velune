"use client";

import { ArrowRight, Heart, Minus, Plus, Star } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Dialog";
import { colourwayFilter } from "@/lib/assets";
import { colourwayName, colourwayText, productColors, productStock, sortBySize } from "@/lib/catalog";
import { money } from "@/lib/format";
import { STORE_API_ENABLED, storeApi } from "@/lib/api/store-client";
import type { Product } from "@/lib/types";
import { useCatalog } from "@/lib/useCatalog";
import { useVeluneStore } from "@/store/useVeluneStore";

/**
 * Quick view (Step 3): accessible modal with colour/size selection,
 * availability, quantity, add to bag and wishlist, linking to the
 * full product details page (Step 4).
 */
export default function QuickView() {
  const quickViewId = useVeluneStore((s) => s.quickViewId);
  const setQuickViewId = useVeluneStore((s) => s.setQuickViewId);
  const addToBag = useVeluneStore((s) => s.addToBag);
  const setBagOpen = useVeluneStore((s) => s.setBagOpen);
  const wishlist = useVeluneStore((s) => s.wishlist);
  const toggleWishlist = useVeluneStore((s) => s.toggleWishlist);
  const notify = useVeluneStore((s) => s.notify);
  const catalog = useCatalog();
  const product = quickViewId ? catalog.find((p) => p.id === quickViewId) : undefined;
  // Dialog title follows the selected colourway (Step 3 polish); the body
  // reports it up so the Modal stays mounted for focus restore on close.
  const [title, setTitle] = useState("Quick view");

  return (
    <Modal
      open={Boolean(product)}
      title={product ? title : "Quick view"}
      onClose={() => setQuickViewId(null)}
    >
      {product && (
        <QuickViewBody
          key={product.id}
          productId={product.id}
          onTitleChange={setTitle}
          wished={wishlist.includes(product.id)}
          onToggleWishlist={() => toggleWishlist(product.id)}
          onAdd={(variantId, quantity, label) => {
            addToBag(product.id, variantId, quantity);
            notify("Added to bag", label);
            setQuickViewId(null);
            setBagOpen(true);
          }}
        />
      )}
    </Modal>
  );
}

function QuickViewBody({
  productId,
  onTitleChange,
  wished,
  onToggleWishlist,
  onAdd,
}: {
  productId: string;
  onTitleChange: (title: string) => void;
  wished: boolean;
  onToggleWishlist: () => void;
  onAdd: (variantId: string, quantity: number, label: string) => void;
}) {
  const catalog = useCatalog();
  const catalogProduct = catalog.find((p) => p.id === productId)!;
  // API mode: refresh price/stock by slug when quick view opens.
  const [fresh, setFresh] = useState<Product | null>(null);
  useEffect(() => {
    if (!STORE_API_ENABLED) return;
    const controller = new AbortController();
    storeApi.getProduct(productId, controller.signal)
      .then(setFresh)
      .catch(() => undefined);
    return () => controller.abort();
  }, [productId]);
  const product = fresh ?? catalogProduct;
  const colors = productColors(product);
  const [color, setColor] = useState(colors[0]?.color ?? "");
  const displayName = colourwayName(product.name, color, colors.map((c) => c.color));
  useEffect(() => {
    onTitleChange(displayName);
  }, [displayName, onTitleChange]);
  const sizes = sortBySize(product.variants.filter((v) => v.color === color));
  const [size, setSize] = useState(
    () => sizes.find((v) => v.size === "M" && v.stock > 0)?.size ?? sizes.find((v) => v.stock > 0)?.size ?? sizes[0]?.size ?? "",
  );
  const [quantity, setQuantity] = useState(1);
  const variant = sizes.find((v) => v.size === size) ?? sizes[0];
  const image = product.images[0];
  const totalStock = productStock(product);

  return (
    <div className="grid gap-6 sm:grid-cols-[1fr_1.1fr]">
      <div
        role="img"
        aria-label={`${displayName} in ${color}`}
        className="relative aspect-[3/4] overflow-hidden rounded-[4px] bg-cover bg-center"
        style={image ? {
          backgroundImage: `url("${image.src}")`,
          backgroundSize: image.crop ? "1440% auto" : "cover",
          backgroundPosition: image.crop
            ? `79.2% ${image.crop.position.split(" ")[1] ?? "center"}`
            : "center",
          filter: image.exactColour
            ? undefined
            : (colourwayFilter(color) ?? image.filter),
        } : undefined}
      />
      <div>
        <p className="eyebrow text-ink-muted">
          {product.collection} · {product.category}
        </p>
        <p className="mt-2 flex items-center gap-2 text-sm text-ink-soft">
          <Star className="size-4 fill-gold text-gold" strokeWidth={1.5} />
          {product.rating.toFixed(1)} · {product.reviewCount} reviews
        </p>
        <p className="font-display mt-3 text-[30px] leading-none">{money(variant?.price ?? product.price)}</p>
        <p className="mt-3 text-sm leading-relaxed text-ink-soft">{colourwayText(product.description, color, colors.map((c) => c.color))}</p>
        <p className="mt-2 text-[13px] text-ink-muted">
          {product.fabric} · {product.occasion.join(" · ")}
        </p>

        <p className="mt-5 text-[13px] font-medium tracking-wide">
          Colour — <span className="text-ink-soft">{color}</span>
        </p>
        <div className="mt-2 flex gap-2">
          {colors.map((c) => (
            <button
              key={c.color}
              type="button"
              aria-label={`Colour ${c.color}`}
              title={c.color}
              aria-pressed={color === c.color}
              onClick={() => {
                setColor(c.color);
                const next = sortBySize(product.variants.filter((v) => v.color === c.color));
                setSize(next.find((v) => v.stock > 0)?.size ?? next[0]?.size ?? "");
              }}
              className={`size-9 cursor-pointer rounded-[3px] border-2 transition ${
                color === c.color ? "border-ink scale-110" : "border-white/90"
              }`}
              style={{ background: c.colorHex }}
            />
          ))}
        </div>

        <p className="mt-5 text-[13px] font-medium tracking-wide">Size</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {sizes.map((v) => (
            <button
              key={v.id}
              type="button"
              disabled={v.stock === 0}
              aria-pressed={size === v.size}
              onClick={() => setSize(v.size)}
              className={`h-10 min-w-11 cursor-pointer rounded-[3px] px-3 text-sm transition disabled:cursor-not-allowed disabled:line-through disabled:opacity-40 ${
                size === v.size
                  ? "bg-ink text-ivory"
                  : "bg-[#fffdfa] text-ink hover:bg-white"
              }`}
            >
              {v.size}
            </button>
          ))}
        </div>

        <p className="mt-4 text-[13px] text-ink-muted" role="status">
          {totalStock === 0
            ? "Sold out — join the waitlist in a later step."
            : variant && variant.stock > 0
              ? variant.stock <= 5
                ? `Only ${variant.stock} left in ${color} · ${size}.`
                : `In stock — ${color} · ${size} ready to ship.`
              : "This size is sold out in the selected colour."}
        </p>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-[3px] bg-[#fffdfa] p-1">
            <button
              type="button"
              aria-label="Decrease quantity"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="grid size-9 cursor-pointer place-items-center rounded-[3px] transition hover:bg-white"
            >
              <Minus className="size-4" strokeWidth={1.6} />
            </button>
            <span className="min-w-6 text-center text-sm font-medium" aria-label={`Quantity ${quantity}`}>
              {quantity}
            </span>
            <button
              type="button"
              aria-label="Increase quantity"
              onClick={() => setQuantity((q) => Math.min(variant?.stock ?? 9, q + 1))}
              className="grid size-9 cursor-pointer place-items-center rounded-[3px] transition hover:bg-white"
            >
              <Plus className="size-4" strokeWidth={1.6} />
            </button>
          </div>
          <button
            type="button"
            disabled={!variant || variant.stock === 0}
            onClick={() =>
              variant &&
              onAdd(variant.id, quantity, `${displayName} · ${color} · ${size} × ${quantity}`)
            }
            className="h-11 flex-1 cursor-pointer rounded-[3px] bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson disabled:cursor-not-allowed disabled:opacity-50"
          >
            Add to bag · {money((variant?.price ?? product.price) * quantity)}
          </button>
          <button
            type="button"
            aria-label={wished ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
            aria-pressed={wished}
            onClick={onToggleWishlist}
            className="grid size-11 cursor-pointer place-items-center rounded-[3px] bg-[#fffdfa] transition hover:bg-white"
          >
            <Heart
              className={`size-5 ${wished ? "fill-crimson text-crimson" : "text-ink"}`}
              strokeWidth={1.6}
            />
          </button>
        </div>
        <Link
          href={`/products/${product.slug}`}
          onClick={() => useVeluneStore.getState().setQuickViewId(null)}
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium underline-offset-4 transition hover:text-crimson hover:underline"
        >
          View full details
          <ArrowRight className="size-4" strokeWidth={1.8} />
        </Link>
      </div>
    </div>
  );
}
