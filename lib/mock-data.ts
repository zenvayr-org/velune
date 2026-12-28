import {
  COLOURWAY_FILTERS,
  FOOTWEAR_BLACK,
  FOOTWEAR_BURGUNDY,
  FOOTWEAR_MIDNIGHT,
  FOOTWEAR_SCARLET,
  REFERENCE_IMAGE,
  RUNWAY_BAG_CLOSE,
  RUNWAY_BAG_TIGHT,
  RUNWAY_BLAZER_DETAIL,
  RUNWAY_EVENING,
  RUNWAY_HALO,
  RUNWAY_HALO_LEFT,
  RUNWAY_LOWER,
  RUNWAY_RIBBON,
  RUNWAY_SHOE_LEFT,
  RUNWAY_SHOE_RIGHT,
  RUNWAY_SHOES_BOTH,
  RUNWAY_TORSO_DETAIL,
  RUNWAY_TROUSERS_DETAIL,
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


/**
 * Step 3 catalog expansion helpers. The catalog is data-driven so it can
 * grow past 150 products: add a seed row and variants/images are derived.
 * Imagery reuses the supplied runway/reference artwork with honest
 * colourway filters (scarlet/midnight/plum/burgundy/navy/black only).
 */
const COLOR_HEX: Record<string, string> = {
  Scarlet: "#ac1024",
  Midnight: "#283353",
  Plum: "#74204c",
  Burgundy: "#6e1226",
  Navy: "#283353",
  Black: "#100b0e",
  Charcoal: "#3a3138",
};

const IMAGE_SOURCES: Record<
  string,
  { src: string; cropY?: string; exactColour?: boolean }
> = {
  blazer: { src: REFERENCE_IMAGE, cropY: "29.7%" },
  trousers: { src: REFERENCE_IMAGE, cropY: "48.4%" },
  tote: { src: REFERENCE_IMAGE, cropY: "66.38%" },
  portrait: { src: RUNWAY_PORTRAIT },
  close: { src: RUNWAY_PORTRAIT_CLOSE },
  left: { src: RUNWAY_PORTRAIT_LEFT },
  right: { src: RUNWAY_PORTRAIT_RIGHT },
  tight: { src: RUNWAY_PORTRAIT_TIGHT },
  lower: { src: RUNWAY_LOWER },
  halo: { src: RUNWAY_HALO },
  haloLeft: { src: RUNWAY_HALO_LEFT },
  ribbon: { src: RUNWAY_RIBBON },
  // Step 3 polish: face-free garment details (menswear/unisex + variety),
  // tight shoe crops and tight bag crops so products fill the frame.
  torso: { src: RUNWAY_TORSO_DETAIL },
  detail: { src: RUNWAY_BLAZER_DETAIL },
  trousersDetail: { src: RUNWAY_TROUSERS_DETAIL },
  shoeRight: { src: RUNWAY_SHOE_RIGHT },
  shoeLeft: { src: RUNWAY_SHOE_LEFT },
  shoesBoth: { src: RUNWAY_SHOES_BOTH },
  // AI-generated full-shoe product imagery (real colours, no filter);
  // hover alternate reuses the generated image (card hover zoom).
  shoeBlack: { src: FOOTWEAR_BLACK, exactColour: true },
  shoeBurgundy: { src: FOOTWEAR_BURGUNDY, exactColour: true },
  shoeScarlet: { src: FOOTWEAR_SCARLET, exactColour: true },
  shoeMidnight: { src: FOOTWEAR_MIDNIGHT, exactColour: true },
  bagClose: { src: RUNWAY_BAG_CLOSE },
  bagTight: { src: RUNWAY_BAG_TIGHT },
};

const catalogImage = (kind: string, alt: string, color: string) => {
  const source = IMAGE_SOURCES[kind];
  const filter = source.exactColour
    ? undefined
    : COLOURWAY_FILTERS[color.toLowerCase()];
  return source.cropY
    ? { ...referenceCrop(source.cropY), alt, filter }
    : { src: source.src, alt, filter, exactColour: source.exactColour };
};

interface CatalogSeed {
  id: string;
  name: string;
  price: number;
  category: string;
  gender: Product["gender"];
  collection: string;
  fabric: string;
  occasion: string[];
  colors: string[];
  sizes: string[];
  image: string;
  altImage: string;
  stock: number;
  rating: number;
  reviewCount: number;
  createdAt: string;
  description: string;
  isNew?: boolean;
  isTrending?: boolean;
}

const catalogProduct = (seed: CatalogSeed): Product => ({
  id: seed.id,
  slug: seed.id,
  name: seed.name,
  price: seed.price,
  category: seed.category,
  gender: seed.gender,
  collection: seed.collection,
  description: seed.description,
  fabric: seed.fabric,
  occasion: seed.occasion,
  images: [
    catalogImage(seed.image, `${seed.name} — ${seed.colors[0]}`, seed.colors[0]),
    catalogImage(
      seed.altImage,
      `${seed.name} alternate view — ${seed.colors[0]}`,
      seed.colors[0],
    ),
  ],
  variants: seed.colors.flatMap((color) =>
    seed.sizes.map((size, index) => ({
      id: `${seed.id}-${color.toLowerCase()}-${size.toLowerCase().replaceAll(" ", "-")}`,
      size,
      color,
      colorHex: COLOR_HEX[color],
      stock:
        seed.stock === 0
          ? 0
          : Math.max(0, seed.stock - index * 2 - (color === seed.colors[0] ? 0 : 3)),
    })),
  ),
  rating: seed.rating,
  reviewCount: seed.reviewCount,
  isNew: seed.isNew,
  isTrending: seed.isTrending,
  createdAt: seed.createdAt,
});

const APPAREL_SIZES = ["XS", "S", "M", "L", "XL"];
const SHOE_SIZES = ["UK 6", "UK 7", "UK 8", "UK 9", "UK 10"];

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
    images: [{ src: RUNWAY_BLAZER_DETAIL, alt: "Scarlet sculpted blazer" }, { src: RUNWAY_PORTRAIT_CLOSE, alt: "Sculpted blazer alternate view" }],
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
    images: [{ src: RUNWAY_TROUSERS_DETAIL, alt: "Scarlet wide-leg trousers" }, { src: RUNWAY_LOWER, alt: "Wide-leg trousers alternate view" }],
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
    images: [{ src: RUNWAY_BAG_CLOSE, alt: "Black mini tote", exactColour: true }, { src: RUNWAY_BAG_TIGHT, alt: "Mini tote alternate view", exactColour: true }],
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
        src: RUNWAY_BLAZER_DETAIL,
        alt: "Midnight tailored blazer, garment detail",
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
    images: [{ src: RUNWAY_TORSO_DETAIL, alt: "Scarlet suit, garment detail" }],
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
    name: "Charcoal mini tote",
    price: 135,
    category: "Accessories",
    gender: "unisex",
    collection: "Evening Tailoring",
    description: "The mini tote in a deep charcoal finish.",
    fabric: "Leather",
    occasion: ["evening", "everyday"],
    images: [
      {
        ...referenceCrop("66.38%"),
        alt: "Charcoal mini tote",
        filter: "brightness(0.82) contrast(1.08)",
      },
    ],
    variants: [
      { id: "noir-tote-os", size: "One size", color: "Charcoal", colorHex: "#3a3138", stock: 16 },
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
        src: RUNWAY_TORSO_DETAIL,
        alt: "Midnight suit, garment detail",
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
  // Step 3 catalog expansion (25 more pieces; 36 total).
  catalogProduct({ id: "plum-sculpted-blazer", name: "Plum sculpted blazer", price: 240, category: "Tailoring", gender: "women", collection: "The Tailoring Edit", fabric: "Wool blend", occasion: ["evening", "gallery"], colors: ["Plum", "Scarlet"], sizes: APPAREL_SIZES, image: "detail", altImage: "tight", stock: 9, rating: 4.8, reviewCount: 41, createdAt: "2026-12-20", description: "The sculpted single-button blazer in deep plum.", isNew: true }),
  catalogProduct({ id: "burgundy-wide-leg-trousers", name: "Burgundy wide-leg trousers", price: 160, category: "Trousers", gender: "women", collection: "The Burgundy Edit", fabric: "Wool blend", occasion: ["evening", "office"], colors: ["Burgundy", "Black"], sizes: APPAREL_SIZES, image: "trousersDetail", altImage: "lower", stock: 11, rating: 4.7, reviewCount: 33, createdAt: "2026-12-19", description: "Fluid burgundy trousers with a long, clean break.", isNew: true }),
  catalogProduct({ id: "black-sculpted-blazer", name: "Black sculpted blazer", price: 260, category: "Tailoring", gender: "women", collection: "Evening Tailoring", fabric: "Wool blend", occasion: ["evening", "business"], colors: ["Black"], sizes: APPAREL_SIZES, image: "blazer", altImage: "close", stock: 8, rating: 4.9, reviewCount: 57, createdAt: "2026-12-12", description: "Black tailoring with the signature strong shoulder.", isTrending: true }),
  catalogProduct({ id: "scarlet-evening-coat", name: "Scarlet evening coat", price: 380, category: "Outerwear", gender: "women", collection: "Runway Icons", fabric: "Wool blend", occasion: ["fashion week", "evening"], colors: ["Scarlet", "Burgundy"], sizes: APPAREL_SIZES, image: "portrait", altImage: "close", stock: 5, rating: 4.9, reviewCount: 26, createdAt: "2026-12-21", description: "A long scarlet coat worn over the full runway look.", isNew: true, isTrending: true }),
  catalogProduct({ id: "midnight-wide-leg-trousers", name: "Midnight wide-leg trousers", price: 160, category: "Trousers", gender: "women", collection: "Evening Tailoring", fabric: "Crepe", occasion: ["evening", "gallery"], colors: ["Midnight", "Navy"], sizes: APPAREL_SIZES, image: "lower", altImage: "trousersDetail", stock: 10, rating: 4.6, reviewCount: 22, createdAt: "2026-12-10", description: "Midnight crepe trousers that move like eveningwear." }),
  catalogProduct({ id: "plum-runway-suit-women", name: "Plum runway suit", price: 430, category: "Suits", gender: "women", collection: "Runway Icons", fabric: "Wool blend", occasion: ["fashion week", "evening"], colors: ["Plum"], sizes: APPAREL_SIZES, image: "right", altImage: "torso", stock: 4, rating: 5.0, reviewCount: 19, createdAt: "2026-12-22", description: "The complete plum suit from the runway series.", isNew: true }),
  catalogProduct({ id: "black-turtleneck-knit", name: "Black turtleneck knit", price: 140, category: "Knitwear", gender: "women", collection: "The Tailoring Edit", fabric: "Merino blend", occasion: ["office", "everyday", "gallery"], colors: ["Black"], sizes: APPAREL_SIZES, image: "tight", altImage: "close", stock: 18, rating: 4.7, reviewCount: 64, createdAt: "2026-12-08", description: "The fine black turtleneck worn under every VÉLUNE suit.", isTrending: true }),
  catalogProduct({ id: "scarlet-fluid-trousers", name: "Scarlet fluid trousers", price: 155, category: "Trousers", gender: "women", collection: "The Tailoring Edit", fabric: "Crepe", occasion: ["day", "gallery"], colors: ["Scarlet", "Plum"], sizes: APPAREL_SIZES, image: "trousersDetail", altImage: "lower", stock: 13, rating: 4.6, reviewCount: 28, createdAt: "2026-12-15", description: "Scarlet crepe trousers with a fluid, floor-skimming leg.", isNew: true }),
  catalogProduct({ id: "burgundy-suit-men", name: "Burgundy runway suit", price: 450, category: "Suits", gender: "men", collection: "The Burgundy Edit", fabric: "Wool blend", occasion: ["evening", "fashion week"], colors: ["Burgundy"], sizes: APPAREL_SIZES, image: "torso", altImage: "detail", stock: 5, rating: 4.9, reviewCount: 31, createdAt: "2026-12-18", description: "Burgundy suiting with a long, architectural line.", isNew: true, isTrending: true }),
  catalogProduct({ id: "plum-blazer-men", name: "Plum tailored blazer", price: 270, category: "Tailoring", gender: "men", collection: "Evening Tailoring", fabric: "Wool blend", occasion: ["evening", "business"], colors: ["Plum", "Midnight"], sizes: APPAREL_SIZES, image: "detail", altImage: "torso", stock: 7, rating: 4.7, reviewCount: 24, createdAt: "2026-12-11", description: "A plum blazer cut close through the waist." }),
  catalogProduct({ id: "black-runway-suit-men", name: "Black runway suit", price: 460, category: "Suits", gender: "men", collection: "Evening Tailoring", fabric: "Wool blend", occasion: ["business", "evening"], colors: ["Black"], sizes: APPAREL_SIZES, image: "torso", altImage: "detail", stock: 6, rating: 4.9, reviewCount: 44, createdAt: "2026-12-09", description: "Black suiting, sharp enough for the front row.", isTrending: true }),
  catalogProduct({ id: "navy-trousers-men", name: "Navy tailored trousers", price: 180, category: "Trousers", gender: "men", collection: "Evening Tailoring", fabric: "Wool blend", occasion: ["business", "office"], colors: ["Navy", "Black"], sizes: APPAREL_SIZES, image: "trousersDetail", altImage: "lower", stock: 12, rating: 4.6, reviewCount: 37, createdAt: "2026-12-07", description: "Navy trousers with a pressed, tailored crease." }),
  catalogProduct({ id: "scarlet-blazer-men", name: "Scarlet tailored blazer", price: 265, category: "Tailoring", gender: "men", collection: "Runway Icons", fabric: "Wool blend", occasion: ["fashion week", "evening"], colors: ["Scarlet"], sizes: APPAREL_SIZES, image: "detail", altImage: "torso", stock: 0, rating: 4.8, reviewCount: 52, createdAt: "2026-11-28", description: "The scarlet blazer, currently sold out in every size." }),
  catalogProduct({ id: "midnight-tailored-suit-men", name: "Midnight tailored suit", price: 420, category: "Tailoring", gender: "men", collection: "Evening Tailoring", fabric: "Wool blend", occasion: ["evening", "business"], colors: ["Midnight", "Black"], sizes: APPAREL_SIZES, image: "torso", altImage: "detail", stock: 4, rating: 4.8, reviewCount: 17, createdAt: "2026-12-23", description: "A midnight tailored suit with a mirrored-runway sheen.", isNew: true }),
  catalogProduct({ id: "burgundy-overcoat-women", name: "Burgundy overcoat", price: 395, category: "Outerwear", gender: "women", collection: "The Burgundy Edit", fabric: "Wool blend", occasion: ["evening", "day"], colors: ["Burgundy"], sizes: APPAREL_SIZES, image: "right", altImage: "portrait", stock: 5, rating: 4.7, reviewCount: 15, createdAt: "2026-12-16", description: "Burgundy outerwear over sculpted tailoring.", isNew: true }),
  catalogProduct({ id: "black-evening-heels", name: "Black evening heels", price: 190, category: "Footwear", gender: "women", collection: "Runway Icons", fabric: "Leather", occasion: ["evening", "fashion week"], colors: ["Black"], sizes: SHOE_SIZES, image: "shoeBlack", altImage: "shoeBlack", stock: 9, rating: 4.8, reviewCount: 46, createdAt: "2026-12-14", description: "Pointed black heels with a slim stiletto.", isTrending: true }),
  catalogProduct({ id: "burgundy-evening-heels", name: "Burgundy evening heels", price: 195, category: "Footwear", gender: "women", collection: "The Burgundy Edit", fabric: "Leather", occasion: ["evening", "gallery"], colors: ["Burgundy"], sizes: SHOE_SIZES, image: "shoeBurgundy", altImage: "shoeBurgundy", stock: 7, rating: 4.7, reviewCount: 21, createdAt: "2026-12-20", description: "Pointed burgundy heels with a slim stiletto.", isNew: true }),
  catalogProduct({ id: "midnight-evening-heels", name: "Midnight evening heels", price: 185, category: "Footwear", gender: "women", collection: "Evening Tailoring", fabric: "Leather", occasion: ["evening", "business"], colors: ["Midnight"], sizes: SHOE_SIZES, image: "shoeMidnight", altImage: "shoeMidnight", stock: 8, rating: 4.6, reviewCount: 18, createdAt: "2026-12-13", description: "Pointed midnight-navy heels for evening tailoring." }),
  catalogProduct({ id: "scarlet-evening-heels", name: "Scarlet evening heels", price: 198, category: "Footwear", gender: "women", collection: "Runway Icons", fabric: "Leather", occasion: ["fashion week", "evening"], colors: ["Scarlet"], sizes: SHOE_SIZES, image: "shoeScarlet", altImage: "shoeScarlet", stock: 0, rating: 4.9, reviewCount: 39, createdAt: "2026-11-25", description: "Pointed scarlet heels, sold out after the show." }),
  catalogProduct({ id: "plum-mini-tote", name: "Mini tote, plum look", price: 120, category: "Accessories", gender: "women", collection: "The Tailoring Edit", fabric: "Leather", occasion: ["evening", "everyday"], colors: ["Plum"], sizes: ["One size"], image: "bagClose", altImage: "bagTight", stock: 14, rating: 4.8, reviewCount: 35, createdAt: "2026-12-17", description: "The structured black mini tote styled with the plum look.", isNew: true }),
  catalogProduct({ id: "midnight-clutch", name: "Mini bag, midnight look", price: 120, category: "Accessories", gender: "women", collection: "Evening Tailoring", fabric: "Leather", occasion: ["evening", "gallery"], colors: ["Midnight", "Black"], sizes: ["One size"], image: "bagTight", altImage: "bagClose", stock: 10, rating: 4.7, reviewCount: 27, createdAt: "2026-12-12", description: "The black mini bag with gold-tone clasp, styled with midnight tailoring.", isTrending: true }),
  catalogProduct({ id: "burgundy-clutch", name: "Mini bag, burgundy look", price: 120, category: "Accessories", gender: "unisex", collection: "The Burgundy Edit", fabric: "Leather", occasion: ["evening", "everyday"], colors: ["Burgundy"], sizes: ["One size"], image: "bagClose", altImage: "bagTight", stock: 9, rating: 4.6, reviewCount: 14, createdAt: "2026-12-21", description: "The black mini bag styled with the burgundy edit.", isNew: true }),
  catalogProduct({ id: "midnight-document-tote", name: "Document tote, midnight look", price: 160, category: "Accessories", gender: "men", collection: "Evening Tailoring", fabric: "Leather", occasion: ["business", "everyday"], colors: ["Midnight", "Black"], sizes: ["One size"], image: "bagTight", altImage: "bagClose", stock: 11, rating: 4.7, reviewCount: 23, createdAt: "2026-12-10", description: "A structured black tote styled with the midnight look." }),
  catalogProduct({ id: "black-tailored-trousers", name: "Black tailored trousers", price: 170, category: "Trousers", gender: "unisex", collection: "Evening Tailoring", fabric: "Wool blend", occasion: ["office", "evening", "everyday"], colors: ["Black"], sizes: APPAREL_SIZES, image: "lower", altImage: "trousersDetail", stock: 16, rating: 4.8, reviewCount: 71, createdAt: "2026-12-06", description: "The black trouser every VÉLUNE wardrobe starts with.", isTrending: true }),
  catalogProduct({ id: "navy-sculpted-blazer", name: "Navy sculpted blazer", price: 258, category: "Tailoring", gender: "unisex", collection: "Evening Tailoring", fabric: "Wool blend", occasion: ["business", "gallery"], colors: ["Navy", "Midnight"], sizes: APPAREL_SIZES, image: "detail", altImage: "close", stock: 8, rating: 4.7, reviewCount: 30, createdAt: "2026-12-24", description: "Navy sculpted tailoring, shared across the edit.", isNew: true }),
];


// Original apparel pieces shipped with size M only; give them the full
// size run for catalog filtering and quick view (existing ids preserved).
for (const product of mockProducts) {
  if (product.category === "Accessories" || product.category === "Footwear") continue;
  const colors = [...new Map(product.variants.map((v) => [v.color, v])).values()];
  for (const base of colors) {
    for (const size of APPAREL_SIZES) {
      if (product.variants.some((v) => v.color === base.color && v.size === size)) continue;
      product.variants.push({
        id: `${product.id}-${base.color.toLowerCase()}-${size.toLowerCase()}`,
        size,
        color: base.color,
        colorHex: base.colorHex,
        stock: Math.max(0, base.stock - 4),
      });
    }
  }
  product.createdAt ??= product.isNew ? "2026-12-15" : "2026-12-01";
}

export const mockCollections: Collection[] = [
  {
    id: "tailoring-edit",
    slug: "tailoring-edit",
    name: "The Tailoring Edit",
    tagline: "Sculpted suits in scarlet, midnight and plum",
    image: {
      src: RUNWAY_TORSO_DETAIL,
      alt: "Scarlet tailoring, garment detail",
      position: "center 30%",
    },
  },
  {
    id: "evening-tailoring",
    slug: "evening-tailoring",
    name: "Evening Tailoring",
    tagline: "Midnight lines for after dark",
    image: {
      src: RUNWAY_EVENING,
      alt: "Midnight evening tailoring against the halo architecture",
      filter: "hue-rotate(215deg) saturate(0.5) brightness(0.7)",
      position: "center 35%",
    },
  },
  {
    id: "burgundy-edit",
    slug: "burgundy-edit",
    name: "The Burgundy Edit",
    tagline: "Burgundy and plum, worn after dark",
    image: {
      src: RUNWAY_LOWER,
      alt: "Burgundy wide-leg tailoring, lower-body detail",
      filter: "hue-rotate(-18deg) saturate(0.78) brightness(0.9)",
      position: "center 40%",
    },
  },
  {
    id: "runway-icons",
    slug: "runway-icons",
    name: "Runway Icons",
    tagline: "The looks that opened the show",
    image: {
      src: RUNWAY_PORTRAIT,
      alt: "Runway icon look, full figure on the mirrored runway",
      filter: "saturate(1.08) contrast(1.04)",
      position: "center 25%",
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
