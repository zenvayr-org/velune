"use client";

import { ArrowLeft, CheckCircle2, Heart, LoaderCircle, Minus, Plus, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { colourwayFilter } from "@/lib/assets";
import { cartTotals, createDemoOrder, validateCheckout, type CheckoutForm } from "@/lib/cart";
import { couponRate } from "@/lib/admin";
import { useCatalog } from "@/lib/useCatalog";
import { money } from "@/lib/format";
import type { DemoOrder, PaymentMethod } from "@/lib/types";
import {
  STORE_API_ENABLED, StoreApiError, customerApi,
} from "@/lib/api/store-client";
import { syncCartFromServer } from "@/lib/api/server-state";
import { useVeluneStore } from "@/store/useVeluneStore";

export function BagLines({ compact = false }: { compact?: boolean }) {
  const bag = useVeluneStore((s) => s.bag);
  const setQuantity = useVeluneStore((s) => s.setQuantity);
  const removeFromBag = useVeluneStore((s) => s.removeFromBag);
  const wishlist = useVeluneStore((s) => s.wishlist);
  const toggleWishlist = useVeluneStore((s) => s.toggleWishlist);
  const notify = useVeluneStore((s) => s.notify);
  const catalog = useCatalog();
  const productById = (id: string) => catalog.find((p) => p.id === id);
  return (
    <ul className="flex flex-col">
      {bag.map((item) => {
        const product = productById(item.productId);
        if (!product) return null;
        const variant = product.variants.find((v) => v.id === item.variantId);
        const image = product.images[0];
        return (
          <li key={`${item.productId}-${item.variantId}`} className="flex gap-4 border-b hairline py-5">
            <Link href={`/products/${product.slug}`} aria-label={product.name}
              className="glass-soft aspect-[3/4] w-20 shrink-0 overflow-hidden rounded-xl bg-cover bg-center sm:w-24"
              style={image ? { backgroundImage: `url("${image.src}")`, backgroundSize: image.crop?.size ?? "cover",
                backgroundPosition: image.crop?.position ?? image.position ?? "center",
                filter: image.exactColour ? undefined : (colourwayFilter(variant?.color) ?? image.filter) } : undefined} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <Link href={`/products/${product.slug}`} className="font-display text-lg leading-tight transition hover:text-crimson">{product.name}</Link>
                <p className="text-sm font-medium">{money((variant?.price ?? product.price) * item.quantity)}</p>
              </div>
              <p className="mt-0.5 text-[12px] tracking-wide text-ink-muted">
                {variant ? `${variant.color} · Size ${variant.size}` : ""} · {money(variant?.price ?? product.price)} each
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="glass-soft inline-flex items-center rounded-full">
                  <button type="button" aria-label={`Decrease quantity of ${product.name}`}
                    onClick={() => setQuantity(item.productId, item.variantId, item.quantity - 1)}
                    className="grid size-8 cursor-pointer place-items-center rounded-full hover:bg-white/70"><Minus className="size-3.5" /></button>
                  <span className="w-6 text-center text-sm">{item.quantity}</span>
                  <button type="button" aria-label={`Increase quantity of ${product.name}`}
                    onClick={() => setQuantity(item.productId, item.variantId, item.quantity + 1)}
                    className="grid size-8 cursor-pointer place-items-center rounded-full hover:bg-white/70"><Plus className="size-3.5" /></button>
                </span>
                {!compact && (
                  <button type="button"
                    onClick={() => { if (!wishlist.includes(product.id)) toggleWishlist(product.id); removeFromBag(item.productId, item.variantId); notify("Moved to wishlist", product.name); }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] text-ink-soft transition hover:bg-white/60 hover:text-crimson">
                    <Heart className="size-3.5" /> Move to wishlist
                  </button>)}
                <button type="button" onClick={() => removeFromBag(item.productId, item.variantId)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] text-ink-muted transition hover:bg-white/60 hover:text-crimson">
                  <Trash2 className="size-3.5" /> Remove
                </button>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function useTotals() {
  const serverCart = useVeluneStore((s) => s.serverCart);
  const bag = useVeluneStore((s) => s.bag);
  const discountCode = useVeluneStore((s) => s.discountCode);
  const shippingMethod = useVeluneStore((s) => s.shippingMethod);
  const coupons = useVeluneStore((s) => s.coupons);
  const settings = useVeluneStore((s) => s.storeSettings);
  const catalog = useCatalog();
  return useMemo(() => {
    // Phase 7.2 API mode: totals are the server's, never recomputed
    // from possibly stale catalog prices in the browser.
    if (STORE_API_ENABLED && serverCart) {
      const subtotal = serverCart.subtotalMinor / 100;
      const discount = serverCart.discountMinor / 100;
      return {
        subtotal, discount,
        discountRate: subtotal > 0 ? discount / subtotal : 0,
        shipping: serverCart.shippingMinor / 100,
        total: serverCart.totalMinor / 100,
        freeShipping: serverCart.shippingMinor === 0,
      };
    }
    return cartTotals(bag, catalog, discountCode, shippingMethod, {
      discountRate: couponRate(coupons, discountCode),
      freeShippingThreshold: settings.freeShippingThreshold,
      rates: { standard: settings.standardShipping, express: settings.expressShipping },
    });
  }, [serverCart, bag, catalog, coupons, discountCode, settings, shippingMethod]);
}

export function OrderSummary({ showShippingChoice = true }: { showShippingChoice?: boolean }) {
  const totals = useTotals();
  const discountCode = useVeluneStore((s) => s.discountCode);
  const setDiscountCode = useVeluneStore((s) => s.setDiscountCode);
  const shippingMethod = useVeluneStore((s) => s.shippingMethod);
  const setShippingMethod = useVeluneStore((s) => s.setShippingMethod);
  const [codeInput, setCodeInput] = useState(discountCode);
  const coupons = useVeluneStore((s) => s.coupons);
  const settings = useVeluneStore((s) => s.storeSettings);
  const [codeError, setCodeError] = useState<string | null>(null);
  const serverCart = useVeluneStore((s) => s.serverCart);
  const apply = async () => {
    if (STORE_API_ENABLED) {
      if (!serverCart) { setCodeError("Your server bag is still loading."); return; }
      const saved = JSON.parse(
        localStorage.getItem("velune-guest-cart") ?? "null") as
        { id: string; token: string } | null;
      const guestToken = saved?.id === serverCart.id ? saved.token : undefined;
      try {
        const cart = codeInput.trim()
          ? await customerApi.applyCoupon(
              serverCart.id, codeInput.trim().toUpperCase(), guestToken)
          : await customerApi.removeCoupon(serverCart.id, guestToken);
        syncCartFromServer(cart);
        setCodeError(null);
      } catch (err) {
        setCodeError(err instanceof StoreApiError ? err.message
          : "That code could not be applied.");
      }
      return;
    }
    if (!codeInput.trim()) { setDiscountCode(""); setCodeError(null); return; }
    if (couponRate(coupons, codeInput) > 0) { setDiscountCode(codeInput.trim().toUpperCase()); setCodeError(null); }
    else setCodeError("That code is not valid in this demo. Try VELUNE10.");
  };
  return (
    <div className="glass-panel rounded-[1.5rem] p-6 sm:p-7">
      <h2 className="font-display text-[26px]">Order summary</h2>
      <div className="mt-5 flex gap-2">
        <label className="sr-only" htmlFor="discount-code">Discount code</label>
        <input id="discount-code" value={codeInput} onChange={(e) => setCodeInput(e.target.value)}
          placeholder="Discount code (try VELUNE10)"
          className="glass-soft h-11 w-full min-w-0 rounded-full px-4 text-sm outline-none placeholder:text-ink-muted/70" />
        <button type="button" onClick={() => void apply()}
          className="h-11 shrink-0 cursor-pointer rounded-full bg-ink px-5 text-sm font-medium text-ivory transition hover:bg-crimson">Apply</button>
      </div>
      {codeError && <p role="alert" className="mt-2 text-sm text-crimson">{codeError}</p>}
      {totals.discount > 0 && <p className="mt-2 text-sm text-ink-soft">{STORE_API_ENABLED ? "Code" : "Demo code"} {discountCode} applied — {Math.round(totals.discountRate * 100)}% off.</p>}
      {showShippingChoice && (
        <fieldset className="mt-6">
          <legend className="eyebrow text-ink-muted">Delivery (demo rates)</legend>
          <div className="mt-3 grid gap-2">
            {([["standard", "Standard · 3–5 days"], ["express", "Express · 1–2 days"]] as const).map(([value, label]) => (
              <label key={value} className="glass-soft flex cursor-pointer items-center gap-3 rounded-2xl px-4 py-3 text-sm">
                <input type="radio" name="shipping" value={value} checked={shippingMethod === value}
                  onChange={() => setShippingMethod(value)} className="accent-[#8f1024]" />
                {label}
              </label>
            ))}
          </div>
          <p className="mt-2 text-[12px] text-ink-muted">Free shipping on demo orders of {money(settings.freeShippingThreshold)}+ after discount.</p>
        </fieldset>
      )}
      <dl className="mt-6 space-y-2.5 border-t hairline pt-5 text-sm">
        <div className="flex justify-between"><dt className="text-ink-soft">Subtotal</dt><dd>{money(totals.subtotal)}</dd></div>
        {totals.discount > 0 && <div className="flex justify-between text-crimson"><dt>Discount</dt><dd>−{money(totals.discount)}</dd></div>}
        <div className="flex justify-between"><dt className="text-ink-soft">Shipping</dt><dd>{totals.shipping === 0 ? "Free" : money(totals.shipping)}</dd></div>
        <div className="flex items-baseline justify-between border-t hairline pt-3">
          <dt className="font-medium">Total</dt><dd className="font-display text-[28px]">{money(totals.total)}</dd>
        </div>
      </dl>
      <p className="mt-3 text-[12px] text-ink-muted">{STORE_API_ENABLED
        ? "Totals verified by the store API. Payment remains simulated — no real money moves."
        : "Simulated totals. No real payment is taken in this frontend demo."}</p>
    </div>
  );
}

function EmptyBag({ label }: { label: string }) {
  return (
    <div className="glass-panel mt-10 max-w-xl rounded-[1.8rem] p-8 sm:p-10">
      <p className="display-title text-[32px]">Your bag is <span className="display-italic">empty.</span></p>
      <p className="mt-3 text-sm text-ink-soft">{label}</p>
      <Link href="/collections" className="mt-6 inline-flex h-11 items-center rounded-full bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson">Browse collections</Link>
    </div>
  );
}

export function CartContent() {
  const bag = useVeluneStore((s) => s.bag);
  if (bag.length === 0) return <EmptyBag label="Add a piece from the catalog and it will wait for you here." />;
  return (
    <div className="mt-10 grid items-start gap-8 lg:grid-cols-[1.5fr_1fr]">
      <div className="glass-panel rounded-[1.5rem] px-6 py-2 sm:px-7"><BagLines /></div>
      <div>
        <OrderSummary />
        <Link href="/checkout" className="mt-4 flex h-[52px] items-center justify-center rounded-full bg-ink text-[15px] font-medium text-ivory transition hover:bg-crimson">
          Continue to checkout
        </Link>
        <Link href="/collections" className="mt-3 flex h-11 items-center justify-center gap-2 text-sm text-ink-soft transition hover:text-crimson">
          <ArrowLeft className="size-4" /> Continue shopping
        </Link>
      </div>
    </div>
  );
}

const PAYMENTS: { value: PaymentMethod; label: string; note: string }[] = [
  { value: "easypaisa", label: "Easypaisa", note: "Simulated — no wallet prompt or OTP in this demo." },
  { value: "jazzcash", label: "JazzCash", note: "Simulated — no wallet prompt or OTP in this demo." },
  { value: "cod", label: "Cash on delivery", note: "Pay when your demo order arrives." },
  { value: "card-demo", label: "Card (demonstration)", note: "No card fields are collected, stored or transmitted." },
];

export function CheckoutContent() {
  const catalog = useCatalog();
  const productById = (id: string) => catalog.find((p) => p.id === id);
  const bag = useVeluneStore((s) => s.bag);
  const totals = useTotals();
  const shippingMethod = useVeluneStore((s) => s.shippingMethod);
  const addDemoOrder = useVeluneStore((s) => s.addDemoOrder);
  const clearBag = useVeluneStore((s) => s.clearBag);
  const notify = useVeluneStore((s) => s.notify);
  const discountCode = useVeluneStore((s) => s.discountCode);
  const [form, setForm] = useState<CheckoutForm>({
    name: "", email: "", phone: "", address: "", city: "", postalCode: "",
    country: "Pakistan", paymentMethod: "cod", simulateDecline: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [placing, setPlacing] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [order, setOrder] = useState<DemoOrder | null>(null);

  if (order) return (
    <div className="glass-panel mt-10 max-w-2xl rounded-[1.8rem] p-8 sm:p-10" role="status">
      <CheckCircle2 className="size-8 text-crimson" strokeWidth={1.5} />
      <h2 className="display-title mt-4 text-[38px]">Order <span className="display-italic">placed (simulated).</span></h2>
      <p className="mt-3 text-sm leading-relaxed text-ink-soft">
        Demo order <strong className="text-ink">{order.id}</strong> for {order.customerName} in {order.city} —
        total {money(order.total)} via {PAYMENTS.find((p) => p.value === order.paymentMethod)?.label}.
        No real payment was taken and nothing will be shipped. The demo order is saved on this device for your account page.
      </p>
      <ul className="mt-5 space-y-1.5 text-sm text-ink-soft">
        {order.items.map((item) => {
          const p = productById(item.productId);
          return p ? <li key={`${item.productId}-${item.variantId}`} className="flex justify-between gap-4"><span>{p.name} × {item.quantity}</span><span>{money(p.price * item.quantity)}</span></li> : null;
        })}
      </ul>
      <div className="mt-7 flex flex-wrap gap-3">
        <Link href="/account" className="inline-flex h-11 items-center rounded-full bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson">View account</Link>
        <Link href="/collections" className="glass-soft inline-flex h-11 items-center rounded-full px-6 text-sm font-medium transition hover:bg-white/70">Continue shopping</Link>
      </div>
    </div>
  );

  if (bag.length === 0) return <EmptyBag label="Checkout needs at least one piece in your bag." />;

  const field = (key: keyof CheckoutForm, label: string, props: Record<string, string> = {}) => (
    <div>
      <label htmlFor={`co-${key}`} className="eyebrow text-ink-muted">{label}</label>
      <input id={`co-${key}`} value={String(form[key])} aria-invalid={Boolean(errors[key])}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        className="glass-soft mt-2 h-12 w-full rounded-2xl px-4 text-[15px] outline-none placeholder:text-ink-muted/60" {...props} />
      {errors[key] && <p role="alert" className="mt-1.5 text-sm text-crimson">{errors[key]}</p>}
    </div>
  );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = validateCheckout(form);
    setErrors(found);
    if (Object.keys(found).length) { setFailure("Please fix the highlighted fields."); return; }
    setFailure(null); setPlacing(true);
    if (STORE_API_ENABLED) {
      // Phase 4: real server cart/order, simulated payment. Signed-in
      // customers check out on their account cart; guests on the synced
      // guest cart. Totals are recomputed by FastAPI.
      try {
        const user = useVeluneStore.getState().user;
        const signedIn = user && (user.provider === "credentials" || user.provider === "google");
        let cartId: string;
        let guestToken: string | undefined;
        if (signedIn) {
          // The account cart already holds exactly these lines (7.2
          // server mirror) — re-adding would double quantities.
          const cart = await customerApi.createCart();
          cartId = cart.id;
          syncCartFromServer(cart);
        } else {
          const saved = JSON.parse(localStorage.getItem("velune-guest-cart") ?? "null") as
            { id: string; token: string } | null;
          if (!saved) throw new Error("Guest cart is still syncing — try again in a moment.");
          cartId = saved.id;
          guestToken = saved.token;
        }
        if (discountCode) {
          syncCartFromServer(await customerApi.applyCoupon(
            cartId, discountCode, guestToken));
        }
        const placed = await customerApi.checkout({
          cart_id: cartId, email: form.email,
          address: { recipient_name: form.name, line1: form.address,
                     city: form.city, postal_code: form.postalCode,
                     country: form.country, phone: form.phone },
          shipping_method: shippingMethod, payment_method: form.paymentMethod,
          currency: "USD",
        }, crypto.randomUUID(), guestToken);
        const paid = await customerApi.simulatePayment(
          placed.id, form.simulateDecline ? "failure"
            : form.paymentMethod === "cod" ? "cod" : "success", guestToken);
        if (form.simulateDecline) {
          setFailure("Simulated payment declined. Your bag is unchanged — untick the decline switch and try again.");
          return;
        }
        const demoShape: DemoOrder = {
          id: paid.order_number, status: paid.status as DemoOrder["status"],
          items: paid.items.map((i) => ({ productId: i.product_slug,
            variantId: i.sku, quantity: i.quantity })),
          subtotal: paid.subtotal_minor / 100, discount: paid.discount_minor / 100,
          shipping: paid.shipping_minor / 100, total: paid.total_minor / 100,
          paymentMethod: form.paymentMethod, shippingMethod,
          customerName: form.name, email: form.email, city: form.city,
          placedAt: paid.placed_at,
        };
        clearBag();
        localStorage.removeItem("velune-guest-cart");
        setOrder(demoShape);
        notify("Order placed (simulated payment)", paid.order_number);
      } catch (err) {
        setFailure(err instanceof Error ? err.message
          : "Checkout failed. Your bag is unchanged.");
      } finally {
        setPlacing(false);
      }
      return;
    }
    setTimeout(() => {
      setPlacing(false);
      if (form.simulateDecline) {
        setFailure("Simulated payment declined. Your bag is unchanged — untick the demo decline switch and try again.");
        return;
      }
      const placed = createDemoOrder(bag, totals, form, shippingMethod);
      addDemoOrder(placed);
      clearBag();
      setOrder(placed);
      notify("Demo order placed", placed.id);
    }, 1100);
  };

  return (
    <form onSubmit={submit} noValidate className="mt-10 grid items-start gap-8 lg:grid-cols-[1.5fr_1fr]">
      <div className="glass-panel rounded-[1.5rem] p-6 sm:p-8">
        <h2 className="font-display text-[26px]">Customer &amp; shipping</h2>
        <div className="mt-6 grid gap-5 sm:grid-cols-2">
          {field("name", "Full name", { autoComplete: "name", placeholder: "Your name" })}
          {field("email", "Email", { type: "email", autoComplete: "email", placeholder: "you@example.com" })}
          {field("phone", "Phone", { type: "tel", autoComplete: "tel", placeholder: "03xx xxxxxxx" })}
          {field("city", "City", { autoComplete: "address-level2", placeholder: "Lahore" })}
          <div className="sm:col-span-2">{field("address", "Street address", { autoComplete: "street-address", placeholder: "House, street, area" })}</div>
          {field("postalCode", "Postal code", { autoComplete: "postal-code", placeholder: "54000" })}
          {field("country", "Country", { autoComplete: "country-name" })}
        </div>

        <fieldset className="mt-8">
          <legend className="font-display text-[22px]">Payment <span className="display-italic">(simulated)</span></legend>
          <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {PAYMENTS.map((payment) => (
              <label key={payment.value} className="glass-soft flex cursor-pointer items-start gap-3 rounded-2xl px-4 py-3.5">
                <input type="radio" name="payment" value={payment.value}
                  checked={form.paymentMethod === payment.value}
                  onChange={() => setForm((f) => ({ ...f, paymentMethod: payment.value }))}
                  className="mt-1 accent-[#8f1024]" />
                <span><span className="block text-sm font-medium">{payment.label}</span>
                <span className="mt-0.5 block text-[12px] leading-relaxed text-ink-muted">{payment.note}</span></span>
              </label>
            ))}
          </div>
          <label className="mt-4 flex cursor-pointer items-center gap-3 text-sm text-ink-soft">
            <input type="checkbox" checked={form.simulateDecline}
              onChange={(e) => setForm((f) => ({ ...f, simulateDecline: e.target.checked }))}
              className="size-4 accent-[#8f1024]" />
            Simulate a declined payment (demo failure path)
          </label>
        </fieldset>

        {failure && <p role="alert" className="mt-6 rounded-2xl bg-crimson/10 px-5 py-3 text-sm text-crimson">{failure}</p>}
        <button type="submit" disabled={placing}
          className="mt-7 flex h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-ink text-[15px] font-medium text-ivory transition hover:bg-crimson disabled:cursor-wait disabled:opacity-60">
          {placing ? <><LoaderCircle className="size-5 animate-spin" /> Placing demo order…</> : `Place demo order · ${money(totals.total)}`}
        </button>
        <p className="mt-3 flex items-center justify-center gap-2 text-center text-[12px] text-ink-muted">
          <ShieldCheck className="size-4" /> Demonstration only — no real money, card credentials or OTPs are collected.
        </p>
      </div>
      <div>
        <div className="glass-panel mb-4 rounded-[1.5rem] px-6 py-2"><BagLines compact /></div>
        <OrderSummary />
        <Link href="/cart" className="mt-3 flex h-11 items-center justify-center gap-2 text-sm text-ink-soft transition hover:text-crimson">
          <ArrowLeft className="size-4" /> Back to bag
        </Link>
      </div>
    </form>
  );
}
