"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn, signOut, useSession } from "next-auth/react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, Heart, LogOut, MapPin, Package, Settings, Sparkles, Trash2, User } from "lucide-react";
import ProductCard from "@/components/ui/ProductCard";
import { ORDER_FLOW, orderStepIndex, validateAddress, validateAuth, type Address } from "@/lib/account";
import { money } from "@/lib/format";
import { useCatalog } from "@/lib/useCatalog";
import { safeCallbackUrl } from "@/lib/auth-redirect";
import { clearServerState, syncCartFromServer } from "@/lib/api/server-state";
import {
  StoreApiError, accountApi, customerApi,
  type ApiAddress, type ApiOrder, type ApiProfile,
  type SavedLookRevalidation,
} from "@/lib/api/store-client";
import { useVeluneStore } from "@/store/useVeluneStore";

/**
 * Phase 4 real account: Auth.js session + FastAPI customer APIs.
 * Rendered only when NEXT_PUBLIC_STORE_API_ENABLED=1 (local development);
 * the deployed demo keeps the labelled simulated dashboard.
 */
const input = "glass-soft mt-2 h-12 w-full rounded-2xl px-4 text-[15px] outline-none placeholder:text-ink-muted/60";
const btn = "inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson disabled:opacity-50";
const ghost = "glass-soft inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full px-5 text-sm font-medium transition hover:bg-white/70";
type Tab = "overview" | "orders" | "addresses" | "wishlist" | "outfits" | "preferences" | "settings";

