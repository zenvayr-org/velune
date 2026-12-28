"use client";
import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { BarChart3, Boxes, FolderTree, MessageSquare, Package, RotateCcw, Settings, Sparkles, TicketPercent, Trash2, Users } from "lucide-react";
import { AI_USAGE, SAMPLE_CUSTOMERS, SAMPLE_REVIEWS, aiProductAssist, buildAdminVariants, computeAnalytics, validateCoupon, type Coupon } from "@/lib/admin";
import { sampleOrders } from "@/lib/account";
import { money } from "@/lib/format";
import type { OrderStatus, Product } from "@/lib/types";
import { useCatalog } from "@/lib/useCatalog";
import { useVeluneStore } from "@/store/useVeluneStore";

const input = "glass-soft mt-2 h-11 w-full rounded-2xl px-4 text-sm outline-none placeholder:text-ink-muted/60";
const btn = "inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full bg-ink px-5 text-sm font-medium text-ivory transition hover:bg-crimson disabled:opacity-50";
const ghost = "glass-soft inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full px-4 text-sm transition hover:bg-white/70";
type Tab = "overview" | "products" | "ai" | "orders" | "customers" | "coupons" | "categories" | "reviews" | "usage" | "settings";
const COLOURS: Record<string, string> = { Scarlet: "#ac1024", Midnight: "#283353", Plum: "#74204c", Burgundy: "#6e1226", Black: "#100b0e", Charcoal: "#3a3138", Navy: "#283353" };

function Bars({ data, labels }: { data: number[]; labels?: string[] }) {
  const max = Math.max(...data, 1);
  return <div className="mt-5 flex h-40 items-end gap-2" role="img" aria-label={`Bar chart, values ${data.join(", ")}`}>
    {data.map((v, i) => <div key={i} className="flex flex-1 flex-col items-center gap-2">
      <div className="w-full rounded-t-xl bg-gradient-to-t from-crimson/80 to-plum/60" style={{ height: `${Math.max(8, (v / max) * 128)}px` }} title={String(v)} />
      <span className="text-[11px] text-ink-muted">{labels?.[i] ?? `W${i + 1}`}</span></div>)}
  </div>;
}

