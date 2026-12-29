"use client";

import { Heart, Menu, Minus, Plus, Search, ShoppingBag, User, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Drawer, Modal } from "@/components/ui/Dialog";
import { colourwayFilter } from "@/lib/assets";
import { money } from "@/lib/format";
import { parseSearchQuery, searchProducts, SUGGESTED_SEARCHES } from "@/lib/ai/search-service";
import { useCatalog } from "@/lib/useCatalog";
import { bagCount, useVeluneStore } from "@/store/useVeluneStore";

const NAV = [
  { href: "/women", label: "Women" },
  { href: "/men", label: "Men" },
  { href: "/collections", label: "Collections" },
  { href: "/atelier", label: "AI Atelier" },
  { href: "/stylist", label: "Stylist" },
  { href: "/saved-looks", label: "Saved Looks" },
];
const NAV_LEFT = NAV.slice(0, 3);
const NAV_RIGHT = [
  { href: "/stylist", label: "Stylist" },
  { href: "/saved-looks", label: "Saved" },
];

export default function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const bag = useVeluneStore((s) => s.bag);
  const bagOpen = useVeluneStore((s) => s.bagOpen);
  const setBagOpen = useVeluneStore((s) => s.setBagOpen);
  const setQuantity = useVeluneStore((s) => s.setQuantity);
  const removeFromBag = useVeluneStore((s) => s.removeFromBag);
  const notify = useVeluneStore((s) => s.notify);
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const count = bagCount(bag);
  const serverCart = useVeluneStore((s) => s.serverCart);

  useEffect(() => {
    const onScroll = () =>
      setScrolled(
        pathname === "/"
          ? window.scrollY > window.innerHeight * 0.82
          : window.scrollY > 8,
      );
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [pathname]);
  const overHero = pathname === "/" && !scrolled;
  const isCollections = pathname === "/collections";
  const isHome = pathname === "/";
  const isWorkspace = pathname === "/stylist" || pathname === "/atelier";

  // Lookbook left navigation opens the same search overlay.
  useEffect(() => {
    const open = () => setSearchOpen(true);
    window.addEventListener("velune:open-search", open);
    return () => window.removeEventListener("velune:open-search", open);
  }, []);

  const wishlist = useVeluneStore((s) => s.wishlist);
  const catalog = useCatalog();
  // Single source of truth: count only wishlist ids that resolve in the
  // merged catalog — same derivation as account overview + wishlist page.
  const wishlistCount = wishlist.filter((id) => catalog.some((p) => p.id === id)).length;
  const user = useVeluneStore((s) => s.user);
  const searchHistory = useVeluneStore((s) => s.searchHistory);
  const subtotal = serverCart
    ? serverCart.subtotalMinor / 100
    : bag.reduce((sum, item) => {
        const product = catalog.find((p) => p.id === item.productId);
        const variant = product?.variants.find((v) => v.id === item.variantId);
        return sum + (variant?.price ?? product?.price ?? 0) * item.quantity;
      }, 0);
  const results = useMemo(() => {
    const q = query.trim();
    if (!q) return catalog.slice(0, 4).map((product) => ({ product, reasons: [] as string[] }));
    return searchProducts(catalog, parseSearchQuery(q)).slice(0, 6);
  }, [query, catalog]);

  const iconButton = `relative grid size-10 cursor-pointer place-items-center rounded-[2px] transition duration-150 ${
    overHero || isWorkspace ? "text-white hover:bg-white/10" : "text-ink hover:bg-blush-100"
  }`;
  const navLink = (href: string) =>
    `relative py-2 text-[15px] transition duration-150 ${
      overHero || isWorkspace
        ? `text-white hover:text-white/70 ${pathname === href ? "underline underline-offset-4" : ""}`
        : pathname === href
          ? "text-ink underline underline-offset-4"
          : "text-ink hover:text-ink-muted"
    }`;

  return (
    <>
      <header
        className={`fixed inset-x-0 top-0 z-40 transition-colors duration-200 ${
          isCollections ? "lg:hidden" : ""
        } ${
          overHero
            ? "bg-transparent text-white"
            : isWorkspace
              ? "bg-espresso text-white"
              : "border-b border-line bg-white text-ink"
        }`}
      >
        <div className={`grid h-[68px] w-full items-center px-4 sm:px-8 lg:px-10 ${isHome ? "grid-cols-[1fr_auto_1fr]" : "grid-cols-[auto_1fr_auto] gap-6 lg:gap-10"}`}>
          {isHome ? (
            <>
              <div className="flex items-center gap-5 justify-self-start lg:gap-8">
                <button
                  type="button"
                  aria-label="Open menu"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen(true)}
                  className={`${iconButton} lg:hidden`}
                >
                  <Menu className="size-5" strokeWidth={1.5} />
                </button>
                <nav aria-label="Primary" className="hidden items-center gap-8 lg:flex">
                  {NAV_LEFT.map((item) => (
                    <Link key={item.href} href={item.href}
                      aria-current={pathname === item.href ? "page" : undefined}
                      className={navLink(item.href)}>
                      {item.label}
                    </Link>
                  ))}
                </nav>
              </div>
              <Link href="/" aria-label="VÉLUNE home"
                className={`justify-self-center font-display text-[26px] tracking-[0.14em] sm:text-[32px] ${overHero ? "text-white" : "text-ink"}`}>
                VÉLUNE
              </Link>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3 justify-self-start">
                <button
                  type="button"
                  aria-label="Open menu"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen(true)}
                  className={`${iconButton} lg:hidden`}
                >
                  <Menu className="size-5" strokeWidth={1.5} />
                </button>
                <Link href="/" aria-label="VÉLUNE home"
                  className={`font-display text-[24px] tracking-[0.1em] sm:text-[28px] ${isWorkspace ? "text-white" : "text-ink"}`}>
                  VÉLUNE
                </Link>
              </div>
              <nav aria-label="Primary" className="hidden items-center gap-7 justify-self-start lg:flex xl:gap-9">
                {[
                  { href: "/women", label: "Women" },
                  { href: "/men", label: "Men" },
                  { href: "/collections", label: "Collections" },
                  { href: "/atelier", label: "Atelier" },
                  { href: "/stylist", label: "Stylist" },
                ].map((item) => (
                  <Link key={item.href} href={item.href}
                    aria-current={pathname === item.href ? "page" : undefined}
                    className={navLink(item.href)}>
                    {item.label}
                  </Link>
                ))}
              </nav>
            </>
          )}

          <div className="flex items-center gap-1 justify-self-end sm:gap-2">
            {isHome && (<nav aria-label="Services" className="mr-3 hidden items-center gap-8 lg:flex">
              {NAV_RIGHT.map((item) => (
                <Link key={item.href} href={item.href}
                  aria-current={pathname === item.href ? "page" : undefined}
                  className={navLink(item.href)}>
                  {item.label}
                </Link>
              ))}
            </nav>)}
            {!isHome && (
              <Link href="/saved-looks" className={`${navLink("/saved-looks")} mr-2 hidden lg:block`}>
                Saved
              </Link>
            )}
            <button type="button" aria-label="Open menu" aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)} className={`${iconButton} hidden lg:grid`}>
              <Menu className="size-5" strokeWidth={1.5} />
            </button>
            <Link href="/wishlist" aria-label={`Wishlist, ${wishlistCount} saved`} className={`${iconButton} hidden sm:grid`}>
              <Heart className={`size-5 ${wishlistCount ? "fill-crimson text-crimson" : ""}`} strokeWidth={1.5} />
              {wishlistCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 grid size-4.5 place-items-center rounded-full bg-crimson text-[10px] font-medium text-white">{wishlistCount}</span>
              )}
            </Link>
            <Link href="/account" aria-label={user ? `Account, signed in as ${user.name}` : "Account"} className={`${iconButton} hidden sm:grid`}>
              {user ? <span aria-hidden className="grid size-7 place-items-center rounded-full bg-crimson text-[12px] font-semibold text-white">{user.name.charAt(0).toUpperCase()}</span>
                : <User className="size-5" strokeWidth={1.5} />}
            </Link>
            <button type="button" aria-label={`Shopping bag, ${count} items`}
              onClick={() => setBagOpen(true)}
              className={`flex cursor-pointer items-center gap-1.5 rounded-[2px] px-2 py-2 text-[15px] transition duration-150 ${overHero || isWorkspace ? "text-white hover:bg-white/10" : "text-ink hover:bg-blush-100"}`}>
              <span className="hidden whitespace-nowrap min-[430px]:inline">Bag ({count})</span>
              <ShoppingBag className="size-5 min-[430px]:hidden" strokeWidth={1.5} />
            </button>
            <button type="button" aria-label="Search" onClick={() => setSearchOpen(true)} className={iconButton}>
              <Search className="size-5" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile navigation */}
      <Drawer open={menuOpen} title="VÉLUNE" onClose={() => setMenuOpen(false)}>
        <nav aria-label="Mobile" className="flex flex-col">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMenuOpen(false)}
              aria-current={pathname === item.href ? "page" : undefined}
              className="border-b hairline py-3.5 text-[17px] transition hover:text-crimson"
            >
              {item.label}
            </Link>
          ))}
          {[{ href: "/wishlist", label: "Wishlist" }, { href: "/for-you", label: "For You" }, { href: "/cart", label: "Your Bag" }].map((item) => (
            <Link key={item.href} href={item.href} onClick={() => setMenuOpen(false)}
              className="border-b hairline py-3.5 text-[17px] transition hover:text-crimson">
              {item.label}
            </Link>
          ))}
          <Link
            href="/account"
            onClick={() => setMenuOpen(false)}
            className="border-b hairline py-3.5 text-[17px] transition hover:text-crimson"
          >
            {user ? `Account · ${user.name}` : "Account"}
          </Link>
          <p className="mt-6 text-[13px] text-ink-muted">AI styling studio</p>
        </nav>
      </Drawer>

      {/* Search overlay — full visual/semantic search lives at /search */}
      <Modal open={searchOpen} title="Search" onClose={() => setSearchOpen(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setSearchOpen(false);
            router.push(query.trim() ? `/search?q=${encodeURIComponent(query.trim())}` : "/search");
          }}
        >
          <label className="sr-only" htmlFor="velune-search">
            Search products
          </label>
          <div className="flex items-center gap-3 border border-line px-5 focus-within:border-ink">
            <Search className="size-5 shrink-0 text-ink-muted" strokeWidth={1.5} />
            <input
              id="velune-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Burgundy evening look under $600…"
              className="h-12 w-full bg-transparent text-[15px] outline-none placeholder:text-ink-muted/70"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery("")}
                className="cursor-pointer rounded-[3px] p-1 hover:bg-blush-100"
              >
                <X className="size-4" strokeWidth={1.6} />
              </button>
            )}
          </div>
        </form>
        {!query && (
          <div className="mt-5">
            <p className="eyebrow text-ink-muted">{searchHistory.length ? "Recent & suggested" : "Suggested searches"}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {[...searchHistory.slice(0, 3), ...SUGGESTED_SEARCHES.slice(0, 3)].map((s) => (
                <button key={s} type="button" onClick={() => setQuery(s)}
                  className="surface-soft cursor-pointer rounded-[3px] px-3.5 py-1.5 text-[13px] transition hover:bg-blush-100">{s}</button>
              ))}
            </div>
          </div>
        )}
        <div className="mt-5 flex flex-col">
          {results.length === 0 && (
            <p className="py-3 text-sm text-ink-muted">
              No matches yet. Try “blazer” or “tote”.
            </p>
          )}
          {results.map(({ product, reasons }) => (
            <Link
              key={product.id}
              href={`/products/${product.slug}`}
              onClick={() => setSearchOpen(false)}
              className="flex items-baseline justify-between gap-4 border-b hairline py-3 transition hover:text-crimson"
            >
              <span>
                <span className="text-[15px]">{product.name}</span>
                <span className="block text-[12px] tracking-wide text-ink-muted">
                  {reasons.length ? reasons.join(" · ") : product.collection}
                </span>
              </span>
              <span className="text-sm">{money(product.price)}</span>
            </Link>
          ))}
        </div>
        <Link href={query.trim() ? `/search?q=${encodeURIComponent(query.trim())}` : "/search"}
          onClick={() => setSearchOpen(false)}
          className="mt-4 inline-block text-sm font-medium underline-offset-4 transition hover:text-crimson hover:underline">
          Open full AI search — describe it or search by image →
        </Link>
        <p className="mt-2 text-[12px] text-ink-muted">Search over the VÉLUNE catalog.</p>
      </Modal>

      {/* Shopping bag drawer */}
      <Drawer open={bagOpen} title="Your bag" onClose={() => setBagOpen(false)}>
        {bag.length === 0 ? (
          <div className="py-6">
            <p className="text-[22px]">Your bag is empty.</p>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">
              Start with the runway look — sculpted blazer, wide-leg trousers
              and the mini tote.
            </p>
            <Link
              href="/#shop-look"
              onClick={() => setBagOpen(false)}
              className="mt-5 inline-flex h-11 items-center rounded-[3px] bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-ink-soft"
            >
              Shop the look
            </Link>
          </div>
        ) : (
          <>
            <ul className="flex flex-col">
              {bag.map((item) => {
                const product = catalog.find((p) => p.id === item.productId);
                if (!product) return null;
                const variant = product.variants.find(
                  (v) => v.id === item.variantId,
                );
                const image = product.images[0];
                return (
                  <li
                    key={`${item.productId}-${item.variantId}`}
                    className="flex gap-4 border-b hairline py-4"
                  >
                    <div
                      role="img"
                      aria-label={`${variant?.color ?? ""} ${product.name}`.trim()}
                      className="aspect-[3/4] w-20 shrink-0 bg-product bg-cover bg-center"
                      style={image ? {
                        backgroundImage: `url("${image.src}")`,
                        backgroundSize: image.crop?.size ?? "cover",
                        backgroundPosition: image.crop?.position ?? "center",
                        filter:
                          image.exactColour ? undefined : (colourwayFilter(variant?.color) ?? image.filter),
                      } : undefined}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="text-[15px] leading-tight">
                          {product.name}
                        </p>
                        <p className="text-sm">
                          {money((variant?.price ?? product.price) * item.quantity)}
                        </p>
                      </div>
                      <p className="mt-0.5 text-[12px] tracking-wide text-ink-muted">
                        {variant ? `${variant.color} · ${variant.size}` : ""}
                      </p>
                      <div className="mt-2.5 flex items-center justify-between">
                        <span className="surface-soft inline-flex items-center rounded-[3px]">
                          <button
                            type="button"
                            aria-label={`Decrease quantity of ${product.name}`}
                            onClick={() =>
                              setQuantity(
                                item.productId,
                                item.variantId,
                                item.quantity - 1,
                              )
                            }
                            className="grid size-8 cursor-pointer place-items-center hover:bg-blush-100"
                          >
                            <Minus className="size-3.5" strokeWidth={1.8} />
                          </button>
                          <span className="w-6 text-center text-sm">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase quantity of ${product.name}`}
                            onClick={() =>
                              setQuantity(
                                item.productId,
                                item.variantId,
                                item.quantity + 1,
                              )
                            }
                            className="grid size-8 cursor-pointer place-items-center hover:bg-blush-100"
                          >
                            <Plus className="size-3.5" strokeWidth={1.8} />
                          </button>
                        </span>
                        <span className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            const store = useVeluneStore.getState();
                            if (!store.wishlist.includes(item.productId)) store.toggleWishlist(item.productId);
                            removeFromBag(item.productId, item.variantId);
                            notify("Moved to wishlist", product.name);
                          }}
                          className="cursor-pointer text-[13px] text-ink-muted underline-offset-4 transition hover:text-crimson hover:underline"
                        >
                          Wishlist
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            removeFromBag(item.productId, item.variantId)
                          }
                          className="cursor-pointer text-[13px] text-ink-muted underline-offset-4 transition hover:text-crimson hover:underline"
                        >
                          Remove
                        </button>
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="mt-5 flex items-baseline justify-between">
              <span className="text-[13px] text-ink-muted">Subtotal</span>
              <span className="text-[22px]">{money(subtotal)}</span>
            </div>
            <Link href="/checkout" onClick={() => setBagOpen(false)}
              className="sticky bottom-4 mt-4 flex h-[52px] w-full items-center justify-center rounded-[2px] bg-ink shadow-lift text-[15px] font-medium text-ivory transition hover:bg-crimson">
              Checkout · {money(subtotal)}
            </Link>
            <Link href="/cart" onClick={() => setBagOpen(false)}
              className="surface-soft mt-2.5 flex h-11 w-full items-center justify-center rounded-[3px] text-sm font-medium transition hover:bg-blush-100">
              View bag &amp; discount codes
            </Link>
            <p className="mt-3 text-center text-[12px] text-ink-muted">
              {serverCart
                ? "Server bag — prices and stock verified by the store API. Payment is simulated."
                : "Demo bag — no real order or payment in the frontend phase."}
            </p>
          </>
        )}
      </Drawer>
    </>
  );
}
