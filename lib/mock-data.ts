import {
  REFERENCE_IMAGE,
  RUNWAY_PORTRAIT,
  RUNWAY_PORTRAIT_CLOSE,
  RUNWAY_PORTRAIT_LEFT,
  RUNWAY_PORTRAIT_RIGHT,
  RUNWAY_PORTRAIT_TIGHT,
} from "./assets.ts";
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
  // Step 2 homepage additions. Mock colourways reuse the supplied artwork
  // crops with CSS filters until dedicated catalog photography exists (Step 3).
  {
    id: "midnight-blazer",
    slug: "midnight-blazer",
    name: "Midnight blazer",
    price: 255,
    category: "Tailoring",
    gender: "men",
    collection: "Evening Tailoring",
    description: "Deep midnight tailoring with a clean, architectural shoulder.",
    fabric: "Wool blend",
    occasion: ["evening", "business"],
    images: [
      {
        ...referenceCrop("29.7%"),
        alt: "Midnight tailored blazer",
        filter: "hue-rotate(215deg) saturate(0.55) brightness(0.72)",
      },
    ],
    variants: [
      { id: "midnight-blazer-m", size: "M", color: "Midnight", colorHex: "#283353", stock: 10 },
    ],
    rating: 4.8,
    reviewCount: 61,
    isNew: true,
    isTrending: true,
  },
  {
    id: "plum-trousers",
    slug: "plum-trousers",
    name: "Plum wide-leg trousers",
    price: 170,
    category: "Tailoring",
    gender: "women",
    collection: "The Tailoring Edit",
    description: "Fluid wide-leg trousers in a deep plum tone.",
    fabric: "Wool blend",
    occasion: ["gallery", "evening"],
    images: [
      {
        ...referenceCrop("48.4%"),
        alt: "Plum wide-leg trousers",
        filter: "hue-rotate(-38deg) saturate(0.8) brightness(0.82)",
      },
    ],
    variants: [
      { id: "plum-trousers-m", size: "M", color: "Plum", colorHex: "#74204c", stock: 9 },
    ],
    rating: 4.7,
    reviewCount: 43,
    isNew: true,
  },
  {
    id: "scarlet-suit-men",
    slug: "scarlet-suit-men",
    name: "Scarlet runway suit",
    price: 420,
    category: "Suits",
    gender: "men",
    collection: "Runway Icons",
    description: "The signature scarlet suit, cut long and worn with intent.",
    fabric: "Wool blend",
    occasion: ["fashion week", "evening"],
    images: [{ src: RUNWAY_PORTRAIT, alt: "Scarlet suit on the runway" }],
    variants: [
      { id: "scarlet-suit-m", size: "M", color: "Scarlet", colorHex: "#ac1024", stock: 6 },
    ],
    rating: 5.0,
    reviewCount: 38,
    isTrending: true,
  },
  {
    id: "burgundy-editorial-look",
    slug: "burgundy-editorial-look",
    name: "Burgundy editorial look",
    price: 310,
    category: "Editorial",
    gender: "women",
    collection: "The Burgundy Edit",
    description: "A deep burgundy statement look from the editorial series.",
    fabric: "Crepe",
    occasion: ["gallery", "day"],
    images: [
      {
        src: RUNWAY_PORTRAIT_LEFT,
        alt: "Burgundy editorial look on the runway",
        filter: "hue-rotate(-18deg) saturate(0.78) brightness(0.9)",
      },
    ],
    variants: [
      { id: "burgundy-look-m", size: "M", color: "Burgundy", colorHex: "#6e1226", stock: 8 },
    ],
    rating: 4.8,
    reviewCount: 52,
    isNew: true,
  },
  {
    id: "noir-mini-tote",
    slug: "noir-mini-tote",
    name: "Noir mini tote",
    price: 135,
    category: "Accessories",
    gender: "unisex",
    collection: "Evening Tailoring",
    description: "The mini tote in a deeper noir finish.",
    fabric: "Leather",
    occasion: ["evening", "everyday"],
    images: [
      {
        ...referenceCrop("66.38%"),
        alt: "Noir mini tote",
        filter: "brightness(0.82) contrast(1.08)",
      },
    ],
    variants: [
      { id: "noir-tote-os", size: "One size", color: "Noir", colorHex: "#100b0e", stock: 16 },
    ],
    rating: 4.9,
    reviewCount: 88,
    isTrending: true,
  },
  {
    id: "navy-evening-blazer",
    slug: "navy-evening-blazer",
    name: "Navy evening blazer",
    price: 265,
    category: "Tailoring",
    gender: "women",
    collection: "Evening Tailoring",
    description: "A deep navy blazer for after-dark tailoring.",
    fabric: "Wool blend",
    occasion: ["evening", "gallery"],
    images: [
      {
        ...referenceCrop("29.7%"),
        alt: "Navy evening blazer",
        filter: "hue-rotate(215deg) saturate(0.55) brightness(0.72)",
      },
    ],
    variants: [
      { id: "navy-blazer-m", size: "M", color: "Navy", colorHex: "#283353", stock: 7 },
    ],
    rating: 4.7,
    reviewCount: 29,
    isNew: true,
  },
  {
    id: "midnight-suit-men",
    slug: "midnight-suit-men",
    name: "Midnight runway suit",
    price: 440,
    category: "Suits",
    gender: "men",
    collection: "Evening Tailoring",
    description: "Midnight suiting with a mirrored-runway finish.",
    fabric: "Wool blend",
    occasion: ["business", "evening"],
    images: [
      {
        src: RUNWAY_PORTRAIT_CLOSE,
        alt: "Midnight suit on the runway",
        filter: "hue-rotate(215deg) saturate(0.5) brightness(0.7)",
      },
    ],
    variants: [
      { id: "midnight-suit-m", size: "M", color: "Midnight", colorHex: "#283353", stock: 5 },
    ],
    rating: 4.9,
    reviewCount: 47,
    isTrending: true,
  },
  {
    id: "plum-editorial-look",
    slug: "plum-editorial-look",
    name: "Plum editorial look",
    price: 330,
    category: "Editorial",
    gender: "women",
    collection: "Runway Icons",
    description: "Plum tones and sculpted lines from the runway series.",
    fabric: "Crepe",
    occasion: ["fashion week", "evening"],
    images: [
      {
        src: RUNWAY_PORTRAIT_TIGHT,
        alt: "Plum editorial look on the runway",
        filter: "hue-rotate(-38deg) saturate(0.8) brightness(0.85)",
      },
    ],
    variants: [
      { id: "plum-look-m", size: "M", color: "Plum", colorHex: "#74204c", stock: 6 },
    ],
    rating: 4.8,
    reviewCount: 34,
    isNew: true,
    isTrending: true,
  },
];

