/**
 * Core VÉLUNE domain types. Frontend phase runs on mock data implementing
 * these shapes; later FastAPI/Gemini services return the same contracts.
 */

export type Gender = "women" | "men" | "unisex";

export interface ProductImage {
  /** Public path or remote URL. */
  src: string;
  alt: string;
  /**
   * Optional CSS background crop (used while catalog photography is cropped
   * from the supplied reference artwork).
   */
  crop?: { size: string; position: string };
  /** Optional CSS filter for mock colourways of the same artwork. */
  filter?: string;
  /** True when the image already shows its real colour (no colourway filter). */
  exactColour?: boolean;
  /** Optional CSS background-position focal point for cover crops. */
  position?: string;
}

export interface ProductVariant {
  id: string;
  size: string;
  color: string;
  colorHex: string;
  stock: number;
  /** Variant price in dollars when the API prices variants individually. */
  price?: number;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  price: number;
  compareAtPrice?: number;
  category: string;
  gender: Gender;
  collection: string;
  description: string;
  fabric: string;
  occasion: string[];
  images: ProductImage[];
  variants: ProductVariant[];
  rating: number;
  reviewCount: number;
  isNew?: boolean;
  isTrending?: boolean;
  /** ISO date the piece joined the catalog (drives "newest" sorting). */
  createdAt?: string;
}

export interface Collection {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  image: ProductImage;
}

/** A preset styling colorway for the AI Atelier (Step 5). */
export interface Look {
  id: string;
  name: string;
  swatch: string;
  prompt: string;
  productIds: string[];
}

/** An outfit saved from the AI Atelier / stylist (Step 6, persisted). */
export interface SavedOutfit {
  id: string;
  title: string;
  productIds: string[];
  /** Stable variant SKUs (API mode); productIds alone cannot be ordered. */
  variantIds?: string[];
  total: number;
  source: "atelier" | "stylist";
  createdAt: string;
}

export interface BagItem {
  productId: string;
  variantId: string;
  quantity: number;
}

export interface User {
  id: string;
  name: string;
  email: string;
}

export type OrderStatus =
  | "placed"
  | "confirmed"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled";

export type PaymentMethod = "easypaisa" | "jazzcash" | "cod" | "card-demo";

export interface Order {
  id: string;
  status: OrderStatus;
  items: BagItem[];
  subtotal: number;
  placedAt: string;
}

/** Simulated checkout order saved locally (Step 9; read by Step 10). */
export interface DemoOrder extends Order {
  discount: number;
  shipping: number;
  total: number;
  paymentMethod: PaymentMethod;
  shippingMethod: "standard" | "express";
  customerName: string;
  email: string;
  city: string;
}
