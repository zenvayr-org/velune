import { mockCollections, mockLooks, mockProducts } from "../mock-data";
import type { CatalogApi, CatalogFilters } from "./interfaces";

/** Local mock implementation of the catalog contract (Step 1 seed data). */
export const mockCatalogApi: CatalogApi = {
  async listProducts(filters: CatalogFilters = {}) {
    let products = [...mockProducts];
    if (filters.category) {
      products = products.filter((p) => p.category === filters.category);
    }
    if (filters.gender) {
      products = products.filter((p) => p.gender === filters.gender);
    }
    if (filters.query) {
      const q = filters.query.toLowerCase();
      products = products.filter((p) =>
        `${p.name} ${p.category} ${p.collection}`.toLowerCase().includes(q),
      );
    }
    if (filters.sort === "price-asc") products.sort((a, b) => a.price - b.price);
    if (filters.sort === "price-desc") products.sort((a, b) => b.price - a.price);
    if (filters.sort === "rating") products.sort((a, b) => b.rating - a.rating);
    return products;
  },
  async getProduct(slug) {
    return mockProducts.find((p) => p.slug === slug) ?? null;
  },
  async listCollections() {
    return mockCollections;
  },
  async listLooks() {
    return mockLooks;
  },
};