function Field({ label, error, ...props }: { label: string; error?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = `real-acc-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return <div><label htmlFor={id} className="eyebrow text-ink-muted">{label}</label>
    <input id={id} aria-invalid={Boolean(error)} className={input} {...props} />
    {error && <p role="alert" className="mt-1.5 text-sm text-crimson">{error}</p>}</div>;
}

const toAddress = (a: ApiAddress): Address => ({
  id: a.id, label: a.label, name: a.recipient_name, line: a.line1,
  city: a.city, postalCode: a.postal_code, country: a.country,
  phone: a.phone ?? "",
});
const fromAddress = (a: Omit<Address, "id">): Omit<ApiAddress, "id"> => ({
  label: a.label || "Home", recipient_name: a.name, line1: a.line,
  line2: null, city: a.city, postal_code: a.postalCode, country: a.country,
  phone: a.phone || null, is_default: false,
});

function RealAuthPanel({ googleEnabled }: { googleEnabled: boolean }) {
  const notify = useVeluneStore((s) => s.notify);
  const router = useRouter();
  const returnTo = typeof window === "undefined" ? "/account"
    : safeCallbackUrl(new URLSearchParams(window.location.search)
        .get("callbackUrl")
        ?? new URLSearchParams(window.location.search).get("next"));
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const error = new URLSearchParams(window.location.search).get("error");
    if (!error) return;
    queueMicrotask(() => {
    if (error === "google_link_required") {
      setMessage("An account with that email already exists. Sign in with your password first — Google is never auto-linked by email match.");
    } else if (error === "google_email_unverified") {
      setMessage("Your Google email is not verified, so Google sign-in was refused.");
    } else if (error === "AccessDenied" || error === "access_denied") {
      // User cancelled at Google: no account was created or linked.
      setMessage("Google sign-in was cancelled. You can try again, or sign in with your email and password below.");
    } else if (error === "Configuration") {
      setMessage("Google sign-in is not configured in this environment; email sign-in below is fully functional.");
    } else {
      setMessage("Sign-in could not be completed. Please try again.");
    }
    });
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateAuth(form, mode, true);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setMessage("");
    try {
      if (mode === "register") {
        const res = await accountApi.register(form.name, form.email, form.password);
        setMessage(`${res.message} Check your inbox (development mail capture) for the verification link, then sign in.`);
        setMode("login");
        setForm((f) => ({ ...f, password: "" }));
      } else if (mode === "forgot") {
        const res = await accountApi.forgotPassword(form.email);
        setMessage(res.message);
      } else {
        const result = await signIn("credentials", {
          email: form.email, password: form.password, redirect: false,
        });
        if (result?.error) {
          setMessage(result.error.includes("email_not_verified")
            ? "Verify your email before signing in — use Resend verification below."
            : result.error.includes("account_disabled")
              ? "This account is disabled."
              : "Email or password is incorrect.");
        } else {
          notify("Signed in", "Welcome back to VÉLUNE.");
          if (returnTo !== "/account") router.push(returnTo);
        }
      }
    } catch (err) {
      setMessage(err instanceof StoreApiError ? err.message
        : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-12 grid gap-8 lg:grid-cols-[1fr_1.1fr]">
      <div className="glass-panel rounded-[1.8rem] p-8 sm:p-10">
        <p className="eyebrow text-ink-muted">Account</p>
        <h2 className="display-title mt-3 text-[36px]">Sign in to <span className="display-italic">VÉLUNE.</span></h2>
        <p className="mt-3 text-sm leading-relaxed text-ink-soft">
          Real development account (Auth.js + FastAPI). Passwords are verified
          server-side with Argon2id and never stored in this browser.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <button type="button" className={ghost} disabled={!googleEnabled}
            onClick={() => void signIn("google", { callbackUrl: returnTo })}>
            <span aria-hidden className="font-display text-lg">G</span>
            {googleEnabled ? "Continue with Google" : "Google sign-in pending configuration"}
          </button>
          <button type="button" className={ghost} disabled={busy || !form.email}
            onClick={async () => {
              try {
                const res = await accountApi.resendVerification(form.email);
                setMessage(res.message);
              } catch (err) {
                setMessage(err instanceof StoreApiError ? err.message : "Could not resend.");
              }
            }}>
            Resend verification
          </button>
        </div>
        {!googleEnabled && (
          <p className="mt-4 text-[13px] text-ink-muted">
            Google OAuth credentials are not configured in this environment;
            email sign-in is fully functional.
          </p>
        )}
      </div>
      <form onSubmit={submit} className="glass-panel rounded-[1.8rem] p-8 sm:p-10" noValidate>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Authentication">
          {([["login", "Login"], ["register", "Register"], ["forgot", "Forgot password"]] as const).map(([m, label]) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m}
              onClick={() => { setMode(m); setErrors({}); }}
              className={`h-10 cursor-pointer rounded-full px-5 text-sm transition ${mode === m ? "bg-ink text-ivory" : "glass-soft hover:bg-white/70"}`}>{label}</button>
          ))}
        </div>
        {message && <p role="status" className="mt-5 rounded-2xl bg-white/60 px-4 py-3 text-sm text-ink-soft">{message}</p>}
        <div className="mt-6 grid gap-5">
          {mode === "register" && <Field label="Full name" autoComplete="name" value={form.name} error={errors.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your name" />}
          <Field label="Email" type="email" autoComplete="email" value={form.email} error={errors.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" />
          {mode !== "forgot" && <Field label="Password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} value={form.password} error={errors.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="••••••••••" />}
        </div>
        <button type="submit" disabled={busy} className={`${btn} mt-7 w-full sm:w-auto`}>
          {busy ? "Please wait…" : mode === "login" ? "Sign in" : mode === "register" ? "Create account" : "Send reset link"}
        </button>
      </form>
    </div>
  );
}

export default function RealAccount({ googleEnabled }: { googleEnabled: boolean }) {
  const { data: session, status } = useSession();
  const router = useRouter();
  const catalog = useCatalog();
  const notify = useVeluneStore((s) => s.notify);
  const wishlist = useVeluneStore((s) => s.wishlist);
  const preferences = useVeluneStore((s) => s.preferences);
  const setPreferences = useVeluneStore((s) => s.setPreferences);
  const [tab, setTab] = useState<Tab>("overview");
  const [profile, setProfile] = useState<ApiProfile | null>(null);
  const [orders, setOrders] = useState<ApiOrder[]>([]);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [savedLooks, setSavedLooks] = useState<{ id: string; title: string; source: string; total: number; productIds: string[] }[]>([]);
  const [loadError, setLoadError] = useState("");
  const [addr, setAddr] = useState<Omit<Address, "id">>({ label: "Home", name: "", line: "", city: "", postalCode: "", country: "Pakistan", phone: "" });
  const [addrErrors, setAddrErrors] = useState<Record<string, string>>({});
  const [editingAddr, setEditingAddr] = useState<string | null>(null);
  const [profileName, setProfileName] = useState("");
  const [revalidations, setRevalidations] =
    useState<Record<string, SavedLookRevalidation>>({});
  const [outfitBusy, setOutfitBusy] = useState("");
  const [passwords, setPasswords] = useState({ current: "", next: "" });

  const load = useCallback(async () => {
    try {
      const [p, o, a, w, looks, prefs] = await Promise.all([
        customerApi.profile(), customerApi.orders(), customerApi.addresses(),
        customerApi.wishlist(), customerApi.savedLooks(), customerApi.preferences(),
      ]);
      setProfile(p);
      setProfileName(p.display_name);
      setOrders(o.items);
      setAddresses(a.map(toAddress));
      useVeluneStore.setState({ wishlist: w.map((x) => x.slug) });
      setSavedLooks(looks.map((l) => ({
        id: l.id, title: l.title, source: l.source,
        total: (l.total_minor_snapshot ?? 0) / 100,
        productIds: l.items.map((i) => i.product_slug),
      })));
      setPreferences({ sizes: prefs.sizes, colours: prefs.colours,
        occasions: prefs.occasions, newsletter: prefs.newsletter,
        orderUpdates: prefs.order_updates });
      setLoadError("");
    } catch (err) {
      setLoadError(err instanceof StoreApiError ? err.message
        : "Could not load your account.");
    }
  }, [setPreferences]);

  useEffect(() => {
    if (status !== "authenticated") return;
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [status, load]);

  if (status === "loading") {
    return <p role="status" className="glass-panel mt-12 rounded-[1.5rem] p-7 text-sm text-ink-soft">Loading your account…</p>;
  }
  if (status !== "authenticated" || !session?.user) {
    return <RealAuthPanel googleEnabled={googleEnabled} />;
  }

  const isAdmin = (profile?.roles ?? session.user.roles ?? []).includes("admin");
  const wished = wishlist.map((id) => catalog.find((p) => p.id === id)).filter(Boolean);
  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "overview", label: "Overview", icon: <User className="size-4" /> },
    { id: "orders", label: "Orders", icon: <Package className="size-4" /> },
    { id: "addresses", label: "Addresses", icon: <MapPin className="size-4" /> },
    { id: "wishlist", label: "Wishlist", icon: <Heart className="size-4" /> },
    { id: "outfits", label: "Saved outfits", icon: <Sparkles className="size-4" /> },
    { id: "preferences", label: "Preferences", icon: <Settings className="size-4" /> },
    { id: "settings", label: "Settings", icon: <Settings className="size-4" /> },
  ];
  const togglePref = (key: "sizes" | "colours" | "occasions", value: string) => {
    const next = { ...preferences,
      [key]: preferences[key].includes(value)
        ? preferences[key].filter((v) => v !== value)
        : [...preferences[key], value] };
    setPreferences(next);
    void customerApi.putPreferences({ sizes: next.sizes, colours: next.colours,
      occasions: next.occasions, newsletter: next.newsletter,
      order_updates: next.orderUpdates }).catch(() =>
      notify("Preferences not saved", "The store API could not be reached."));
  };
  const chip = (active: boolean) => `h-10 cursor-pointer rounded-full px-4 text-sm transition ${active ? "bg-ink text-ivory" : "glass-soft hover:bg-white/70"}`;

  const logout = async () => {
    try { await customerApi.logout(); } catch { /* Auth.js signOut also revokes */ }
    await signOut({ redirect: false });
    clearServerState();
    setProfile(null); setOrders([]); setAddresses([]); setSavedLooks([]);
    notify("Signed out", "Your session has been revoked.");
    router.refresh();
  };

  return (
    <div className="mt-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="eyebrow text-ink-muted">Signed in · {session.user.provider === "google" ? "Google" : "Email"}{isAdmin ? " · Admin" : ""}</p>
          <h2 className="display-title mt-2 text-[38px]">Welcome, <span className="display-italic">{profile?.display_name ?? session.user.name}.</span></h2>
          <p className="mt-1 text-sm text-ink-muted">{profile?.email ?? session.user.email}</p>
        </div>
        <div className="flex gap-3">
          {isAdmin && <Link href="/admin" className={ghost}>Admin</Link>}
          <button type="button" className={ghost} onClick={() => void logout()}>
            <LogOut className="size-4" /> Log out
          </button>
        </div>
      </div>
      {loadError && <p role="alert" className="mt-6 rounded-2xl bg-crimson/10 px-5 py-3 text-sm text-crimson">{loadError}</p>}
      <div className="mt-8 flex gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Dashboard">
        {tabs.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
          className={`inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full px-5 text-sm transition ${tab === t.id ? "bg-ink text-ivory" : "glass-soft hover:bg-white/70"}`}>{t.icon}{t.label}</button>)}
      </div>

      {tab === "overview" && <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {[["Orders", String(orders.length)], ["Wishlist pieces", String(wished.length)],
          ["Saved outfits", String(savedLooks.length)], ["Addresses", String(addresses.length)]].map(([label, value]) => (
          <div key={label} className="glass-panel rounded-[1.5rem] p-6"><p className="eyebrow text-ink-muted">{label}</p><p className="display-title mt-3 text-[40px]">{value}</p></div>))}
        <div className="glass-panel rounded-[1.5rem] p-6 sm:col-span-2 lg:col-span-4">
          <h3 className="font-display text-[24px]">Latest order</h3>
          {orders[0] ? <p className="mt-2 text-sm text-ink-soft">{orders[0].order_number} · {orders[0].status} · {money(orders[0].total_minor / 100)} · {new Date(orders[0].placed_at).toLocaleDateString()}</p>
            : <p className="mt-2 text-sm text-ink-muted">No orders yet.</p>}
          <button type="button" className={`${btn} mt-5`} onClick={() => setTab("orders")}>Track orders</button>
        </div></div>}

      {tab === "orders" && <div className="mt-8 grid gap-5">
        {orders.length === 0 && <p className="glass-panel rounded-[1.5rem] p-7 text-sm text-ink-soft">No orders yet.</p>}
        {orders.map((o) => <article key={o.id} className="glass-panel rounded-[1.5rem] p-6 sm:p-7">
          <div className="flex flex-wrap justify-between gap-3"><div><h3 className="font-display text-[24px]">{o.order_number}</h3>
            <p className="text-sm text-ink-muted">{new Date(o.placed_at).toLocaleDateString()} · {o.address?.city ?? ""} · {o.payment?.method ?? ""} (simulated payment)</p></div>
            <p className="font-display text-[24px]">{money(o.total_minor / 100)}</p></div>
          <ul className="mt-4 space-y-1 text-sm text-ink-soft">{o.items.map((it) => (
            <li key={it.sku}><Link className="underline-offset-4 hover:text-crimson hover:underline" href={`/products/${it.product_slug}`}>{it.product_name}</Link> · {it.color} · {it.size} × {it.quantity}</li>))}</ul>
          <ol className="mt-6 grid grid-cols-5 gap-1" aria-label={`Tracking for ${o.order_number}: ${o.status}`}>
            {ORDER_FLOW.map((step, i) => <li key={step} className="text-center">
              <span className={`mx-auto grid size-8 place-items-center rounded-full text-[12px] ${o.status !== "cancelled" && i <= orderStepIndex(o.status as never) ? "bg-crimson text-ivory" : "glass-soft text-ink-muted"}`}>{o.status !== "cancelled" && i < orderStepIndex(o.status as never) ? <CheckCircle2 className="size-4" /> : i + 1}</span>
              <span className="mt-1.5 block text-[11px] capitalize tracking-wide text-ink-soft sm:text-[12px]">{step}</span></li>)}
          </ol>
          <p className="mt-3 text-sm text-ink-soft">
            Fulfilment: {o.status} · Payment: {o.payment?.method ?? "—"}
            ({o.payment?.status ?? "—"}, simulated
            {o.payment?.method === "cod" && o.payment?.status === "pending"
              ? "; unpaid until delivery" : ""})
            {(o.tax_minor ?? 0) > 0 ? ` · Tax ${money((o.tax_minor ?? 0) / 100)}` : ""}
          </p>
          {(o.tracking?.length ?? 0) > 0 && (
            <ol className="mt-3 space-y-1 text-sm text-ink-soft" aria-label={`Timeline for ${o.order_number}`}>
              {o.tracking!.map((step, i) => (
                <li key={i} className="flex justify-between gap-4">
                  <span className="capitalize">{step.to_status}{step.note ? ` — ${step.note}` : ""}</span>
                  <span>{new Date(step.at).toLocaleString()}</span>
                </li>))}
            </ol>)}
          {o.shipment?.tracking_number && (
            <p className="mt-2 text-sm text-ink-soft">
              Simulated shipment {o.shipment.tracking_number} — no parcel was dispatched.
            </p>)}
          {o.status === "cancelled" && <p className="mt-3 text-sm text-crimson">Cancelled</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={ghost}
              onClick={() => void customerApi.getOrder(o.id)
                .then((fresh) => setOrders((list) =>
                  list.map((x) => x.id === fresh.id ? fresh : x)))
                .catch((err) => notify("Refresh failed",
                  err instanceof Error ? err.message : "Try again."))}>
              Refresh status
            </button>
            {["placed", "confirmed", "processing"].includes(o.status) && (
              <button type="button" className={ghost}
                onClick={() => void customerApi.cancelOrder(o.id)
                  .then((cancelled) => {
                    setOrders((list) => list.map(
                      (x) => x.id === cancelled.id ? cancelled : x));
                    notify("Order cancelled", cancelled.order_number);
                  })
                  .catch((err) => notify("Cancel failed",
                    err instanceof Error ? err.message : "Try again."))}>
                Cancel order
              </button>)}
          </div>
        </article>)}
      </div>}

      {tab === "addresses" && <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <div className="grid content-start gap-4">
          {addresses.length === 0 && <p className="glass-panel rounded-[1.5rem] p-6 text-sm text-ink-soft">No saved addresses yet.</p>}
          {addresses.map((a) => <article key={a.id} className="glass-panel rounded-[1.5rem] p-6">
            <p className="eyebrow text-ink-muted">{a.label}</p><h3 className="mt-2 font-display text-[22px]">{a.name}</h3>
            <p className="mt-1 text-sm text-ink-soft">{a.line}, {a.city} {a.postalCode}, {a.country}{a.phone ? ` · ${a.phone}` : ""}</p>
            <div className="mt-4 flex gap-2"><button type="button" className={ghost} onClick={() => { setAddr(a); setEditingAddr(a.id); }}>Edit</button>
              <button type="button" className={ghost} onClick={async () => { await customerApi.deleteAddress(a.id); await load(); }}><Trash2 className="size-4" /> Delete</button></div></article>)}
        </div>
        <form className="glass-panel h-fit rounded-[1.5rem] p-6 sm:p-7" noValidate onSubmit={async (e) => {
          e.preventDefault();
          const errs = validateAddress(addr);
          setAddrErrors(errs);
          if (Object.keys(errs).length) return;
          if (editingAddr) await customerApi.updateAddress(editingAddr, fromAddress(addr));
          else await customerApi.createAddress(fromAddress(addr));
          setEditingAddr(null);
          setAddr({ label: "Home", name: "", line: "", city: "", postalCode: "", country: "Pakistan", phone: "" });
          await load();
          notify("Address saved", "Saved to your account.");
        }}>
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

      {tab === "wishlist" && (wished.length
        ? <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">{wished.map((p) => p && <ProductCard key={p.id} product={p} />)}</div>
        : <p className="glass-panel mt-8 max-w-xl rounded-[1.5rem] p-7 text-sm text-ink-soft">Your wishlist is empty. <Link href="/collections" className="underline underline-offset-4 hover:text-crimson">Browse collections</Link></p>)}

      {tab === "outfits" && <div className="mt-8 grid gap-4 md:grid-cols-2">
        {savedLooks.length === 0 && <p className="glass-panel rounded-[1.5rem] p-7 text-sm text-ink-soft">No saved outfits on your account yet.</p>}
        {savedLooks.map((o) => <article key={o.id} className="glass-panel rounded-[1.5rem] p-6">
          <p className="eyebrow text-ink-muted">{o.source}</p><h3 className="mt-2 font-display text-[24px]">{o.title}</h3>
          <p className="mt-1 text-sm text-ink-soft">{o.productIds.map((id) => catalog.find((p) => p.id === id)?.name ?? id).join(" · ")}</p>
          <p className="mt-2 text-sm font-medium">{money(o.total)}</p>
          {revalidations[o.id] && (
            <div className="mt-3 rounded-2xl bg-white/60 px-4 py-3 text-sm text-ink-soft" role="status">
              {revalidations[o.id].partial
                ? "Some pieces are unavailable now:"
                : `All pieces available · ${money(revalidations[o.id].total_minor / 100)} at today's prices.`}
              <ul className="mt-1.5 space-y-1">
                {revalidations[o.id].items.map((i) => (
                  <li key={i.sku}>
                    {i.product_slug} · {i.color} · {i.size} — {i.available
                      ? money(i.unit_price_minor / 100)
                      : `unavailable (${i.reason ?? "out of stock"})`}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={ghost} disabled={outfitBusy === o.id}
              onClick={async () => {
                setOutfitBusy(o.id);
                try {
                  const check = await customerApi.revalidateSavedLook(o.id);
                  setRevalidations((r) => ({ ...r, [o.id]: check }));
                  if (!check.partial) {
                    const added = await customerApi.addSavedLookToCart(o.id, false);
                    syncCartFromServer(added.cart);
                    notify("Outfit added to bag", money(check.total_minor / 100));
                  }
                } catch (err) {
                  notify("Outfit not added", err instanceof StoreApiError
                    ? err.message : "Please try again.");
                } finally { setOutfitBusy(""); }
              }}>
              <Package className="size-4" /> Add outfit to bag
            </button>
            {revalidations[o.id]?.partial && (
              <button type="button" className={btn} disabled={outfitBusy === o.id}
                onClick={async () => {
                  setOutfitBusy(o.id);
                  try {
                    const added = await customerApi.addSavedLookToCart(o.id, true);
                    syncCartFromServer(added.cart);
                    notify("Available pieces added",
                      `Skipped: ${added.skipped.join(", ") || "none"}`);
                  } catch (err) {
                    notify("Outfit not added", err instanceof StoreApiError
                      ? err.message : "Please try again.");
                  } finally { setOutfitBusy(""); }
                }}>
                Add available pieces only
              </button>
            )}
            <button type="button" className={ghost} onClick={async () => { await customerApi.deleteSavedLook(o.id); await load(); }}>
              <Trash2 className="size-4" /> Remove</button>
          </div></article>)}
      </div>}

      {tab === "preferences" && <div className="glass-panel mt-8 rounded-[1.5rem] p-6 sm:p-8">
        <h3 className="font-display text-[26px]">Fashion preferences</h3>
        <p className="mt-2 text-sm text-ink-soft">Saved to your account and used for recommendations.</p>
        {([["sizes", ["XS", "S", "M", "L", "XL"]], ["colours", ["Scarlet", "Midnight", "Plum", "Burgundy", "Black"]], ["occasions", ["Evening", "Work", "Occasion", "Everyday"]]] as const).map(([key, values]) => (
          <div key={key} className="mt-6"><p className="eyebrow text-ink-muted">{key}</p>
            <div className="mt-3 flex flex-wrap gap-2">{values.map((v) => <button key={v} type="button" aria-pressed={preferences[key].includes(v)} className={chip(preferences[key].includes(v))} onClick={() => togglePref(key, v)}>{v}</button>)}</div></div>))}
        <Link href="/for-you" className={`${btn} mt-8`}>See recommendations</Link></div>}

      {tab === "settings" && <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <form className="glass-panel h-fit rounded-[1.5rem] p-6 sm:p-7" onSubmit={async (e) => {
          e.preventDefault();
          const updated = await customerApi.updateProfile(profileName);
          setProfile(updated);
          notify("Profile updated", "Saved to your account.");
        }}>
          <h3 className="font-display text-[24px]">Profile</h3>
          <div className="mt-5 grid gap-4">
            <Field label="Name" value={profileName} onChange={(e) => setProfileName(e.target.value)} />
            <Field label="Email" type="email" value={profile?.email ?? ""} readOnly />
          </div>
          <button type="submit" className={`${btn} mt-6`}>Save profile</button>
        </form>
        <form className="glass-panel h-fit rounded-[1.5rem] p-6 sm:p-7" onSubmit={async (e) => {
          e.preventDefault();
          try {
            await customerApi.changePassword(passwords.current, passwords.next);
            notify("Password changed", "Sign in again with your new password.");
            await signOut({ redirect: false });
            clearServerState();
            router.refresh();
          } catch (err) {
            notify("Password not changed",
              err instanceof StoreApiError ? err.message : "Please try again.");
          }
        }}>
          <h3 className="font-display text-[24px]">Change password</h3>
          <div className="mt-5 grid gap-4">
            <Field label="Current password" type="password" autoComplete="current-password" value={passwords.current} onChange={(e) => setPasswords({ ...passwords, current: e.target.value })} />
            <Field label="New password" type="password" autoComplete="new-password" value={passwords.next} onChange={(e) => setPasswords({ ...passwords, next: e.target.value })} />
          </div>
          <button type="submit" className={`${btn} mt-6`}>Change password</button>
          <p className="mt-4 text-[13px] text-ink-muted">Changing your password signs out every device.</p>
        </form>
      </div>}
    </div>
  );
}
