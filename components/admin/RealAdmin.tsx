"use client";
import { useCallback, useEffect, useState } from "react";
import { money } from "@/lib/format";
import {
  StoreApiError, adminApi, type AdminCategory, type AdminCollection,
  type AdminCoupon, type AdminCustomer, type AdminReview,
  type ApiOrder, type ApiProduct, type EmbeddingStatus,
} from "@/lib/api/store-client";
import { refreshCatalog } from "@/lib/useCatalog";
import { useVeluneStore } from "@/store/useVeluneStore";
import AssistantPanel from "@/components/admin/AssistantPanel";
import MediaUploader from "@/components/admin/MediaUploader";

/**
 * Phase 7.5 real admin (API mode only): every tab reads/writes FastAPI
 * development records; the server enforces the admin role from the
 * database on every request. Stale edits send expected_updated_at and
 * surface the server's 409. Destructive actions confirm first; products
 * archive (never hard-delete) so order history survives. Customer
 * emails arrive masked. Payments remain simulated; simulated and real
 * revenue are shown separately (real is always zero in demo mode).
 */
const btn = "inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full bg-ink px-5 text-sm font-medium text-ivory transition hover:bg-crimson disabled:opacity-50";
const ghost = "glass-soft inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full px-4 text-sm transition hover:bg-white/70 disabled:opacity-50";
const input = "glass-soft h-10 rounded-full px-4 text-sm outline-none";
const panel = "glass-panel rounded-[1.5rem] p-5";
type Tab = "overview" | "products" | "catalog" | "media" | "assistant"
  | "orders" | "customers" | "coupons" | "reviews";
const TABS: Tab[] = ["overview", "products", "catalog", "media",
  "assistant", "orders", "customers", "coupons", "reviews"];

function Pager({ page, total, pageSize, onPage }: {
  page: number; total: number; pageSize: number;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pagination" className="mt-5 flex items-center gap-3 text-sm">
      <button type="button" className={ghost} disabled={page <= 1}
        onClick={() => onPage(page - 1)}>Previous</button>
      <span>Page {page} of {pages} · {total} records</span>
      <button type="button" className={ghost} disabled={page >= pages}
        onClick={() => onPage(page + 1)}>Next</button>
    </nav>
  );
}
const Empty = ({ text }: { text: string }) => (
  <p className={`${panel} text-sm text-ink-soft`}>{text}</p>);

