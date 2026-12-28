import type { BagItem, Collection, Look, Order, Product, User } from "../types";

/**
 * Typed service contracts for the future FastAPI + Gemini backend.
 * The frontend phase implements these with local mock data only —
 * no network calls, no API keys.
 */

export interface CatalogFilters {
  category?: string;
  gender?: string;
  minPrice?: number;
  maxPrice?: number;
  size?: string;
  color?: string;
  fabric?: string;
  occasion?: string;
  inStockOnly?: boolean;
  sort?: "featured" | "price-asc" | "price-desc" | "rating" | "newest";
  query?: string;
}

export interface CatalogApi {
  listProducts(filters?: CatalogFilters): Promise<Product[]>;
  getProduct(slug: string): Promise<Product | null>;
  listCollections(): Promise<Collection[]>;
  listLooks(): Promise<Look[]>;
}

export interface StylistMessage {
  role: "user" | "assistant";
  text: string;
  productIds?: string[];
}

export interface StylistApi {
  /** Future: Gemini-backed stylist via FastAPI. Mock: keyword matching. */
  reply(history: StylistMessage[], request: string): Promise<StylistMessage>;
  matchLook(request: string): Promise<Look | null>;
}

export interface SearchApi {
  /** Future: SigLIP 2 / MiniLM embeddings + pgvector via FastAPI. */
  semanticSearch(query: string): Promise<Product[]>;
  visualSearch(image: File): Promise<Product[]>;
}

export interface RecommendationApi {
  forUser(productIdsViewed: string[]): Promise<Product[]>;
  completeTheLook(productId: string): Promise<Product[]>;
  similar(productId: string): Promise<Product[]>;
}

export interface CheckoutApi {
  /** Demo only in the frontend phase; never collects real card credentials. */
  placeOrder(items: BagItem[], method: string): Promise<Order>;
}

export interface AuthApi {
  currentUser(): Promise<User | null>;
  signIn(email: string, password: string): Promise<User>;
  signOut(): Promise<void>;
}
