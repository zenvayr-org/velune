// Export the frontend mock catalog to backend/seed/catalog.json (Phase 2 seed source).
// Run: node --experimental-strip-types scripts/export-catalog.mjs
import { writeFileSync } from "node:fs";
import { mockProducts, mockCollections } from "../lib/mock-data.ts";

const payload = {
  currency: "USD", // lib/format.ts renders "$" with en-US; no PKR anywhere in the UI
  exportedFrom: "lib/mock-data.ts",
  products: mockProducts,
  collections: mockCollections,
};
writeFileSync(new URL("../backend/seed/catalog.json", import.meta.url), JSON.stringify(payload, null, 2) + "\n");
console.log(`exported ${mockProducts.length} products, ${mockCollections.length} collections`);