export default function RealAdmin() {
  const notify = useVeluneStore((s) => s.notify);
  const [tab, setTab] = useState<Tab>("overview");
  const [error, setError] = useState("");
  const [analytics, setAnalytics] = useState<Record<string, unknown> | null>(null);
  const [range, setRange] = useState({ from: "", to: "" });
  const [products, setProducts] = useState<ApiProduct[]>([]);
  const [productMeta, setProductMeta] = useState({ page: 1, total: 0 });
  const [productQ, setProductQ] = useState("");
  const [orders, setOrders] = useState<ApiOrder[]>([]);
  const [orderMeta, setOrderMeta] = useState({ page: 1, total: 0 });
  const [openOrder, setOpenOrder] = useState<ApiOrder | null>(null);
  const [customers, setCustomers] = useState<AdminCustomer[]>([]);
  const [customerMeta, setCustomerMeta] = useState({ page: 1, total: 0 });
  const [coupons, setCoupons] = useState<AdminCoupon[]>([]);
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [collections, setCollections] = useState<AdminCollection[]>([]);
  const [reviews, setReviews] = useState<AdminReview[]>([]);
  const [reviewMeta, setReviewMeta] = useState({ page: 1, total: 0 });
  const [embeddings, setEmbeddings] = useState<Record<string, EmbeddingStatus>>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [coupon, setCoupon] = useState({ code: "", percent: "10" });
  const [newProduct, setNewProduct] = useState({
    slug: "", name: "", category_slug: "", gender: "women",
    price: "", sku: "", size: "M", color: "", stock: "0",
  });
  const [newCategory, setNewCategory] = useState({ slug: "", name: "" });
  const [newCollection, setNewCollection] = useState({ slug: "", name: "" });
  const [collectionProduct, setCollectionProduct] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const [a, p, o, c, cp, cats, cols, revs] = await Promise.all([
        adminApi.analytics(
          range.from ? `${range.from}T00:00:00Z` : undefined,
          range.to ? `${range.to}T23:59:59Z` : undefined),
        adminApi.products(productMeta.page, 24, productQ),
        adminApi.orders(orderMeta.page, 24),
        adminApi.customers(customerMeta.page, 24),
        adminApi.coupons(1, 50),
        adminApi.categories(1, 50),
        adminApi.collections(1, 50),
        adminApi.reviews(reviewMeta.page, 24),
      ]);
      setAnalytics(a);
      setProducts(p.items); setProductMeta({ page: p.page, total: p.total });
      setOrders(o.items); setOrderMeta({ page: o.page, total: o.total });
      setCustomers(c.items); setCustomerMeta({ page: c.page, total: c.total });
      setCoupons(cp.items); setCategories(cats.items);
      setCollections(cols.items);
      setReviews(revs.items); setReviewMeta({ page: revs.page, total: revs.total });
      setError("");
    } catch (err) {
      setError(err instanceof StoreApiError ? err.message
        : "Could not load admin data.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to, productMeta.page, orderMeta.page,
      customerMeta.page, reviewMeta.page]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      notify(done, "Saved through the store API.");
      await load();
      await refreshCatalog(true);
    } catch (err) {
      const msg = err instanceof StoreApiError ? err.message : "Please try again.";
      notify("Not saved", msg);
      if (err instanceof StoreApiError && err.code === "stale_edit") await load();
    }
  };
  const confirmAct = (question: string, fn: () => Promise<unknown>, done: string) => {
    if (window.confirm(question)) void act(fn, done);
  };

  const byDay = (analytics?.orders_by_day as
    { date: string; orders: number; simulated_revenue_minor: number }[]) ?? [];
  const maxDay = Math.max(1, ...byDay.map((d) => d.orders));

  return (
    <div className="mt-12">
      {error && <p role="alert" className="mb-6 rounded-2xl bg-crimson/10 px-5 py-3 text-sm text-crimson">{error}</p>}
      <div className="flex gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Admin">
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`h-11 shrink-0 cursor-pointer rounded-full px-5 text-sm capitalize transition ${tab === t ? "bg-ink text-ivory" : "glass-soft hover:bg-white/70"}`}>{t}</button>
        ))}
      </div>

      {tab === "overview" && analytics && (
        <div className="mt-8">
          <form className="mb-6 flex flex-wrap items-end gap-3" onSubmit={(e) => {
            e.preventDefault(); void load();
          }}>
            <label className="text-sm">From
              <input type="date" className={`${input} ml-2`} value={range.from}
                onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
            <label className="text-sm">To
              <input type="date" className={`${input} ml-2`} value={range.to}
                onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
            <button type="submit" className={btn}>Apply range (USD)</button>
            <span className="text-sm text-ink-muted">
              {String(analytics.date_from ?? "all time")} → {String(analytics.date_to ?? "now")}
            </span>
          </form>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[["Simulated revenue (demo payments)",
               money(Number(analytics.simulated_revenue_minor ?? 0) / 100)],
              ["Real revenue", money(Number(analytics.real_revenue_minor ?? 0) / 100)],
              ["Orders", String(analytics.order_count ?? 0)],
              ["Customers (new in range)",
               `${String(analytics.customer_count ?? 0)} (${String(analytics.new_customer_count ?? 0)})`],
              ["Average order", money(Number(analytics.average_order_minor ?? 0) / 100)],
            ].map(([label, value]) => (
              <div key={label} className="glass-panel rounded-[1.5rem] p-6">
                <p className="eyebrow text-ink-muted">{label}</p>
                <p className="display-title mt-3 text-[36px]">{value}</p>
              </div>))}
          </div>
          <div className={`${panel} mt-5`}>
            <h3 className="font-display text-[24px]">Orders per day (stored records)</h3>
            {byDay.length === 0
              ? <p className="mt-2 text-sm text-ink-soft">No orders in this range.</p>
              : <div className="mt-4 flex items-end gap-2 overflow-x-auto" role="img"
                  aria-label={byDay.map((d) => `${d.date}: ${d.orders} orders`).join(", ")}>
                  {byDay.map((d) => (
                    <div key={d.date} className="flex min-w-10 flex-col items-center gap-1">
                      <span className="text-xs">{d.orders}</span>
                      <div className="w-8 rounded-t bg-crimson/70"
                        style={{ height: `${Math.max(6, (d.orders / maxDay) * 96)}px` }} />
                      <span className="text-[10px] text-ink-muted">{d.date.slice(5)}</span>
                    </div>))}
                </div>}
            <h3 className="mt-6 font-display text-[24px]">Orders by status</h3>
            <p className="mt-2 text-sm text-ink-soft">
              {Object.entries((analytics.orders_by_status as Record<string, number>) ?? {})
                .map(([k, v]) => `${k}: ${v}`).join(" · ") || "No orders yet."}
            </p>
            <h3 className="mt-6 font-display text-[24px]">Top products</h3>
            <p className="mt-2 text-sm text-ink-soft">
              {((analytics.top_products as { slug: string; units: number }[]) ?? [])
                .map((x) => `${x.slug} (${x.units})`).join(" · ") || "No sales records yet."}
            </p>
            <h3 className="mt-6 font-display text-[24px]">Low stock</h3>
            <p className="mt-2 text-sm text-ink-soft">
              {((analytics.low_stock as { sku: string; stock_available: number }[]) ?? [])
                .map((x) => `${x.sku} (${x.stock_available})`).join(" · ") || "Nothing low."}
            </p>
            <p className="mt-4 text-xs text-ink-muted">{String(analytics.note ?? "")}</p>
          </div>
        </div>
      )}

      {tab === "products" && (
        <div className="mt-8 grid gap-4">
          <form className="flex flex-wrap gap-3" onSubmit={(e) => {
            e.preventDefault();
            setProductMeta({ page: 1, total: productMeta.total });
            void load();
          }}>
            <label className="sr-only" htmlFor="admin-product-search">Search products</label>
            <input id="admin-product-search" className={`${input} w-64`}
              placeholder="Search by name" value={productQ}
              onChange={(e) => setProductQ(e.target.value)} />
            <button type="submit" className={ghost}>Search</button>
          </form>
          <form className={panel} onSubmit={(e) => {
            e.preventDefault();
            void act(() => adminApi.createProduct({
              slug: newProduct.slug, name: newProduct.name,
              category_slug: newProduct.category_slug,
              gender: newProduct.gender,
              price_minor: Math.round(Number(newProduct.price) * 100),
              status: "draft",
              variants: newProduct.sku ? [{
                sku: newProduct.sku, size: newProduct.size,
                color: newProduct.color,
                stock_on_hand: Number(newProduct.stock) || 0,
              }] : [],
            }), "Draft product created");
          }}>
            <h3 className="font-display text-[24px]">New product (draft)</h3>
            <div className="mt-4 flex flex-wrap gap-3">
              {([["slug", "slug"], ["name", "Name"], ["category_slug", "Category slug"],
                 ["price", "Price $"], ["sku", "Variant SKU"], ["size", "Size"],
                 ["color", "Colour"], ["stock", "Stock"]] as const).map(([key, label]) => (
                <label key={key} className="text-sm">{label}
                  <input required={["slug", "name", "category_slug", "price"].includes(key)}
                    className={`${input} ml-2 w-36`} value={newProduct[key]}
                    onChange={(e) => setNewProduct({ ...newProduct, [key]: e.target.value })} />
                </label>))}
              <label className="text-sm">Gender
                <select className={`${input} ml-2`} value={newProduct.gender}
                  onChange={(e) => setNewProduct({ ...newProduct, gender: e.target.value })}>
                  <option>women</option><option>men</option><option>unisex</option>
                </select></label>
              <button type="submit" className={btn}>Create draft</button>
            </div>
          </form>
          {products.length === 0 && <Empty text="No products match." />}
          {products.map((p) => (
            <article key={p.slug} className={panel}>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-[22px]">{p.name}</h3>
                  <p className="text-sm text-ink-muted">
                    {p.slug} · {p.category.name} · {p.status ?? "published"} ·
                    stock {p.variants.reduce((s, v) => s + v.stock_available, 0)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="sr-only" htmlFor={`price-${p.slug}`}>Price in dollars for {p.name}</label>
                  <input id={`price-${p.slug}`} inputMode="decimal" className={`${input} w-28`}
                    value={edits[p.slug] ?? String(p.price_minor / 100)}
                    onChange={(e) => setEdits({ ...edits, [p.slug]: e.target.value })} />
                  <button type="button" className={btn} onClick={() => {
                    const dollars = Number(edits[p.slug] ?? p.price_minor / 100);
                    if (!Number.isFinite(dollars) || dollars < 0) return;
                    void act(() => adminApi.patchProduct(p.slug, {
                      price_minor: Math.round(dollars * 100),
                      expected_updated_at: p.updated_at,
                    }), "Price updated");
                  }}>Save price</button>
                  {p.status !== "published" && (
                    <button type="button" className={ghost} onClick={() => void act(
                      () => adminApi.patchProduct(p.slug, {
                        status: "published", expected_updated_at: p.updated_at,
                      }), "Product published")}>Publish</button>)}
                  {p.status !== "archived" && (
                    <button type="button" className={ghost} onClick={() => confirmAct(
                      `Archive ${p.name}? It leaves the storefront; order history is kept.`,
                      () => adminApi.archiveProduct(p.slug),
                      "Product archived")}>Archive</button>)}
                  <button type="button" className={ghost} onClick={() => void (async () => {
                    try {
                      const status = await adminApi.embeddings(p.slug);
                      setEmbeddings({ ...embeddings, [p.slug]: status });
                    } catch { notify("Embeddings unavailable", "Please try again."); }
                  })()}>Embedding status</button>
                </div>
              </div>
              {embeddings[p.slug] && (
                <p className="mt-3 text-sm text-ink-soft" role="status">
                  Embeddings: {Object.entries(embeddings[p.slug].counts)
                    .map(([kind, byStatus]) => `${kind} ` + Object.entries(byStatus)
                      .map(([s, n]) => `${s} ${n}`).join(", ")).join(" · ")
                    || "none yet"}
                  {" "}
                  <button type="button" className="underline" onClick={() => void act(
                    async () => {
                      const status = await adminApi.reindexEmbeddings(p.slug);
                      setEmbeddings({ ...embeddings, [p.slug]: status });
                    }, "Marked pending for reindex")}>Reindex</button>
                </p>)}
              <div className="mt-4 grid gap-2">
                {p.variants.map((v) => (
                  <div key={v.sku} className="flex flex-wrap items-center gap-3 text-sm">
                    <span className="min-w-56">{v.sku} · {v.color} · {v.size}
                      {v.is_active ? "" : " · inactive"}</span>
                    <label>Stock
                      <input inputMode="numeric" className={`${input} ml-2 w-24`}
                        aria-label={`Stock on hand for ${v.sku}`}
                        value={edits[`stock:${v.sku}`] ?? String(v.stock_on_hand ?? v.stock_available)}
                        onChange={(e) => setEdits({ ...edits, [`stock:${v.sku}`]: e.target.value })} />
                    </label>
                    <button type="button" className={ghost} onClick={() => void act(
                      () => adminApi.patchVariant(v.sku, {
                        stock_on_hand: Number(edits[`stock:${v.sku}`] ?? v.stock_on_hand ?? 0),
                        expected_updated_at: v.updated_at,
                      }), "Stock updated")}>Save stock</button>
                    <button type="button" className={ghost} onClick={() => void act(
                      () => adminApi.patchVariant(v.sku, {
                        is_active: !v.is_active,
                        expected_updated_at: v.updated_at,
                      }), v.is_active ? "Variant deactivated" : "Variant activated")}>
                      {v.is_active ? "Deactivate" : "Activate"}</button>
                  </div>))}
              </div>
            </article>
          ))}
          <Pager page={productMeta.page} total={productMeta.total} pageSize={24}
            onPage={(page) => setProductMeta({ ...productMeta, page })} />
        </div>
      )}

      {tab === "catalog" && (
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <section className="grid content-start gap-4">
            <h3 className="font-display text-[26px]">Categories</h3>
            {categories.length === 0 && <Empty text="No categories yet." />}
            {categories.map((c) => (
              <article key={c.slug} className={`${panel} flex flex-wrap items-center justify-between gap-3`}>
                <p className="text-sm"><strong>{c.name}</strong> · {c.slug} ·
                  {" "}{c.product_count ?? 0} products</p>
                <span className="flex gap-2">
                  <button type="button" className={ghost} onClick={() => {
                    const name = window.prompt("Category name", c.name);
                    if (name) void act(() => adminApi.patchCategory(c.slug, {
                      name, sort_order: c.sort_order,
                      expected_updated_at: c.updated_at,
                    }), "Category updated");
                  }}>Rename</button>
                  <button type="button" className={ghost} onClick={() => confirmAct(
                    `Delete category ${c.name}? Categories in use are refused.`,
                    () => adminApi.deleteCategory(c.slug),
                    "Category deleted")}>Delete</button>
                </span>
              </article>))}
            <form className={panel} onSubmit={(e) => {
              e.preventDefault();
              void act(() => adminApi.createCategory(newCategory), "Category created");
            }}>
              <h4 className="font-display text-[20px]">New category</h4>
              <div className="mt-3 flex flex-wrap gap-3">
                <input required aria-label="Category slug" placeholder="slug"
                  className={input} value={newCategory.slug}
                  onChange={(e) => setNewCategory({ ...newCategory, slug: e.target.value })} />
                <input required aria-label="Category name" placeholder="Name"
                  className={input} value={newCategory.name}
                  onChange={(e) => setNewCategory({ ...newCategory, name: e.target.value })} />
                <button type="submit" className={btn}>Create</button>
              </div>
            </form>
          </section>
          <section className="grid content-start gap-4">
            <h3 className="font-display text-[26px]">Collections</h3>
            {collections.length === 0 && <Empty text="No collections yet." />}
            {collections.map((c) => (
              <article key={c.slug} className={panel}>
                <p className="text-sm"><strong>{c.name}</strong> · {c.slug} ·
                  {" "}{c.product_slugs.length} products</p>
                <p className="mt-1 text-xs text-ink-muted">
                  {c.product_slugs.join(", ") || "Empty collection"}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <input aria-label={`Product slug to add to ${c.name}`}
                    placeholder="product-slug" className={input}
                    value={collectionProduct[c.slug] ?? ""}
                    onChange={(e) => setCollectionProduct(
                      { ...collectionProduct, [c.slug]: e.target.value })} />
                  <button type="button" className={ghost} onClick={() => void act(
                    () => adminApi.addCollectionProduct(
                      c.slug, collectionProduct[c.slug] ?? "",
                      c.product_slugs.length),
                    "Product added to collection")}>Add product</button>
                  <button type="button" className={ghost} onClick={() => void act(
                    () => adminApi.removeCollectionProduct(
                      c.slug, collectionProduct[c.slug] ?? ""),
                    "Product removed")}>Remove</button>
                  <button type="button" className={ghost} onClick={() => {
                    const name = window.prompt("Collection name", c.name);
                    if (name) void act(() => adminApi.patchCollection(c.slug, {
                      name, tagline: c.tagline, image_src: c.image_src,
                      image_alt: c.image_alt, sort_order: c.sort_order,
                      expected_updated_at: c.updated_at,
                    }), "Collection updated");
                  }}>Rename</button>
                  <button type="button" className={ghost} onClick={() => confirmAct(
                    `Delete collection ${c.name}? Products are kept.`,
                    () => adminApi.deleteCollection(c.slug),
                    "Collection deleted")}>Delete</button>
                </div>
              </article>))}
            <form className={panel} onSubmit={(e) => {
              e.preventDefault();
              void act(() => adminApi.createCollection(newCollection),
                "Collection created");
            }}>
              <h4 className="font-display text-[20px]">New collection</h4>
              <div className="mt-3 flex flex-wrap gap-3">
                <input required aria-label="Collection slug" placeholder="slug"
                  className={input} value={newCollection.slug}
                  onChange={(e) => setNewCollection({ ...newCollection, slug: e.target.value })} />
                <input required aria-label="Collection name" placeholder="Name"
                  className={input} value={newCollection.name}
                  onChange={(e) => setNewCollection({ ...newCollection, name: e.target.value })} />
                <button type="submit" className={btn}>Create</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {tab === "media" && <MediaUploader products={products} />}
      {tab === "assistant" && <AssistantPanel products={products} />}

      {tab === "orders" && (
        <div className="mt-8 grid gap-4">
          {orders.length === 0 && <Empty text="No orders yet." />}
          {orders.map((o) => (
            <article key={o.id} className={panel}>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-[22px]">{o.order_number}</h3>
                  <p className="text-sm text-ink-muted">
                    {o.email} · {o.status} · {money(o.total_minor / 100)} ·
                    simulated payment {o.payment?.status ?? "pending"} · fulfilment {o.shipment?.status ?? o.status}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={ghost} onClick={() => void (async () => {
                    try { setOpenOrder(await adminApi.order(o.id)); }
                    catch { notify("Order unavailable", "Please try again."); }
                  })()}>Details</button>
                  {["confirmed", "processing", "shipped", "delivered", "cancelled"].map((status) => (
                    <button key={status} type="button" className={ghost}
                      disabled={o.status === status}
                      onClick={() => status === "cancelled"
                        ? confirmAct(`Cancel order ${o.order_number}? Stock is restored once.`,
                            () => adminApi.transitionOrder(o.id, status), "Order cancelled")
                        : void act(() => adminApi.transitionOrder(o.id, status),
                            `Order ${status} — customer tracking updated`)}>
                      {status}
                    </button>))}
                </div>
              </div>
              {openOrder?.id === o.id && (
                <div className="mt-4 text-sm text-ink-soft">
                  <p>Lines: {openOrder.items.map((i) =>
                    `${i.product_name ?? i.sku} ×${i.quantity}`).join(" · ")}</p>
                  <p className="mt-1">Payment: {openOrder.payment?.method ?? "simulated"} {openOrder.payment?.status ?? ""} (simulated) ·
                    total {money(openOrder.total_minor / 100)} {openOrder.currency}</p>
                </div>)}
            </article>
          ))}
          <Pager page={orderMeta.page} total={orderMeta.total} pageSize={24}
            onPage={(page) => setOrderMeta({ ...orderMeta, page })} />
        </div>
      )}

      {tab === "customers" && (
        <div className="mt-8 grid gap-4">
          {customers.length === 0 && <Empty text="No customers yet." />}
          {customers.map((c) => (
            <article key={c.id} className={`${panel} flex flex-wrap items-center justify-between gap-4`}>
              <div>
                <h3 className="font-display text-[22px]">{c.display_name}</h3>
                <p className="text-sm text-ink-muted">
                  {c.email_masked} · {c.status} · roles {c.roles.join(", ")}
                  {" "}· {c.order_count} orders · spent (simulated) {money(c.spent_minor / 100)}
                </p>
              </div>
              <button type="button" className={ghost} onClick={() => {
                const next = c.status === "disabled" ? "active" : "disabled";
                const run = () => adminApi.setCustomerStatus(c.id, next);
                if (next === "disabled") {
                  confirmAct(`Disable ${c.display_name}? Their sessions are revoked.`,
                    run, "Customer disabled");
                } else void act(run, "Customer reactivated");
              }}>
                {c.status === "disabled" ? "Reactivate" : "Disable"}
              </button>
            </article>
          ))}
          <Pager page={customerMeta.page} total={customerMeta.total} pageSize={24}
            onPage={(page) => setCustomerMeta({ ...customerMeta, page })} />
        </div>
      )}

      {tab === "coupons" && (
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <div className="grid content-start gap-4">
            {coupons.length === 0 && <Empty text="No coupons yet." />}
            {coupons.map((c) => (
              <article key={c.code} className={`${panel} flex flex-wrap items-center justify-between gap-3`}>
                <div>
                  <h3 className="font-display text-[22px]">{c.code}</h3>
                  <p className="text-sm text-ink-muted">
                    {c.percent_off}% off · {c.is_active ? "active" : "inactive"}
                    {c.ends_at ? ` · ends ${c.ends_at.slice(0, 10)}` : ""}</p>
                </div>
                <span className="flex gap-2">
                  <button type="button" className={ghost} onClick={() => void act(
                    () => adminApi.patchCoupon(c.code, {
                      is_active: !c.is_active,
                      expected_updated_at: c.updated_at,
                    }), c.is_active ? "Coupon deactivated" : "Coupon activated")}>
                    {c.is_active ? "Deactivate" : "Activate"}</button>
                  <button type="button" className={ghost} onClick={() => confirmAct(
                    `Delete coupon ${c.code}? Used coupons are deactivated instead.`,
                    () => adminApi.deleteCoupon(c.code), "Coupon removed")}>
                    Delete</button>
                </span>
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

      {tab === "reviews" && (
        <div className="mt-8 grid gap-4">
          {reviews.length === 0 && <Empty text="No reviews yet." />}
          {reviews.map((r) => (
            <article key={r.id} className={`${panel} flex flex-wrap items-center justify-between gap-4`}>
              <div>
                <h3 className="font-display text-[20px]">
                  {r.title ?? "Review"} · {r.rating}/5</h3>
                <p className="text-sm text-ink-muted">
                  {r.product_slug} · {r.author_name} · {r.status}</p>
                {r.body && <p className="mt-1 text-sm text-ink-soft">{r.body}</p>}
              </div>
              <span className="flex gap-2">
                {["approved", "rejected", "pending"].map((status) => (
                  <button key={status} type="button" className={ghost}
                    disabled={r.status === status}
                    onClick={() => void act(
                      () => adminApi.moderateReview(r.id, status),
                      `Review ${status}`)}>{status}</button>))}
              </span>
            </article>
          ))}
          <Pager page={reviewMeta.page} total={reviewMeta.total} pageSize={24}
            onPage={(page) => setReviewMeta({ ...reviewMeta, page })} />
        </div>
      )}
    </div>
  );
}
