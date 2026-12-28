# VÉLUNE — AI Atelier

Luxury fashion storefront with an AI styling atelier, built in 12 sequential
frontend steps (see `PLAN-12-STEPS.md`). Visual identity comes from the
supplied reference design in `design/velune/`.

**Current status: Step 2 — navigation and homepage.**
Transparent-to-glass navigation with mobile menu, search preview, account
and live bag; cinematic homepage with featured collections, new arrivals,
AI stylist intro, interactive Shop the Look, trending, men/women editorial,
recommendations, newsletter and footer. Catalog (Step 3) and the full AI
Atelier (Step 5) arrive in their own steps; their routes are honest
previews meanwhile.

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
- `components/preview/` — Step 1 design-system proof (kept, unlinked)
- `lib/` — design tokens (TS mirror), domain types, mock data, formatting,
  typed API interfaces for the future FastAPI/Gemini backend (`lib/api/`)
- `store/` — Zustand store (bag, wishlist, saved looks, notifications)
- `design/velune/` — supplied reference design, prototype and artwork
- Artwork is hosted on Cloudinary (`lib/assets.ts`); originals stay in
  `design/velune/assets/` locally (binary files are not in the GitHub snapshot)