export const mockCollections: Collection[] = [
  {
    id: "tailoring-edit",
    slug: "tailoring-edit",
    name: "The Tailoring Edit",
    tagline: "Sculpted suits in scarlet, midnight and plum",
    image: { src: RUNWAY_PORTRAIT, alt: "Model in a scarlet suit on a mirrored runway" },
  },
  {
    id: "evening-tailoring",
    slug: "evening-tailoring",
    name: "Evening Tailoring",
    tagline: "Midnight lines for after dark",
    image: {
      src: RUNWAY_PORTRAIT_CLOSE,
      alt: "Midnight evening tailoring, model in frame",
      filter: "hue-rotate(215deg) saturate(0.5) brightness(0.7)",
    },
  },
  {
    id: "burgundy-edit",
    slug: "burgundy-edit",
    name: "The Burgundy Edit",
    tagline: "Burgundy and plum, worn after dark",
    image: {
      src: RUNWAY_PORTRAIT_LEFT,
      alt: "Burgundy tailoring on the runway",
      filter: "hue-rotate(-18deg) saturate(0.78) brightness(0.9)",
    },
  },
  {
    id: "runway-icons",
    slug: "runway-icons",
    name: "Runway Icons",
    tagline: "The looks that opened the show",
    image: {
      src: RUNWAY_PORTRAIT_RIGHT,
      alt: "Runway icon look, model against the metallic ribbon",
      filter: "saturate(1.08) contrast(1.04)",
    },
  },
];

export const newArrivals = mockProducts.filter((p) => p.isNew);
export const trendingProducts = mockProducts.filter((p) => p.isTrending);
export const productById = (id: string) =>
  mockProducts.find((p) => p.id === id);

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
