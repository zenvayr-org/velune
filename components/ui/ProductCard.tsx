"use client";

import { Eye, Heart, Plus } from "lucide-react";
import Link from "next/link";
import { RUNWAY_TORSO_DETAIL } from "@/lib/assets";
import { productColors, productStock } from "@/lib/catalog";
import { money } from "@/lib/format";
import type { Product, ProductImage } from "@/lib/types";
import { useVeluneStore } from "@/store/useVeluneStore";

function CardImage({ image, className }: { image: ProductImage; className: string }) {
  return (
    <div
      role="img"
      aria-label={image.alt}
      className={`absolute inset-0 bg-cover bg-center transition duration-700 ${className}`}
      style={{
        backgroundImage: `url("${image.src}")`,
        backgroundSize: image.crop ? "1440% auto" : "cover",
        backgroundPosition: image.crop
          ? `79.2% ${image.crop.position.split(" ")[1] ?? "center"}`
          : (image.position ?? "center"),
        filter: image.filter,
      }}
    />
  );
}

/**
 * Editorial product card (Step 3): alternate image on hover, colour dots,
 * wishlist, quick view and quick add. Photography may be a
 * reference-artwork garment crop until dedicated catalog photos exist.
 * Fixed 3/4 image area so grid rows align; garment crops are scaled up
 * (1440% vs the native 1023.23% window) so the garment fills the height
 * with no pale band and no adjacent garments showing.
 */
export default function ProductCard({ product }: { product: Product }) {
  const wishlist = useVeluneStore((s) => s.wishlist);
  const toggleWishlist = useVeluneStore((s) => s.toggleWishlist);
  const addToBag = useVeluneStore((s) => s.addToBag);
  const notify = useVeluneStore((s) => s.notify);
  const setQuickViewId = useVeluneStore((s) => s.setQuickViewId);
  const wished = wishlist.includes(product.id);
  const image = product.images[0];
  const alternate: ProductImage | undefined = product.images[1] ?? (image ? {
    src: RUNWAY_TORSO_DETAIL,
    alt: `${product.name} alternate view`,
    filter: image.filter,
  } : undefined);
  const colors = productColors(product);
  const soldOut = productStock(product) === 0;
  const firstAvailable =
    product.variants.find((v) => v.stock > 0) ?? product.variants[0];

  return (
    <article className="group">
      <div className="glass-soft relative overflow-hidden rounded-[1.2rem] bg-[#e3cfdd]">
        <Link
          href={`/products/${product.slug}`}
          aria-label={`View ${product.name}`}
          className="relative block aspect-[3/4] w-full cursor-pointer overflow-hidden"
        >
          {image ? (
            <>
              <CardImage image={image} className="group-hover:scale-[1.03] group-hover:opacity-0" />
              {alternate && (
                <CardImage
                  image={alternate}
                  className="scale-[1.08] opacity-0 group-hover:scale-100 group-hover:opacity-100"
                />
              )}
            </>
          ) : (
            <div role="img" aria-label={`${product.name} — photography coming soon`}
              className="absolute inset-0 grid place-items-center bg-gradient-to-br from-blush-100 via-lavender-100 to-blush-200 p-6 text-center">
              <span className="display-italic text-[22px] text-ink-soft">
                Photography coming soon
              </span>
            </div>
          )}
        </Link>
        {product.isNew && !soldOut && (
          <span className="eyebrow absolute top-3 left-3 rounded-full bg-white/80 px-3 py-1 text-[10px] backdrop-blur">
            New
          </span>
        )}
        {soldOut && (
          <span className="eyebrow absolute top-3 left-3 rounded-full bg-ink/85 px-3 py-1 text-[10px] text-ivory backdrop-blur">
            Sold out
          </span>
        )}
        <button
          type="button"
          aria-label={wished ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
          aria-pressed={wished}
          onClick={() => toggleWishlist(product.id)}
          className="absolute top-3 right-3 grid size-9 cursor-pointer place-items-center rounded-full bg-white/80 backdrop-blur transition hover:bg-white"
        >
          <Heart
            className={`size-4 ${wished ? "fill-crimson text-crimson" : "text-ink"}`}
            strokeWidth={1.6}
          />
        </button>
        <div className="absolute right-3 bottom-3 flex gap-2">
          <button
            type="button"
            onClick={() => setQuickViewId(product.id)}
            aria-label={`Quick view ${product.name}`}
            className="grid size-9 cursor-pointer place-items-center rounded-full bg-white/85 backdrop-blur transition duration-300 hover:bg-white lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100"
          >
            <Eye className="size-4" strokeWidth={1.6} />
          </button>
          <button
            type="button"
            disabled={soldOut || !firstAvailable}
            onClick={() => {
              if (!firstAvailable) return;
              addToBag(product.id, firstAvailable.id);
              notify("Added to bag", `${product.name} · ${firstAvailable.color} · ${firstAvailable.size}`);
            }}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-medium text-ivory shadow-lift transition-[opacity,background-color] duration-200 hover:bg-crimson disabled:cursor-not-allowed disabled:opacity-50 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100"
          >
            <Plus className="size-4" strokeWidth={1.8} /> Add
          </button>
        </div>
      </div>
      <div className="flex items-start justify-between gap-3 px-1 pt-3">
        <h3 className="font-display line-clamp-2 min-h-[2.35em] text-[19px] leading-tight">
          <Link
            href={`/products/${product.slug}`}
            className="cursor-pointer text-left transition hover:text-crimson"
          >
            {product.name}
          </Link>
        </h3>
        <p className="text-sm text-ink-soft">{money(product.price)}</p>
      </div>
      <div className="flex items-center justify-between gap-3 px-1 pt-1">
        <p className="min-w-0 truncate text-[13px] tracking-wide text-ink-muted">{product.collection}</p>
        <span className="flex items-center gap-1.5">
          <span className="flex gap-1" aria-label={`Available in ${colors.map((c) => c.color).join(", ")}`}>
            {colors.map((c) => (
              <span
                key={c.color}
                title={c.color}
                role="img"
                aria-label={c.color}
                className="size-3 rounded-full border border-white/90 shadow-sm ring-1 ring-ink/15"
                style={{ background: c.colorHex }}
              />
            ))}
          </span>
          <span className="text-[11px] tracking-wide text-ink-muted">
            {colors[0]?.color}{colors.length > 1 ? ` +${colors.length - 1}` : ""}
          </span>
        </span>
      </div>
    </article>
  );
}
