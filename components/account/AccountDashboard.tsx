"use client";
import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { CheckCircle2, Heart, LogOut, MapPin, Package, Settings, Sparkles, Trash2, User } from "lucide-react";
import ProductCard from "@/components/ui/ProductCard";
import { DEMO_ACCOUNT, ORDER_FLOW, mockAuthService, orderStepIndex, sampleOrders, validateAddress, validateAuth, type Address } from "@/lib/account";
import { money } from "@/lib/format";
import { useCatalog } from "@/lib/useCatalog";
import { STORE_API_ENABLED } from "@/lib/api/store-client";
import RealAccount from "@/components/account/RealAccount";
import { useVeluneStore } from "@/store/useVeluneStore";

const input = "glass-soft mt-2 h-12 w-full rounded-2xl px-4 text-[15px] outline-none placeholder:text-ink-muted/60";
const btn = "inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson disabled:opacity-50";
const ghost = "glass-soft inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full px-5 text-sm font-medium transition hover:bg-white/70";
type Tab = "overview" | "orders" | "addresses" | "wishlist" | "outfits" | "preferences" | "settings";

function Field({ label, error, ...props }: { label: string; error?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = `acc-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return <div><label htmlFor={id} className="eyebrow text-ink-muted">{label}</label>
    <input id={id} aria-invalid={Boolean(error)} className={input} {...props} />
    {error && <p role="alert" className="mt-1.5 text-sm text-crimson">{error}</p>}</div>;
}

function AuthPanel() {
  const setUser = useVeluneStore((s) => s.setUser);
  const notify = useVeluneStore((s) => s.notify);
  const [mode, setMode] = useState<"login" | "register" | "forgot" | "reset">("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (mode === "reset") {
      if (form.password.length < 6) { setErrors({ password: "Use at least 6 characters (demo only — never stored)." }); return; }
      await mockAuthService.resetPassword("demo-token");
      setMessage("Password reset simulated. Sign in with any demo password."); setMode("login"); setForm((f) => ({ ...f, password: "" })); return;
    }
    const errs = validateAuth(form, mode); setErrors(errs); if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      if (mode === "forgot") { await mockAuthService.requestPasswordReset(form.email); setMessage("Reset link simulated — use the demo reset form below. No email was sent."); setMode("reset"); }
      else { const user = mode === "register" ? await mockAuthService.register(form.name, form.email) : await mockAuthService.signIn(form.email); setUser(user); notify("Signed in (demo)", `Welcome, ${user.name}. Only name/email are kept on this device.`); }
    } finally { setBusy(false); }
  };
  return (
    <div className="mt-12 grid gap-8 lg:grid-cols-[1fr_1.1fr]">
      <div className="glass-panel rounded-[1.8rem] p-8 sm:p-10">
        <p className="eyebrow text-ink-muted">Demo authentication</p>
        <h2 className="display-title mt-3 text-[36px]">Sign in to <span className="display-italic">VÉLUNE.</span></h2>
        <p className="mt-3 text-sm leading-relaxed text-ink-soft">Simulated sign-in for the frontend demo. Passwords are never stored or sent; only your name and email stay in this browser. Real accounts arrive with Auth.js/FastAPI later.</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <button type="button" className={btn} onClick={async () => { setUser(await mockAuthService.signIn(DEMO_ACCOUNT.email, DEMO_ACCOUNT.name)); notify("Demo account", `Signed in as ${DEMO_ACCOUNT.name}.`); }}>One-click demo account</button>
          <button type="button" className={ghost} onClick={async () => { setUser(await mockAuthService.signInWithGoogle()); notify("Google sign-in (simulated)", "No Google account was contacted."); }}><span aria-hidden className="font-display text-lg">G</span> Continue with Google (demo)</button>
        </div>
        <p className="mt-6 text-[13px] text-ink-muted">Demo account: {DEMO_ACCOUNT.name} · {DEMO_ACCOUNT.email}</p>
      </div>
      <form onSubmit={submit} className="glass-panel rounded-[1.8rem] p-8 sm:p-10" noValidate>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Authentication">
          {(["login", "register", "forgot"] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setErrors({}); }}
              className={`h-10 cursor-pointer rounded-full px-5 text-sm capitalize transition ${mode === m ? "bg-ink text-ivory" : "glass-soft hover:bg-white/70"}`}>{m === "forgot" ? "Forgot password" : m}</button>
          ))}
        </div>
        {message && <p role="status" className="mt-5 rounded-2xl bg-white/60 px-4 py-3 text-sm text-ink-soft">{message}</p>}
        <div className="mt-6 grid gap-5">
          {mode === "register" && <Field label="Full name" autoComplete="name" value={form.name} error={errors.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your name" />}
          {mode !== "reset" && <Field label="Email" type="email" autoComplete="email" value={form.email} error={errors.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" />}
          {mode !== "forgot" && <Field label={mode === "reset" ? "New password (demo)" : "Password (demo, not stored)"} type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} value={form.password} error={errors.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="••••••••" />}
        </div>
        <button type="submit" disabled={busy} className={`${btn} mt-7 w-full sm:w-auto`}>{busy ? "Please wait…" : mode === "login" ? "Sign in (demo)" : mode === "register" ? "Create demo account" : mode === "forgot" ? "Send reset link (simulated)" : "Reset password (simulated)"}</button>
      </form>
    </div>
  );
}

function DemoAccountDashboard() {
  const user = useVeluneStore((s) => s.user);
  const setUser = useVeluneStore((s) => s.setUser);
  const notify = useVeluneStore((s) => s.notify);
  const catalog = useCatalog();
  const demoOrders = useVeluneStore((s) => s.demoOrders);
  const orderStatuses = useVeluneStore((s) => s.orderStatuses);
  const wishlist = useVeluneStore((s) => s.wishlist);
  const savedOutfits = useVeluneStore((s) => s.savedOutfits);
  const removeSavedOutfit = useVeluneStore((s) => s.removeSavedOutfit);
  const addresses = useVeluneStore((s) => s.addresses);
  const saveAddress = useVeluneStore((s) => s.saveAddress);
  const removeAddress = useVeluneStore((s) => s.removeAddress);
  const preferences = useVeluneStore((s) => s.preferences);
  const setPreferences = useVeluneStore((s) => s.setPreferences);
  const updateProfile = useVeluneStore((s) => s.updateProfile);
  const [tab, setTab] = useState<Tab>("overview");
  const [profile, setProfile] = useState({ name: "", email: "" });
  const [addr, setAddr] = useState<Omit<Address, "id">>({ label: "Home", name: "", line: "", city: "", postalCode: "", country: "Pakistan", phone: "" });
  const [addrErrors, setAddrErrors] = useState<Record<string, string>>({});
  const [editingAddr, setEditingAddr] = useState<string | null>(null);
  const orders = useMemo(() => [...demoOrders, ...sampleOrders(catalog)].map((o) => ({ ...o, status: orderStatuses[o.id] ?? o.status })), [demoOrders, catalog, orderStatuses]);
  const wished = wishlist.map((id) => catalog.find((p) => p.id === id)).filter(Boolean);
  if (!user) return <AuthPanel />;
  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "overview", label: "Overview", icon: <User className="size-4" /> },
    { id: "orders", label: "Orders", icon: <Package className="size-4" /> },
    { id: "addresses", label: "Addresses", icon: <MapPin className="size-4" /> },
    { id: "wishlist", label: "Wishlist", icon: <Heart className="size-4" /> },
    { id: "outfits", label: "Saved outfits", icon: <Sparkles className="size-4" /> },
    { id: "preferences", label: "Preferences", icon: <Settings className="size-4" /> },
    { id: "settings", label: "Settings", icon: <Settings className="size-4" /> },
  ];
  const togglePref = (key: "sizes" | "colours" | "occasions", value: string) =>
    setPreferences({ ...preferences, [key]: preferences[key].includes(value) ? preferences[key].filter((v) => v !== value) : [...preferences[key], value] });
  const chip = (active: boolean) => `h-10 cursor-pointer rounded-full px-4 text-sm transition ${active ? "bg-ink text-ivory" : "glass-soft hover:bg-white/70"}`;
  return (
    <div className="mt-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div><p className="eyebrow text-ink-muted">Signed in (demo) · {user.provider === "google-demo" ? "Google simulated" : "Email demo"}</p>
          <h2 className="display-title mt-2 text-[38px]">Welcome, <span className="display-italic">{user.name}.</span></h2>
          <p className="mt-1 text-sm text-ink-muted">{user.email} · stored only on this device</p></div>
        <div className="flex gap-3"><Link href="/admin" className={ghost}>Admin demo</Link>
          <button type="button" className={ghost} onClick={async () => { await mockAuthService.signOut(); setUser(null); notify("Signed out", "Your bag and saved looks stay on this device."); }}><LogOut className="size-4" /> Log out</button></div>
      </div>
      <div className="mt-8 flex gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Dashboard">
        {tabs.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
          className={`inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full px-5 text-sm transition ${tab === t.id ? "bg-ink text-ivory" : "glass-soft hover:bg-white/70"}`}>{t.icon}{t.label}</button>)}
      </div>

      {tab === "overview" && <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {[["Orders", String(orders.length), "/account"], ["Wishlist pieces", String(wished.length), "/wishlist"], ["Saved outfits", String(savedOutfits.length), "/saved-looks"], ["Addresses", String(addresses.length), "/account"]].map(([label, value]) => (
          <div key={label} className="glass-panel rounded-[1.5rem] p-6"><p className="eyebrow text-ink-muted">{label}</p><p className="display-title mt-3 text-[40px]">{value}</p></div>))}
        <div className="glass-panel rounded-[1.5rem] p-6 sm:col-span-2 lg:col-span-4">
          <h3 className="font-display text-[24px]">Latest order</h3>
          {orders[0] ? <p className="mt-2 text-sm text-ink-soft">{orders[0].id} · {orders[0].status} · {money(orders[0].total)} · {new Date(orders[0].placedAt).toLocaleDateString()}</p> : <p className="mt-2 text-sm text-ink-muted">No orders yet.</p>}
          <button type="button" className={`${btn} mt-5`} onClick={() => setTab("orders")}>Track orders</button>
        </div></div>}

      {tab === "orders" && <div className="mt-8 grid gap-5">
        {orders.map((o) => <article key={o.id} className="glass-panel rounded-[1.5rem] p-6 sm:p-7">
          <div className="flex flex-wrap justify-between gap-3"><div><h3 className="font-display text-[24px]">{o.id}</h3>
            <p className="text-sm text-ink-muted">{new Date(o.placedAt).toLocaleDateString()} · {o.city} · {o.paymentMethod} (demo)</p></div>
            <p className="font-display text-[24px]">{money(o.total)}</p></div>
          <ul className="mt-4 space-y-1 text-sm text-ink-soft">{o.items.map((it) => { const p = catalog.find((x) => x.id === it.productId); return p ? <li key={it.variantId}><Link className="underline-offset-4 hover:text-crimson hover:underline" href={`/products/${p.slug}`}>{p.name}</Link> × {it.quantity}</li> : null; })}</ul>
          <ol className="mt-6 grid grid-cols-5 gap-1" aria-label={`Tracking for ${o.id}: ${o.status}`}>
            {ORDER_FLOW.map((step, i) => <li key={step} className="text-center">
              <span className={`mx-auto grid size-8 place-items-center rounded-full text-[12px] ${i <= orderStepIndex(o.status) ? "bg-crimson text-ivory" : "glass-soft text-ink-muted"}`}>{i < orderStepIndex(o.status) ? <CheckCircle2 className="size-4" /> : i + 1}</span>
              <span className="mt-1.5 block text-[11px] capitalize tracking-wide text-ink-soft sm:text-[12px]">{step}</span></li>)}
          </ol></article>)}
      </div>}

      {tab === "addresses" && <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <div className="grid content-start gap-4">
          {addresses.length === 0 && <p className="glass-panel rounded-[1.5rem] p-6 text-sm text-ink-soft">No saved addresses yet. Add one — it stays on this device.</p>}
          {addresses.map((a) => <article key={a.id} className="glass-panel rounded-[1.5rem] p-6">
            <p className="eyebrow text-ink-muted">{a.label}</p><h3 className="mt-2 font-display text-[22px]">{a.name}</h3>
            <p className="mt-1 text-sm text-ink-soft">{a.line}, {a.city} {a.postalCode}, {a.country}{a.phone ? ` · ${a.phone}` : ""}</p>
            <div className="mt-4 flex gap-2"><button type="button" className={ghost} onClick={() => { setAddr(a); setEditingAddr(a.id); }}>Edit</button>
              <button type="button" className={ghost} onClick={() => removeAddress(a.id)}><Trash2 className="size-4" /> Delete</button></div></article>)}
        </div>
        <form className="glass-panel h-fit rounded-[1.5rem] p-6 sm:p-7" noValidate onSubmit={(e) => { e.preventDefault(); const errs = validateAddress(addr); setAddrErrors(errs); if (Object.keys(errs).length) return; saveAddress({ ...addr, id: editingAddr ?? `addr-${Date.now()}` }); setEditingAddr(null); setAddr({ label: "Home", name: "", line: "", city: "", postalCode: "", country: "Pakistan", phone: "" }); notify("Address saved", "Stored locally for this demo."); }}>
          <h3 className="font-display text-[24px]">{editingAddr ? "Edit address" : "Add address"}</h3>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <Field label="Label" value={addr.label} onChange={(e) => setAddr({ ...addr, label: e.target.value })} />
            <Field label="Recipient name" value={addr.name} error={addrErrors.name} onChange={(e) => setAddr({ ...addr, name: e.target.value })} />
            <div className="sm:col-span-2"><Field label="Street address" value={addr.line} error={addrErrors.line} onChange={(e) => setAddr({ ...addr, line: e.target.value })} /></div>
            <Field label="City" value={addr.city} error={addrErrors.city} onChange={(e) => setAddr({ ...addr, city: e.target.value })} />
            <Field label="Postal code" value={addr.postalCode} error={addrErrors.postalCode} onChange={(e) => setAddr({ ...addr, postalCode: e.target.value })} />
            <Field label="Country" value={addr.country} error={addrErrors.country} onChange={(e) => setAddr({ ...addr, country: e.target.value })} />
            <Field label="Phone (optional)" value={addr.phone} onChange={(e) => setAddr({ ...addr, phone: e.target.value })} />
          </div>
          <button type="submit" className={`${btn} mt-6`}>{editingAddr ? "Save changes" : "Save address"}</button>
        </form></div>}

      {tab === "wishlist" && (wished.length ? <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">{wished.map((p) => p && <ProductCard key={p.id} product={p} />)}</div>
        : <p className="glass-panel mt-8 max-w-xl rounded-[1.5rem] p-7 text-sm text-ink-soft">Your wishlist is empty. <Link href="/collections" className="underline underline-offset-4 hover:text-crimson">Browse collections</Link></p>)}

      {tab === "outfits" && <div className="mt-8 grid gap-4 md:grid-cols-2">
        {savedOutfits.length === 0 && <p className="glass-panel rounded-[1.5rem] p-7 text-sm text-ink-soft">No saved AI outfits yet. Create one in the <Link href="/atelier" className="underline underline-offset-4 hover:text-crimson">AI Atelier</Link> or with the <Link href="/stylist" className="underline underline-offset-4 hover:text-crimson">stylist</Link>.</p>}
        {savedOutfits.map((o) => <article key={o.id} className="glass-panel rounded-[1.5rem] p-6">
          <p className="eyebrow text-ink-muted">{o.source} · simulated</p><h3 className="mt-2 font-display text-[24px]">{o.title}</h3>
          <p className="mt-1 text-sm text-ink-soft">{o.productIds.map((id) => catalog.find((p) => p.id === id)?.name).filter(Boolean).join(" · ")}</p>
          <p className="mt-2 text-sm font-medium">{money(o.total)}</p>
          <div className="mt-4 flex gap-2"><Link href="/saved-looks" className={ghost}>Open saved looks</Link>
            <button type="button" className={ghost} onClick={() => removeSavedOutfit(o.id)}><Trash2 className="size-4" /> Remove</button></div></article>)}
      </div>}

      {tab === "preferences" && <div className="glass-panel mt-8 rounded-[1.5rem] p-6 sm:p-8">
        <h3 className="font-display text-[26px]">Fashion preferences</h3>
        <p className="mt-2 text-sm text-ink-soft">Used by the demo recommendation logic on this device.</p>
        {([["sizes", ["XS", "S", "M", "L", "XL"]], ["colours", ["Scarlet", "Midnight", "Plum", "Burgundy", "Black"]], ["occasions", ["Evening", "Work", "Occasion", "Everyday"]]] as const).map(([key, values]) => (
          <div key={key} className="mt-6"><p className="eyebrow text-ink-muted">{key}</p>
            <div className="mt-3 flex flex-wrap gap-2">{values.map((v) => <button key={v} type="button" aria-pressed={preferences[key].includes(v)} className={chip(preferences[key].includes(v))} onClick={() => togglePref(key, v)}>{v}</button>)}</div></div>))}
        <Link href="/for-you" className={`${btn} mt-8`}>See recommendations</Link></div>}

      {tab === "settings" && <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <form className="glass-panel h-fit rounded-[1.5rem] p-6 sm:p-7" onSubmit={(e) => { e.preventDefault(); const name = profile.name.trim() || user.name; const email = profile.email.trim() || user.email; if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { notify("Check email", "Enter a valid email address."); return; } updateProfile(name, email); notify("Profile updated", "Saved locally for this demo."); }}>
          <h3 className="font-display text-[24px]">Profile</h3>
          <div className="mt-5 grid gap-4"><Field label="Name" defaultValue={user.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} />
            <Field label="Email" type="email" defaultValue={user.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} /></div>
          <button type="submit" className={`${btn} mt-6`}>Save profile</button></form>
        <div className="glass-panel h-fit rounded-[1.5rem] p-6 sm:p-7"><h3 className="font-display text-[24px]">Notifications</h3>
          {([["newsletter", "Newsletter & private previews"], ["orderUpdates", "Order updates"]] as const).map(([key, label]) => (
            <label key={key} className="glass-soft mt-4 flex cursor-pointer items-center justify-between gap-4 rounded-2xl px-4 py-3.5 text-sm">{label}
              <input type="checkbox" checked={preferences[key]} onChange={(e) => setPreferences({ ...preferences, [key]: e.target.checked })} className="size-4 accent-[#8f1024]" /></label>))}
          <p className="mt-5 text-[13px] leading-relaxed text-ink-muted">Demo settings only — no emails are sent and no account exists on a server yet.</p></div>
      </div>}
    </div>
  );
}

/**
 * Phase 4: with the store API enabled (local development) this is the real
 * Auth.js/FastAPI account; on the deployed demo it stays the clearly
 * labelled simulated dashboard with no server account.
 */
export default function AccountDashboard({ googleEnabled = false }: { googleEnabled?: boolean }) {
  if (STORE_API_ENABLED) return <RealAccount googleEnabled={googleEnabled} />;
  return <DemoAccountDashboard />;
}
