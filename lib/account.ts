import type { DemoOrder, OrderStatus, Product } from "./types.ts";

/**
 * Step 10 demo authentication + customer dashboard logic (pure, mock).
 * No real passwords are ever stored: sign-in keeps only name/email locally.
 * `AuthService` is the typed seam for Auth.js / FastAPI in the backend phase.
 */

export interface DemoUser { id: string; name: string; email: string; provider: "demo" | "google-demo" | "credentials" | "google"; }
export interface Address { id: string; label: string; name: string; line: string; city: string; postalCode: string; country: string; phone: string; }
export interface Preferences { sizes: string[]; colours: string[]; occasions: string[]; newsletter: boolean; orderUpdates: boolean; }

export const DEMO_ACCOUNT: DemoUser = { id: "demo-user", name: "Ayesha Khan", email: "demo@velune.example", provider: "demo" };
export const DEFAULT_PREFERENCES: Preferences = { sizes: ["M"], colours: ["Scarlet"], occasions: ["Evening"], newsletter: true, orderUpdates: true };

export interface AuthService {
  signIn(email: string, name?: string): Promise<DemoUser>;
  register(name: string, email: string): Promise<DemoUser>;
  signInWithGoogle(): Promise<DemoUser>;
  requestPasswordReset(email: string): Promise<{ sent: boolean }>;
  resetPassword(token: string): Promise<{ ok: boolean }>;
  signOut(): Promise<void>;
}

const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
export function validateAuth(form: { name?: string; email: string; password?: string }, mode: "login" | "register" | "forgot", real = false): Record<string, string> {
  const errors: Record<string, string> = {};
  if (mode === "register" && (form.name ?? "").trim().length < 3) errors.name = "Enter your full name.";
  if (!emailOk(form.email)) errors.email = "Enter a valid email address.";
  if (mode !== "forgot") {
    const password = form.password ?? "";
    if (real && mode === "register") {
      if (password.length < 10 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
        errors.password = "Use at least 10 characters with letters and numbers.";
      }
    } else if (password.length < (real ? 1 : 6)) {
      errors.password = real ? "Enter your password." : "Use at least 6 characters (demo only — never stored).";
    }
  }
  return errors;
}
export const nameFromEmail = (email: string) =>
  email.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim() || "VÉLUNE guest";

export const mockAuthService: AuthService = {
  async signIn(email, name) { return { id: `demo-${email.trim().toLowerCase()}`, name: name?.trim() || nameFromEmail(email), email: email.trim().toLowerCase(), provider: "demo" }; },
  async register(name, email) { return { id: `demo-${email.trim().toLowerCase()}`, name: name.trim(), email: email.trim().toLowerCase(), provider: "demo" }; },
  async signInWithGoogle() { return { ...DEMO_ACCOUNT, provider: "google-demo" }; },
  async requestPasswordReset(email) { return { sent: emailOk(email) }; },
  async resetPassword() { return { ok: true }; },
  async signOut() { /* local only */ },
};

export const ORDER_FLOW: OrderStatus[] = ["placed", "confirmed", "processing", "shipped", "delivered"];
export const orderStepIndex = (status: OrderStatus) => Math.max(0, ORDER_FLOW.indexOf(status));

/** Sample orders so the dashboard/tracking is meaningful before a checkout. */
export function sampleOrders(products: Product[]): DemoOrder[] {
  const pick = (i: number) => products[i % products.length];
  const make = (id: string, status: OrderStatus, idx: number[], daysAgo: number, city: string): DemoOrder => {
    const items = idx.map((i) => { const p = pick(i); return { productId: p.id, variantId: p.variants.find((v) => v.stock > 0)?.id ?? p.variants[0].id, quantity: 1 }; });
    const subtotal = idx.reduce((s, i) => s + pick(i).price, 0);
    return { id, status, items, subtotal, discount: 0, shipping: subtotal >= 400 ? 0 : 18, total: subtotal + (subtotal >= 400 ? 0 : 18), paymentMethod: "cod", shippingMethod: "standard", customerName: DEMO_ACCOUNT.name, email: DEMO_ACCOUNT.email, city, placedAt: new Date(Date.now() - daysAgo * 864e5).toISOString() };
  };
  return [make("VL-DEMO2", "shipped", [0, 2], 3, "Lahore"), make("VL-DEMO1", "delivered", [1], 14, "Karachi")];
}
export const validateAddress = (a: Omit<Address, "id">): Record<string, string> => {
  const e: Record<string, string> = {};
  if (a.name.trim().length < 3) e.name = "Enter the recipient name.";
  if (a.line.trim().length < 8) e.line = "Enter the street address.";
  if (a.city.trim().length < 2) e.city = "Enter the city.";
  if (a.postalCode.trim().length < 3) e.postalCode = "Enter a postal code.";
  if (a.country.trim().length < 2) e.country = "Enter the country.";
  return e;
};
