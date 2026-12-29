"use client";

import { Bookmark, Eye, Plus } from "lucide-react";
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
      className={`absolute inset-0 bg-cover bg-center transition duration-300 ${className}`}
      style={{
        backgroundImage: `url("${image.src}")`,
        backgroundSize: image.crop ? "1620% auto" : "cover",
        backgroundPosition: image.crop
          ? `79.2% ${image.crop.position.split(" ")[1] ?? "center"}`
          : (image.position ?? "center"),
        filter: image.filter,
      }}
    />
  );
}

/**
 * Product card (Prompt 04 / Image 3): 2:3 sharp-corner photography on
 * #F1F0EE, bookmark wishlist top-right, name left / price right.
 * Alternate image on hover, quick view and quick add preserved.
 * Garment crops scaled (1620%) so the garment fills the 2:3 height.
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
      <div className="relative overflow-hidden bg-product">
        <Link
          href={`/products/${product.slug}`}
          aria-label={`View ${product.name}`}
          className="relative block aspect-[2/3] w-full cursor-pointer overflow-hidden"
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
              className="absolute inset-0 grid place-items-center bg-product p-6 text-center">
              <span className="text-[15px] text-ink-soft">
                Photography coming soon
              </span>
            </div>
          )}
        </Link>
        {product.isNew && !soldOut && (
          <span className="absolute top-2.5 left-2.5 bg-white px-2 py-0.5 text-[11px] text-ink">
            New
          </span>
        )}
        {soldOut && (
          <span className="absolute top-2.5 left-2.5 bg-ink px-2 py-0.5 text-[11px] text-white">
            Sold out
          </span>
        )}
        <button
          type="button"
          aria-label={wished ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
          aria-pressed={wished}
          onClick={() => toggleWishlist(product.id)}
          className="absolute top-1.5 right-1.5 grid size-9 cursor-pointer place-items-center transition duration-150 hover:opacity-70"
        >
          <Bookmark
            className={`size-[18px] ${wished ? "fill-burgundy text-burgundy" : "text-ink"}`}
            strokeWidth={1.5}
          />
        </button>
        <div className="absolute right-3 bottom-3 flex gap-2">
          <button
            type="button"
            onClick={() => setQuickViewId(product.id)}
            aria-label={`Quick view ${product.name}`}
            className="grid size-9 cursor-pointer place-items-center bg-white transition duration-150 hover:bg-ivory lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100"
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
            className="inline-flex h-9 cursor-pointer items-center gap-1 bg-ink px-3.5 text-[13px] text-white transition-[opacity,background-color] duration-150 hover:bg-burgundy disabled:cursor-not-allowed disabled:opacity-50 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100"
          >
            <Plus className="size-4" strokeWidth={1.8} /> Add
          </button>
        </div>
      </div>
      <div className="flex items-baseline justify-between gap-3 pt-2.5">
        <h3 className="line-clamp-2 text-[14px] leading-snug sm:text-[16px]">
          <Link
            href={`/products/${product.slug}`}
            className="cursor-pointer text-left transition duration-150 hover:underline hover:underline-offset-4"
          >
            {product.name}
          </Link>
        </h3>
        <p className="shrink-0 text-[14px] sm:text-[16px]">{money(product.price)}</p>
      </div>
      <div className="flex items-center justify-between gap-3 pt-1">
        <p className="min-w-0 truncate text-[12px] text-ink-muted">{product.collection}</p>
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
