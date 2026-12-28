"use client";
import { useCallback, useEffect, useState } from "react";
import { money } from "@/lib/format";
import {
  StoreApiError, adminApi, type ApiOrder, type ApiProduct,
} from "@/lib/api/store-client";
import { refreshCatalog } from "@/lib/useCatalog";
import { useVeluneStore } from "@/store/useVeluneStore";
import AssistantPanel from "@/components/admin/AssistantPanel";
import MediaUploader from "@/components/admin/MediaUploader";

/**
 * Phase 4 real admin (API mode only): analytics, catalog price/stock,
 * orders, customers and coupons from FastAPI. The server enforces the
 * admin role from the database on every request; this UI gate is only a
 * convenience. Payments remain simulated.
 */
const btn = "inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full bg-ink px-5 text-sm font-medium text-ivory transition hover:bg-crimson disabled:opacity-50";
const ghost = "glass-soft inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full px-4 text-sm transition hover:bg-white/70";
const input = "glass-soft h-10 rounded-full px-4 text-sm outline-none";
type Tab = "overview" | "products" | "media" | "assistant" | "orders" | "customers" | "coupons";

export default function RealAdmin() {
  const notify = useVeluneStore((s) => s.notify);
  const [tab, setTab] = useState<Tab>("overview");
  const [analytics, setAnalytics] = useState<Record<string, unknown> | null>(null);
  const [products, setProducts] = useState<ApiProduct[]>([]);
  const [orders, setOrders] = useState<ApiOrder[]>([]);
  const [customers, setCustomers] = useState<Record<string, unknown>[]>([]);
  const [coupons, setCoupons] = useState<Record<string, unknown>[]>([]);
  const [error, setError] = useState("");
  const [coupon, setCoupon] = useState({ code: "", percent: "10" });
  const [edits, setEdits] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const [a, p, o, c, cp] = await Promise.all([
        adminApi.analytics(), adminApi.products(), adminApi.orders(),
        adminApi.customers(), adminApi.coupons(),
      ]);
      setAnalytics(a);
      setProducts(p.items);
      setOrders(o.items);
      setCustomers(c.items);
      setCoupons(cp);
      setError("");
    } catch (err) {
      setError(err instanceof StoreApiError ? err.message
        : "Could not load admin data.");
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      notify(done, "Saved through the store API.");
      await load();
      // Phase 7.1: public catalog refreshes after admin edits.
      await refreshCatalog(true);
    } catch (err) {
      notify("Not saved", err instanceof StoreApiError ? err.message : "Please try again.");
    }
  };

  return (
    <div className="mt-12">
      {error && <p role="alert" className="mb-6 rounded-2xl bg-crimson/10 px-5 py-3 text-sm text-crimson">{error}</p>}
      <div className="flex gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Admin">
        {(["overview", "products", "media", "assistant", "orders", "customers", "coupons"] as Tab[]).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`h-11 shrink-0 cursor-pointer rounded-full px-5 text-sm capitalize transition ${tab === t ? "bg-ink text-ivory" : "glass-soft hover:bg-white/70"}`}>{t}</button>
        ))}
      </div>

      {tab === "overview" && analytics && (
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[["Revenue (simulated payments)", money(Number(analytics.revenue_minor ?? 0) / 100)],
            ["Orders", String(analytics.order_count ?? 0)],
            ["Customers", String(analytics.customer_count ?? 0)],
            ["Average order", money(Number(analytics.average_order_minor ?? 0) / 100)]].map(([label, value]) => (
            <div key={label} className="glass-panel rounded-[1.5rem] p-6">
              <p className="eyebrow text-ink-muted">{label}</p>
              <p className="display-title mt-3 text-[36px]">{value}</p>
            </div>))}
          <div className="glass-panel rounded-[1.5rem] p-6 sm:col-span-2 lg:col-span-4">
            <h3 className="font-display text-[24px]">Orders by status</h3>
            <p className="mt-2 text-sm text-ink-soft">
              {Object.entries((analytics.orders_by_status as Record<string, number>) ?? {})
                .map(([k, v]) => `${k}: ${v}`).join(" · ") || "No orders yet."}
            </p>
            <h3 className="mt-6 font-display text-[24px]">Low stock</h3>
            <p className="mt-2 text-sm text-ink-soft">
              {((analytics.low_stock as { sku: string; stock_available: number }[]) ?? [])
                .map((x) => `${x.sku} (${x.stock_available})`).join(" · ") || "Nothing low."}
            </p>
          </div>
        </div>
      )}

      {tab === "products" && (
        <div className="mt-8 grid gap-4">
          {products.map((p) => (
            <article key={p.slug} className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-[1.5rem] p-5">
              <div>
                <h3 className="font-display text-[22px]">{p.name}</h3>
                <p className="text-sm text-ink-muted">{p.slug} · {p.category.name} · stock {p.variants.reduce((s, v) => s + v.stock_available, 0)}</p>
              </div>
              <div className="flex items-center gap-2">
                <label className="sr-only" htmlFor={`price-${p.slug}`}>Price in dollars for {p.name}</label>
                <input id={`price-${p.slug}`} inputMode="decimal" className={`${input} w-28`}
                  value={edits[p.slug] ?? String(p.price_minor / 100)}
                  onChange={(e) => setEdits({ ...edits, [p.slug]: e.target.value })} />
                <button type="button" className={btn} onClick={() => {
                  const dollars = Number(edits[p.slug] ?? p.price_minor / 100);
                  if (!Number.isFinite(dollars) || dollars < 0) return;
                  void act(() => adminApi.patchProduct(p.slug,
                    { price_minor: Math.round(dollars * 100) }), "Price updated");
                }}>Save price</button>
              </div>
            </article>
          ))}
        </div>
      )}

      {tab === "media" && <MediaUploader products={products} />}

      {tab === "assistant" && <AssistantPanel products={products} />}

      {tab === "orders" && (
        <div className="mt-8 grid gap-4">
          {orders.length === 0 && <p className="glass-panel rounded-[1.5rem] p-7 text-sm text-ink-soft">No orders yet.</p>}
          {orders.map((o) => (
            <article key={o.id} className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-[1.5rem] p-5">
              <div>
                <h3 className="font-display text-[22px]">{o.order_number}</h3>
                <p className="text-sm text-ink-muted">{o.email} · {o.status} · {money(o.total_minor / 100)} · simulated payment</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {["confirmed", "processing", "shipped", "delivered", "cancelled"].map((status) => (
                  <button key={status} type="button" className={ghost}
                    disabled={o.status === status}
                    onClick={() => void act(
                      () => adminApi.transitionOrder(o.id, status),
                      `Order ${status}`)}>
                    {status}
                  </button>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}

      {tab === "customers" && (
        <div className="mt-8 grid gap-4">
          {customers.map((c) => (
            <article key={String(c.id)} className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-[1.5rem] p-5">
              <div>
                <h3 className="font-display text-[22px]">{String(c.display_name)}</h3>
                <p className="text-sm text-ink-muted">
                  {String(c.email)} · {String(c.status)} · roles {(c.roles as string[]).join(", ")}
                  {" "}· {String(c.order_count)} orders
                </p>
              </div>
              <button type="button" className={ghost} onClick={() => void act(
                () => adminApi.setCustomerStatus(String(c.id),
                  c.status === "disabled" ? "active" : "disabled"),
                c.status === "disabled" ? "Customer reactivated" : "Customer disabled")}>
                {c.status === "disabled" ? "Reactivate" : "Disable"}
              </button>
            </article>
          ))}
        </div>
      )}

      {tab === "coupons" && (
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <div className="grid content-start gap-4">
            {coupons.map((c) => (
              <article key={String(c.code)} className="glass-panel rounded-[1.5rem] p-5">
                <h3 className="font-display text-[22px]">{String(c.code)}</h3>
                <p className="text-sm text-ink-muted">{String(c.percent_off)}% off · {c.is_active ? "active" : "inactive"}</p>
              </article>
            ))}
          </div>
          <form className="glass-panel h-fit rounded-[1.5rem] p-6" onSubmit={(e) => {
            e.preventDefault();
            void act(() => adminApi.createCoupon(
              coupon.code.trim().toUpperCase(), Number(coupon.percent)),
              "Coupon created");
          }}>
            <h3 className="font-display text-[24px]">New coupon</h3>
            <div className="mt-5 grid gap-4">
              <div><label htmlFor="coupon-code" className="eyebrow text-ink-muted">Code</label>
                <input id="coupon-code" className={`${input} mt-2 w-full`} value={coupon.code}
                  onChange={(e) => setCoupon({ ...coupon, code: e.target.value })} /></div>
              <div><label htmlFor="coupon-percent" className="eyebrow text-ink-muted">Percent off</label>
                <input id="coupon-percent" inputMode="numeric" className={`${input} mt-2 w-full`} value={coupon.percent}
                  onChange={(e) => setCoupon({ ...coupon, percent: e.target.value })} /></div>
            </div>
            <button type="submit" className={`${btn} mt-6`}>Create coupon</button>
          </form>
        </div>
      )}
    </div>
  );
}
