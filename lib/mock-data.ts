import { REFERENCE_IMAGE, RUNWAY_IMAGE } from "./assets.ts";
import type { Collection, Look, Product } from "./types";

/**
 * Mock catalog seed for Step 1. The three Shop-the-Look pieces come from the
 * supplied reference design; Step 3 expands this to the full 30+ product
 * catalog. Product photography is cropped from the reference artwork on Cloudinary
 * until dedicated catalog photos exist.
 */
const referenceCrop = (positionY: string) => ({
  src: REFERENCE_IMAGE,
  crop: { size: "1023.23% auto", position: `80.12% ${positionY}` },
});

export const mockProducts: Product[] = [
  {
    id: "sculpted-blazer",
    slug: "sculpted-blazer",
    name: "Sculpted blazer",
    price: 240,
    category: "Tailoring",
    gender: "women",
    collection: "The Tailoring Edit",
    description:
      "A strong shoulder and a fitted waist give this single-button jacket its shape.",
    fabric: "Wool blend",
    occasion: ["fashion week", "evening", "office"],
    images: [{ ...referenceCrop("29.7%"), alt: "Scarlet sculpted blazer" }],
    variants: [
      { id: "blazer-scarlet-m", size: "M", color: "Scarlet", colorHex: "#ac1024", stock: 12 },
      { id: "blazer-midnight-m", size: "M", color: "Midnight", colorHex: "#283353", stock: 9 },
      { id: "blazer-plum-m", size: "M", color: "Plum", colorHex: "#74204c", stock: 7 },
    ],
    rating: 4.9,
    reviewCount: 128,
    isTrending: true,
  },
  {
    id: "wide-leg-trousers",
    slug: "wide-leg-trousers",
    name: "Wide-leg trousers",
    price: 160,
    category: "Tailoring",
    gender: "women",
    collection: "The Tailoring Edit",
    description:
      "A high waistband and a long, fluid leg. Pair with the matching blazer or wear on its own.",
    fabric: "Wool blend",
    occasion: ["fashion week", "evening", "office"],
    images: [{ ...referenceCrop("48.4%"), alt: "Scarlet wide-leg trousers" }],
    variants: [
      { id: "trousers-scarlet-m", size: "M", color: "Scarlet", colorHex: "#ac1024", stock: 14 },
      { id: "trousers-midnight-m", size: "M", color: "Midnight", colorHex: "#283353", stock: 11 },
      { id: "trousers-plum-m", size: "M", color: "Plum", colorHex: "#74204c", stock: 8 },
    ],
    rating: 4.8,
    reviewCount: 96,
    isTrending: true,
  },
  {
    id: "mini-tote",
    slug: "mini-tote",
    name: "Mini tote",
    price: 120,
    category: "Accessories",
    gender: "women",
    collection: "The Tailoring Edit",
    description:
      "A structured black top-handle bag with a polished gold-tone clasp.",
    fabric: "Leather",
    occasion: ["evening", "gallery", "everyday"],
    images: [{ ...referenceCrop("66.38%"), alt: "Black mini tote" }],
    variants: [
      { id: "tote-black-os", size: "One size", color: "Black", colorHex: "#100b0e", stock: 20 },
    ],
    rating: 4.9,
    reviewCount: 74,
    isNew: true,
  },
];

export const mockCollections: Collection[] = [
  {
    id: "tailoring-edit",
    slug: "tailoring-edit",
    name: "The Tailoring Edit",
    tagline: "Sculpted suits in scarlet, midnight and plum",
    image: { src: RUNWAY_IMAGE, alt: "Model in a scarlet suit on a mirrored runway" },
  },
];

export const mockLooks: Look[] = [
  {
    id: "scarlet",
    name: "Scarlet",
    swatch: "#ac1024",
    prompt: "A bold look for fashion week",
    productIds: ["sculpted-blazer", "wide-leg-trousers", "mini-tote"],
  },
  {
    id: "midnight",
    name: "Midnight",
    swatch: "#283353",
    prompt: "Navy tailoring for the evening",
    productIds: ["sculpted-blazer", "wide-leg-trousers", "mini-tote"],
  },
  {
    id: "plum",
    name: "Plum",
    swatch: "#74204c",
    prompt: "A plum suit for a gallery opening",
    productIds: ["sculpted-blazer", "wide-leg-trousers", "mini-tote"],
  },
];

export const lookTotal = (look: Look): number =>
  look.productIds.reduce((sum, id) => {
    const product = mockProducts.find((p) => p.id === id);
    return sum + (product?.price ?? 0);
  }, 0);
