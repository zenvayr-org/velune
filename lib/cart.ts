import type { BagItem, DemoOrder, PaymentMethod, Product } from "./types";

/** Step 9 cart/checkout logic (pure, demo). No real money moves. */

export const DISCOUNT_CODES: Record<string, number> = { VELUNE10: 0.1, ATELIER15: 0.15 };
export const FREE_SHIPPING_THRESHOLD = 400;

export type ShippingMethod = "standard" | "express";
export const SHIPPING_RATES: Record<ShippingMethod, number> = { standard: 18, express: 42 };

export interface CartTotals {
  subtotal: number; discount: number; shipping: number; total: number;
  discountRate: number; freeShipping: boolean;
}

export function cartSubtotal(bag: BagItem[], products: Product[]): number {
  const byId = new Map(products.map((p) => [p.id, p]));
  return bag.reduce((sum, item) => sum + (byId.get(item.productId)?.price ?? 0) * item.quantity, 0);
}

export interface CartOptions { discountRate?: number; freeShippingThreshold?: number; rates?: Record<ShippingMethod, number>; }
export function cartTotals(
  bag: BagItem[], products: Product[],
  discountCode = "", shippingMethod: ShippingMethod = "standard", options: CartOptions = {},
): CartTotals {
  const subtotal = cartSubtotal(bag, products);
  const discountRate = options.discountRate ?? DISCOUNT_CODES[discountCode.trim().toUpperCase()] ?? 0;
  const discount = Math.round(subtotal * discountRate);
  const freeShipping = subtotal - discount >= (options.freeShippingThreshold ?? FREE_SHIPPING_THRESHOLD) || subtotal === 0;
  const shipping = freeShipping ? 0 : (options.rates ?? SHIPPING_RATES)[shippingMethod];
  return { subtotal, discount, shipping, total: subtotal - discount + shipping, discountRate, freeShipping };
}

export const isValidDiscount = (code: string) =>
  code.trim().toUpperCase() in DISCOUNT_CODES;

export interface CheckoutForm {
  name: string; email: string; phone: string; address: string;
  city: string; postalCode: string; country: string;
  paymentMethod: PaymentMethod; simulateDecline: boolean;
}

export function validateCheckout(form: CheckoutForm): Record<string, string> {
  const errors: Record<string, string> = {};
  if (form.name.trim().length < 3) errors.name = "Enter your full name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errors.email = "Enter a valid email address.";
  if (form.phone.replace(/\D/g, "").length < 10) errors.phone = "Enter a valid phone number (needed for Easypaisa/JazzCash/COD demo).";
  if (form.address.trim().length < 8) errors.address = "Enter your street address.";
  if (form.city.trim().length < 2) errors.city = "Enter your city.";
  if (form.postalCode.trim().length < 3) errors.postalCode = "Enter a postal code.";
  if (form.country.trim().length < 2) errors.country = "Enter your country.";
  return errors;
}

export function createDemoOrder(
  bag: BagItem[], totals: CartTotals, form: CheckoutForm,
  shippingMethod: ShippingMethod, now = new Date(),
): DemoOrder {
  const stamp = now.getTime().toString(36).toUpperCase().slice(-6);
  return {
    id: `VL-${stamp}`,
    status: "placed",
    items: bag.map((i) => ({ ...i })),
    subtotal: totals.subtotal,
    discount: totals.discount,
    shipping: totals.shipping,
    total: totals.total,
    paymentMethod: form.paymentMethod,
    shippingMethod,
    customerName: form.name.trim(),
    email: form.email.trim(),
    city: form.city.trim(),
    placedAt: now.toISOString(),
  };
}
