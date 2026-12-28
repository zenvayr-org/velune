# VÉLUNE — AI Atelier

Luxury fashion storefront with an AI styling atelier, built in 12 sequential
frontend steps (see `PLAN-12-STEPS.md`). Visual identity comes from the
supplied reference design in `design/velune/`.

**Current status: Batch 2 complete — Steps 7+8+9 (search, recommendations/wishlist, cart/checkout); Batch 1 Steps 4+5+6 (product details, AI
Atelier, AI stylist).** Navigation and cinematic homepage (Step 2), catalog
pages over a 36-product mock catalog (Step 3), product detail pages with
gallery/zoom/reviews and simulated AI pairing (Step 4), the Virtual
Fitting Room reproducing the reference design with preset colourways and
local photo preview (Step 5, simulated — no real AI generation), and a
rule-based AI stylist chat at `/stylist` plus a floating assistant
(Step 6, simulated demo behind a typed service abstraction). Bag,
wishlist, saved looks/outfits and stylist history persist in localStorage.
Batch 3 (Steps 10+11+12) is next.

## Stack

Next.js App Router · TypeScript · Tailwind CSS v4 · Framer Motion ·
Lucide React · Zustand. Mock data only — no backend, database, real AI
services, payments or API keys in the frontend phase.

## Run

```bash
npm install
npm run dev
```

Open http://localhost:3000.

Checks: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.

## Structure

- `app/` — routes, root layout (Playfair Display + Inter), global styles
  and design tokens (`app/globals.css`)
- `components/ui/` — reusable Button, TextField, GlassPanel, Chip,
  ProductCard, Drawer, Modal, Skeleton, ToastViewport
- `components/layout/` — site header (nav, search, bag drawer) and footer
- `components/home/` — Step 2 homepage sections
- `components/catalog/` — Step 3 catalog page (filters/grid) and quick view
- `components/product/` — Step 4 product details (gallery, variants, reviews)
- `components/atelier/` — Step 5 Virtual Fitting Room
- `components/stylist/` — Step 6 stylist chat + floating assistant
- `lib/recommendations.ts` — mock similar/complete-the-look/recommended logic
- `lib/ai/stylist-service.ts` — stylist service abstraction (mock engine;
  FastAPI/Gemini later)
- `lib/catalog.ts` — filter/sort/facet logic synchronized with URL params
- `components/preview/` — Step 1 design-system proof (kept, unlinked)
- `lib/` — design tokens (TS mirror), domain types, mock data, formatting,
  typed API interfaces for the future FastAPI/Gemini backend (`lib/api/`)
- `store/` — Zustand store (bag, wishlist, saved looks, notifications)
- `design/velune/` — supplied reference design, prototype and artwork
- Footwear product images are AI-generated demo imagery (black, burgundy,
  scarlet and midnight heels on a blush studio background, generated
  2026-12-28 because the supplied runway artwork only shows a shoe toe);
  hosted on Cloudinary as `velune/footwear-<colour>`, originals in
  `design/generated-footwear/`. All other imagery is cropped from the
  supplied runway artwork.
- Artwork is hosted on Cloudinary (`lib/assets.ts`); originals stay in
  `design/velune/assets/` locally (binary files are not in the GitHub snapshot)
