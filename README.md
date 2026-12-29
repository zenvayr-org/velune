# VÉLUNE — AI Atelier

Luxury fashion storefront with an AI styling atelier, built in 12 sequential
frontend steps (see `PLAN-12-STEPS.md`). Visual identity comes from the
supplied reference design in `design/velune/`.

**Current status: ALL 12 FRONTEND STEPS + PHASES 2–4 COMPLETE (2026-12-28).** Neon database (Phase 2), FastAPI commerce API (Phase 3) and Auth.js/FastAPI authentication (Phase 4, see `docs/auth.md`) are implemented for local development; the deployed site remains the labelled frontend demo. Phase 5 (AI) not started. Full storefront demo: homepage, 36-product catalog, product pages, AI Atelier, stylist, visual/semantic search, recommendations/wishlist, cart/checkout, demo auth + customer dashboard, simulated admin, final SEO/audit pass. Mock data only — see Final report below.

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
- Homepage campaign images (`public/campaign/`, approved redesign
  2026-12-29) are AI-generated campaign imagery, cropped from the
  approved design references with baked-in navigation/text excluded.
- Artwork is hosted on Cloudinary (`lib/assets.ts`); originals stay in
  `design/velune/assets/` locally (binary files are not in the GitHub snapshot)

## Final report (Step 12, 2026-12-28)

### Pages
`/` homepage · `/collections` `/men` `/women` `/new-arrivals` `/accessories`
`/footwear` `/trending` catalog with URL-synced filters · `/products/[slug]`
(36 seed products + admin-created) · `/atelier` Virtual Fitting Room ·
`/stylist` AI stylist + floating assistant · `/search` visual/semantic search ·
`/wishlist` `/for-you` `/saved-looks` · `/cart` `/checkout` ·
`/account` demo auth + customer dashboard · `/admin` simulated admin ·
on-brand 404/loading/error, `sitemap.xml`, `robots.txt`, favicon.

### Functionality (all local, persisted in localStorage)
Bag/wishlist/saved looks/outfits, filters/sorting/quick view, colour/size/
stock selection, preset colourway try-on with local photo preview, rule-based
stylist with outfit recommendations, natural-language + on-device image
colour search, recommendations with reasons, discount coupons (admin-managed),
simulated Easypaisa/JazzCash/COD/card checkout with decline path, demo orders,
demo sign-in (passwords never stored) with dashboard/orders tracking
(placed→delivered)/addresses/preferences, admin analytics + product CRUD
(overrides merge into the storefront catalog) + AI assistant UI + orders/
customers/coupons/categories/reviews/AI usage/settings.

### Simulated features (honest list)
No backend, database, real authentication, real AI generation, real payments
or API keys. Try-on = preset colourways; stylist/search/recommendations =
local mock logic; auth/admin authorization = demo only; analytics/customers/
reviews/AI usage = seeded demo data; footwear images = AI-generated demo
product imagery; other imagery cropped from the supplied runway artwork.
Mobile layout is CSS-audited (390/768/1024/1440) but not visually verified —
the checking browser cannot resize.

### Future backend endpoints (planned)
FastAPI: `POST /auth/*` (Auth.js session), `GET/POST /products`,
`GET /products/{slug}`, `POST /orders`, `GET /orders/{id}/tracking`,
`POST /ai/stylist` (Gemini), `POST /ai/try-on`, `POST /search/visual`
(SigLIP 2 embeddings), `POST /search/semantic` (MiniLM), PostgreSQL +
pgvector for catalog/embeddings, admin CRUD + analytics APIs. Typed seams:
`lib/account.ts` (AuthService), `lib/ai/stylist-service.ts`,
`lib/ai/search-service.ts`, `lib/api/`.

### Environment variables
See `.env.example`. The mock frontend needs none. Backend phase:
`NEXT_PUBLIC_API_BASE_URL`, `AUTH_SECRET`, `GOOGLE_CLIENT_ID/SECRET`,
`DATABASE_URL`, `GEMINI_API_KEY`, `CLOUDINARY_CLOUD_NAME` — set in Vercel
project settings, never committed.

### Vercel deployment
Production: https://velune-ochre.vercel.app (project `velune`, team
`zenvayr-1458`). Deploy from this folder with the Vercel CLI
(`vercel --prod`) or the Muse Vercel connector (inline-files production
deployment, as used for every step). Build command `npm run build`,
framework Next.js, no env vars required for the demo.