export default function AdminDashboard() {
  const catalog = useCatalog();
  const notify = useVeluneStore((s) => s.notify);
  const demoOrders = useVeluneStore((s) => s.demoOrders);
  const orderStatuses = useVeluneStore((s) => s.orderStatuses);
  const setOrderStatus = useVeluneStore((s) => s.setOrderStatus);
  const setProductOverride = useVeluneStore((s) => s.setProductOverride);
  const addCustomProduct = useVeluneStore((s) => s.addCustomProduct);
  const resetCatalog = useVeluneStore((s) => s.resetCatalog);
  const coupons = useVeluneStore((s) => s.coupons);
  const setCoupons = useVeluneStore((s) => s.setCoupons);
  const settings = useVeluneStore((s) => s.storeSettings);
  const setStoreSettings = useVeluneStore((s) => s.setStoreSettings);
  const reviewStates = useVeluneStore((s) => s.reviewStates);
  const setReviewState = useVeluneStore((s) => s.setReviewState);
  const extraCategories = useVeluneStore((s) => s.extraCategories);
  const setExtraCategories = useVeluneStore((s) => s.setExtraCategories);
  const [tab, setTab] = useState<Tab>("overview");
  const [query, setQuery] = useState("");
  const [catFilter, setCatFilter] = useState("All");
  const orders = useMemo(() => [...demoOrders, ...sampleOrders(catalog)].map((o) => ({ ...o, status: orderStatuses[o.id] ?? o.status })), [demoOrders, catalog, orderStatuses]);
  const analytics = useMemo(() => computeAnalytics(catalog, orders), [catalog, orders]);
  const categories = useMemo(() => [...new Set([...catalog.map((p) => p.category), ...extraCategories])].sort(), [catalog, extraCategories]);
  const filtered = catalog.filter((p) => (catFilter === "All" || p.category === catFilter) && p.name.toLowerCase().includes(query.toLowerCase()));

  const [editing, setEditing] = useState<string | null>(null);
  const blank = { name: "", price: "240", category: "Tailoring", collection: "Runway Icons", gender: "women" as Product["gender"], fabric: "Wool crepe", description: "", image: "", colours: "Scarlet, Midnight", sizes: "S, M, L", stock: "6" };
  const [form, setForm] = useState(blank);
  const [assist, setAssist] = useState<ReturnType<typeof aiProductAssist> | null>(null);
  const [originalStock, setOriginalStock] = useState<string | null>(null);
  const [coupon, setCoupon] = useState<Coupon>({ code: "", percent: 10, active: true });
  const [couponError, setCouponError] = useState("");
  const [newCategory, setNewCategory] = useState("");

  const startEdit = (p: Product) => {
    setEditing(p.id);
    const stockField = String(Math.max(...p.variants.map((v) => v.stock), 0));
    setOriginalStock(stockField);
    setForm({ name: p.name, price: String(p.price), category: p.category, collection: p.collection, gender: p.gender, fabric: p.fabric, description: p.description, image: p.images[0]?.src ?? "", colours: [...new Set(p.variants.map((v) => v.color))].join(", "), sizes: [...new Set(p.variants.map((v) => v.size))].join(", "), stock: stockField });
    setTab("products"); window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const saveProduct = (e: FormEvent) => {
    e.preventDefault();
    const colours = form.colours.split(",").map((s) => s.trim()).filter(Boolean);
    const sizes = form.sizes.split(",").map((s) => s.trim()).filter(Boolean);
    if (form.name.trim().length < 3 || !(Number(form.price) > 0) || !colours.length || !sizes.length) { notify("Check product", "Name, positive price, colours and sizes are required."); return; }
    const slugBase = form.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const id = editing ?? `custom-${slugBase}-${Date.now().toString(36)}`;
    // Price-only edits must preserve per-variant stock exactly; only an
    // explicitly changed stock field resets stock for every variant.
    const existing = editing ? (catalog.find((p) => p.id === editing)?.variants ?? []) : [];
    const stockChanged = !editing || form.stock !== originalStock;
    const variants = buildAdminVariants(id, existing, colours, sizes, Number(form.stock) || 0, stockChanged, COLOURS);
    const imageSrc = form.image.trim() || catalog[0]?.images[0]?.src || "";
    const data = { name: form.name.trim(), price: Number(form.price), category: form.category, collection: form.collection, gender: form.gender, fabric: form.fabric, description: form.description || `${form.name.trim()} — VÉLUNE demo piece.`, occasion: ["Evening"], variants, images: [{ src: imageSrc, alt: form.name.trim() }] };
    if (editing) setProductOverride(editing, data);
    else addCustomProduct({ id, slug: slugBase, rating: 4.8, reviewCount: 0, isNew: true, createdAt: new Date().toISOString(), ...data });
    notify(editing ? "Product updated" : "Product created", "Storefront catalog updated on this device (demo).");
    setEditing(null); setForm(blank); setOriginalStock(null);
  };
  const runAssist = () => {
    const a = aiProductAssist(form.name, form.category, form.colours.split(",")[0]?.trim() || "Scarlet");
    setAssist(a); setForm((f) => ({ ...f, description: a.description, category: a.category }));
  };
  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "overview", label: "Analytics", icon: <BarChart3 className="size-4" /> },
    { id: "products", label: "Products", icon: <Boxes className="size-4" /> },
    { id: "ai", label: "AI assistant", icon: <Sparkles className="size-4" /> },
    { id: "orders", label: "Orders", icon: <Package className="size-4" /> },
    { id: "customers", label: "Customers", icon: <Users className="size-4" /> },
    { id: "coupons", label: "Coupons", icon: <TicketPercent className="size-4" /> },
    { id: "categories", label: "Categories", icon: <FolderTree className="size-4" /> },
    { id: "reviews", label: "Reviews", icon: <MessageSquare className="size-4" /> },
    { id: "usage", label: "AI usage", icon: <Sparkles className="size-4" /> },
    { id: "settings", label: "Settings", icon: <Settings className="size-4" /> },
  ];
  const field = (label: string, key: keyof typeof form, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div><label htmlFor={`adm-${key}`} className="eyebrow text-ink-muted">{label}</label>
      <input id={`adm-${key}`} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className={input} {...props} /></div>);

  return <div className="mt-12">
    <div className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-[1.5rem] p-6">
      <div><p className="eyebrow text-crimson">Simulated authorization · demo admin</p>
        <p className="mt-1.5 max-w-2xl text-sm text-ink-soft">Anyone can open this page in the frontend demo — there is no real login or server. Changes persist in this browser and reflect in the storefront catalog, checkout coupons and order tracking.</p></div>
      <button type="button" className={ghost} onClick={() => { resetCatalog(); notify("Catalog reset", "Admin product changes cleared; seed catalog restored."); }}><RotateCcw className="size-4" /> Reset catalog</button>
    </div>
    <div className="mt-7 flex gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Admin">
      {tabs.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
        className={`inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full px-4 text-sm transition ${tab === t.id ? "bg-ink text-ivory" : "glass-soft hover:bg-white/70"}`}>{t.icon}{t.label}</button>)}
    </div>

    {tab === "overview" && <div className="mt-8">
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {[["Revenue (demo)", money(analytics.revenue)], ["Orders", String(analytics.orders)], ["Customers", analytics.customers.toLocaleString()], ["Avg. order", money(analytics.avgOrder)]].map(([l, v]) =>
          <div key={l} className="glass-panel rounded-[1.5rem] p-6"><p className="eyebrow text-ink-muted">{l}</p><p className="display-title mt-3 text-[36px]">{v}</p></div>)}
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div className="glass-panel rounded-[1.5rem] p-6"><h3 className="font-display text-[24px]">Weekly revenue (demo)</h3><Bars data={analytics.weekly} /></div>
        <div className="glass-panel rounded-[1.5rem] p-6"><h3 className="font-display text-[24px]">Inventory by category</h3>
          <Bars data={analytics.byCategory.map((c) => c.value)} labels={analytics.byCategory.map((c) => c.label.slice(0, 4))} /></div>
        <div className="glass-panel rounded-[1.5rem] p-6"><h3 className="font-display text-[24px]">Best sellers</h3>
          <ul className="mt-4 space-y-2.5 text-sm">{analytics.bestSellers.map((b) => <li key={b.name} className="flex justify-between gap-4"><span>{b.name}</span><span className="text-ink-muted">{b.units} units · {money(b.revenue)}</span></li>)}</ul></div>
        <div className="glass-panel rounded-[1.5rem] p-6"><h3 className="font-display text-[24px]">Low stock</h3>
          {analytics.lowStock.length ? <ul className="mt-4 space-y-2.5 text-sm">{analytics.lowStock.map((p) => <li key={p.id} className="flex justify-between gap-4"><Link href={`/products/${p.slug}`} className="hover:text-crimson">{p.name}</Link><span className="text-crimson">{p.variants.reduce((s, v) => s + v.stock, 0)} left</span></li>)}</ul>
            : <p className="mt-4 text-sm text-ink-muted">Nothing low right now.</p>}</div>
      </div></div>}

    {tab === "products" && <div className="mt-8 grid gap-8 xl:grid-cols-[1fr_1.2fr]">
      <form onSubmit={saveProduct} className="glass-panel h-fit rounded-[1.5rem] p-6 sm:p-7">
        <h3 className="font-display text-[26px]">{editing ? "Edit product" : "Create product"}</h3>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {field("Name", "name", { placeholder: "Scarlet evening blazer" })}{field("Price ($)", "price", { type: "number", min: "1" })}
          <div><label htmlFor="adm-category" className="eyebrow text-ink-muted">Category</label>
            <select id="adm-category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={`${input} cursor-pointer`}>
              {categories.map((c) => <option key={c}>{c}</option>)}</select></div>
          {field("Collection", "collection")}
          <div><label htmlFor="adm-gender" className="eyebrow text-ink-muted">Gender</label>
            <select id="adm-gender" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value as Product["gender"] })} className={`${input} cursor-pointer`}>
              <option value="women">Women</option><option value="men">Men</option><option value="unisex">Unisex</option></select></div>
          {field("Fabric", "fabric")}{field("Colours (comma list)", "colours")}{field("Sizes (comma list)", "sizes")}{field(editing ? "Stock per variant (edit to reset all)" : "Stock per variant", "stock", { type: "number", min: "0" })}
          <div className="sm:col-span-2">{field("Image URL (blank = runway artwork)", "image", { placeholder: "https://…" })}</div>
          <div className="sm:col-span-2"><label htmlFor="adm-desc" className="eyebrow text-ink-muted">Description</label>
            <textarea id="adm-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={3} className="glass-soft mt-2 w-full rounded-2xl px-4 py-3 text-sm outline-none" /></div>
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="submit" className={btn}>{editing ? "Save changes" : "Create product"}</button>
          <button type="button" className={ghost} onClick={runAssist}><Sparkles className="size-4" /> AI assist (simulated)</button>
          {editing && <button type="button" className={ghost} onClick={() => { setEditing(null); setForm(blank); setOriginalStock(null); }}>Cancel edit</button>}
        </div>
        {assist && <div className="mt-6 rounded-2xl bg-white/60 p-5 text-sm leading-relaxed" role="status">
          <p className="eyebrow text-crimson">AI product assistant · simulated</p>
          <p className="mt-2"><strong>Tags:</strong> {assist.tags.join(", ")}</p>
          <p><strong>Colour extraction:</strong> {assist.colours.join(", ")}</p>
          <p><strong>Suggested category:</strong> {assist.category}</p>
          <p><strong>Embedding:</strong> {assist.embedding}</p>
          <p className="mt-1 text-ink-soft">Description draft filled into the form — review before saving.</p></div>}
      </form>
      <div className="glass-panel h-fit rounded-[1.5rem] p-6 sm:p-7">
        <div className="flex flex-wrap gap-3">
          <div className="min-w-48 flex-1"><label htmlFor="adm-search" className="sr-only">Search products</label>
            <input id="adm-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search products…" className={`${input} mt-0`} /></div>
          <label className="sr-only" htmlFor="adm-catfilter">Category filter</label>
          <select id="adm-catfilter" value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className="glass-soft h-11 cursor-pointer rounded-2xl px-4 text-sm outline-none">
            <option>All</option>{categories.map((c) => <option key={c}>{c}</option>)}</select>
        </div>
        <p className="mt-4 text-sm text-ink-muted">{filtered.length} products · changes appear in the storefront immediately</p>
        <ul className="mt-3 divide-y divide-[rgb(57_21_44/0.08)]">
          {filtered.slice(0, 20).map((p) => <li key={p.id} className="flex flex-wrap items-center gap-3 py-3.5">
            <div className="min-w-0 flex-1"><Link href={`/products/${p.slug}`} className="font-medium hover:text-crimson">{p.name}</Link>
              <p className="text-[12px] text-ink-muted">{p.category} · {money(p.price)} · stock {p.variants.reduce((s, v) => s + v.stock, 0)}</p></div>
            <button type="button" className={ghost} onClick={() => startEdit(p)}>Edit</button>
            <button type="button" className={ghost} aria-label={`Delete ${p.name}`} onClick={() => { setProductOverride(p.id, { deleted: true }); notify("Product deleted (demo)", `${p.name} removed from the storefront. Reset catalog to restore.`); }}><Trash2 className="size-4" /></button>
          </li>)}
        </ul>
        {filtered.length === 0 && <p className="py-6 text-sm text-ink-muted">No products match.</p>}
      </div></div>}


    {tab === "ai" && <div className="mt-8 grid gap-8 lg:grid-cols-2">
      <div className="glass-panel h-fit rounded-[1.5rem] p-6 sm:p-7">
        <p className="eyebrow text-crimson">AI product assistant · simulated</p>
        <h3 className="mt-2 font-display text-[26px]">Describe the piece, get a draft listing.</h3>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">Deterministic local suggestions for the demo — no AI service is called. Review everything before applying it to the product form.</p>
        <div className="mt-5 grid gap-4">
          {field("Product name", "name", { placeholder: "Scarlet evening heels" })}
          <div><label htmlFor="ai-category" className="eyebrow text-ink-muted">Current category</label>
            <select id="ai-category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={`${input} cursor-pointer`}>
              {categories.map((c) => <option key={c}>{c}</option>)}</select></div>
          {field("Main colour", "colours", { placeholder: "Scarlet" })}
        </div>
        <button type="button" className={`${btn} mt-6`} onClick={runAssist}><Sparkles className="size-4" /> Generate suggestions (simulated)</button>
      </div>
      <div className="glass-panel h-fit rounded-[1.5rem] p-6 sm:p-7" aria-live="polite">
        <h3 className="font-display text-[24px]">Suggestions</h3>
        {assist ? <div className="mt-4 space-y-3 text-sm leading-relaxed">
          <p><strong>Suggested category:</strong> {assist.category}</p>
          <p><strong>Tags:</strong> {assist.tags.join(", ")}</p>
          <p><strong>Colour extraction:</strong> {assist.colours.join(", ")}</p>
          <p><strong>Description draft:</strong> <span className="text-ink-soft">{assist.description}</span></p>
          <p><strong>Embedding status:</strong> {assist.embedding}</p>
          <button type="button" className={btn} onClick={() => { setForm((f) => ({ ...f, description: assist.description, category: assist.category, colours: assist.colours.join(", ") })); setTab("products"); notify("Applied to product form", "Review the draft, then save the product."); }}>Apply to product form</button>
        </div> : <p className="mt-4 text-sm text-ink-muted">Enter a product name and colour, then generate suggestions. Tags, category, colours, a description draft and embedding status will appear here.</p>}
      </div>
    </div>}

    {tab === "orders" && <div className="glass-panel mt-8 rounded-[1.5rem] p-6 sm:p-7"><h3 className="font-display text-[26px]">Orders</h3>
      <p className="mt-1 text-sm text-ink-muted">Status changes reflect in the customer dashboard tracking.</p>
      <ul className="mt-5 divide-y divide-[rgb(57_21_44/0.08)]">{orders.map((o) => <li key={o.id} className="flex flex-wrap items-center gap-3 py-4">
        <div className="min-w-0 flex-1"><p className="font-medium">{o.id} · {o.customerName}</p>
          <p className="text-[12px] text-ink-muted">{new Date(o.placedAt).toLocaleDateString()} · {o.city} · {money(o.total)} · {o.paymentMethod}</p></div>
        <label className="sr-only" htmlFor={`ord-${o.id}`}>Status for {o.id}</label>
        <select id={`ord-${o.id}`} value={o.status} onChange={(e) => { setOrderStatus(o.id, e.target.value as OrderStatus); notify("Order updated", `${o.id} → ${e.target.value}`); }}
          className="glass-soft h-11 cursor-pointer rounded-full px-4 text-sm capitalize outline-none">
          {["placed", "confirmed", "processing", "shipped", "delivered", "cancelled"].map((s) => <option key={s} value={s}>{s}</option>)}</select></li>)}</ul></div>}

    {tab === "customers" && <div className="glass-panel mt-8 rounded-[1.5rem] p-6 sm:p-7"><h3 className="font-display text-[26px]">Customers (demo)</h3>
      <ul className="mt-5 divide-y divide-[rgb(57_21_44/0.08)]">{SAMPLE_CUSTOMERS.map((c) => <li key={c.email} className="flex flex-wrap justify-between gap-3 py-4 text-sm">
        <span><strong>{c.name}</strong> <span className="text-ink-muted">· {c.email} · {c.city}</span></span><span>{c.orders} orders · {money(c.spent)}</span></li>)}</ul></div>}

    {tab === "coupons" && <div className="mt-8 grid gap-8 lg:grid-cols-2">
      <form className="glass-panel h-fit rounded-[1.5rem] p-6" onSubmit={(e) => { e.preventDefault(); const c = { ...coupon, code: coupon.code.trim().toUpperCase() }; const err = validateCoupon(c, coupons); setCouponError(err); if (err) return; setCoupons([c, ...coupons]); setCoupon({ code: "", percent: 10, active: true }); notify("Coupon created", `${c.code} works at checkout now.`); }}>
        <h3 className="font-display text-[24px]">Create coupon</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div><label htmlFor="cp-code" className="eyebrow text-ink-muted">Code</label><input id="cp-code" value={coupon.code} onChange={(e) => setCoupon({ ...coupon, code: e.target.value.toUpperCase() })} placeholder="VELUNE20" className={input} /></div>
          <div><label htmlFor="cp-pct" className="eyebrow text-ink-muted">Percent off</label><input id="cp-pct" type="number" min="1" max="90" value={coupon.percent} onChange={(e) => setCoupon({ ...coupon, percent: Number(e.target.value) })} className={input} /></div>
        </div>
        {couponError && <p role="alert" className="mt-3 text-sm text-crimson">{couponError}</p>}
        <button type="submit" className={`${btn} mt-5`}>Create coupon</button></form>
      <div className="glass-panel h-fit rounded-[1.5rem] p-6"><h3 className="font-display text-[24px]">Coupons</h3>
        <ul className="mt-4 divide-y divide-[rgb(57_21_44/0.08)]">{coupons.map((c) => <li key={c.code} className="flex flex-wrap items-center gap-3 py-3.5 text-sm">
          <span className="flex-1"><strong>{c.code}</strong> · {c.percent}% off · {c.active ? "active" : "inactive"}</span>
          <button type="button" className={ghost} onClick={() => setCoupons(coupons.map((x) => x.code === c.code ? { ...x, active: !x.active } : x))}>{c.active ? "Deactivate" : "Activate"}</button>
          <button type="button" className={ghost} aria-label={`Delete coupon ${c.code}`} onClick={() => setCoupons(coupons.filter((x) => x.code !== c.code))}><Trash2 className="size-4" /></button></li>)}</ul></div></div>}

    {tab === "categories" && <div className="glass-panel mt-8 max-w-2xl rounded-[1.5rem] p-6 sm:p-7"><h3 className="font-display text-[26px]">Categories</h3>
      <ul className="mt-5 space-y-2.5 text-sm">{categories.map((c) => <li key={c} className="flex items-center justify-between gap-3">
        <span>{c} <span className="text-ink-muted">· {catalog.filter((p) => p.category === c).length} products</span></span>
        {extraCategories.includes(c) && <button type="button" className={ghost} onClick={() => setExtraCategories(extraCategories.filter((x) => x !== c))}>Remove</button>}</li>)}</ul>
      <form className="mt-6 flex gap-3" onSubmit={(e) => { e.preventDefault(); const c = newCategory.trim(); if (c.length < 2 || categories.includes(c)) { notify("Check category", "Enter a new category name."); return; } setExtraCategories([...extraCategories, c]); setNewCategory(""); notify("Category added", `${c} is available in the product form.`); }}>
        <label className="sr-only" htmlFor="new-cat">New category</label>
        <input id="new-cat" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} placeholder="New category" className={`${input} mt-0 flex-1`} />
        <button type="submit" className={btn}>Add</button></form></div>}

    {tab === "reviews" && <div className="glass-panel mt-8 rounded-[1.5rem] p-6 sm:p-7"><h3 className="font-display text-[26px]">Review moderation (demo)</h3>
      <ul className="mt-5 divide-y divide-[rgb(57_21_44/0.08)]">{SAMPLE_REVIEWS.map((r) => { const status = reviewStates[r.id] ?? r.status; return <li key={r.id} className="flex flex-wrap items-center gap-3 py-4 text-sm">
        <div className="min-w-0 flex-1"><p><strong>{r.product}</strong> · {"★".repeat(r.rating)} · {r.author} · <span className="capitalize text-ink-muted">{status}</span></p><p className="text-ink-soft">{r.text}</p></div>
        <button type="button" className={ghost} onClick={() => setReviewState(r.id, "approved")}>Approve</button>
        <button type="button" className={ghost} onClick={() => setReviewState(r.id, "rejected")}>Reject</button></li>; })}</ul></div>}

    {tab === "usage" && <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
      {AI_USAGE.map((u) => <div key={u.label} className="glass-panel rounded-[1.5rem] p-6"><p className="eyebrow text-ink-muted">{u.label}</p>
        <p className="display-title mt-3 text-[36px]">{u.value}</p><p className="mt-1 text-[12px] text-ink-muted">{u.note} · simulated metrics</p></div>)}
      <p className="text-sm text-ink-muted sm:col-span-2 lg:col-span-4">No real AI calls are made in the frontend phase. Gemini, SigLIP 2 and MiniLM connect in the backend phase.</p></div>}

    {tab === "settings" && <form className="glass-panel mt-8 max-w-2xl rounded-[1.5rem] p-6 sm:p-7" onSubmit={(e) => { e.preventDefault(); notify("Store settings saved", "Shipping thresholds apply at checkout (demo)."); }}>
      <h3 className="font-display text-[26px]">Store settings</h3>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div><label htmlFor="set-name" className="eyebrow text-ink-muted">Store name</label>
          <input id="set-name" value={settings.storeName} onChange={(e) => setStoreSettings({ ...settings, storeName: e.target.value })} className={input} /></div>
        {([["freeShippingThreshold", "Free shipping over ($)"], ["standardShipping", "Standard shipping ($)"], ["expressShipping", "Express shipping ($)"]] as const).map(([key, label]) =>
          <div key={key}><label htmlFor={`set-${key}`} className="eyebrow text-ink-muted">{label}</label>
            <input id={`set-${key}`} type="number" min="0" value={settings[key]} onChange={(e) => setStoreSettings({ ...settings, [key]: Number(e.target.value) || 0 })} className={input} /></div>)}
      </div>
      {([["demoBanner", "Show demo disclosures"], ["aiAssistant", "AI assistant enabled (simulated)"]] as const).map(([key, label]) =>
        <label key={key} className="glass-soft mt-4 flex cursor-pointer items-center justify-between gap-4 rounded-2xl px-4 py-3.5 text-sm">{label}
          <input type="checkbox" checked={settings[key]} onChange={(e) => setStoreSettings({ ...settings, [key]: e.target.checked })} className="size-4 accent-[#8f1024]" /></label>)}
      <button type="submit" className={`${btn} mt-6`}>Save settings</button></form>}
  </div>;
}
