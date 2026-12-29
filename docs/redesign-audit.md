# VÉLUNE approved redesign — frontend audit (Prompts 01+02)

Date: 2026-12-29. Frontend presentation only. Backend, API contracts,
auth, Zustand stores/persistence, cart/checkout logic, AI logic and env
are preserved untouched. Local pending checkout + backend catalog fixes
were not reverted or modified in this batch.

## Routes
`/` home, `/collections` `/men` `/women` `/new-arrivals` `/accessories`
`/footwear` `/trending` (CatalogPage), `/products/[slug]`, `/atelier`,
`/stylist`, `/saved-looks`, `/wishlist`, `/cart`, `/checkout`, `/search`,
`/for-you`, `/account` (+verify/reset), `/admin`, error/loading/not-found,
`/api/auth/*`, `/api/store/*`, `/api/account/*` (not presentation).

## Shared structure
- `app/layout.tsx`: Inter + Playfair (wordmark), SiteHeader, SiteFooter,
  FloatingStylist, QuickView, ToastViewport, AuthSync/StoreApiSync/
  StoreHydration (logic — untouched).
- `components/ui/`: ProductCard, GlassPanel/Chip, Dialog (Drawer/Modal),
  Button, TextField, Skeleton, ToastViewport.
- State: `store/useVeluneStore` (bag, wishlist, saved looks, user,
  search history, toasts, drawer flags) — untouched.
- Data: `lib/useCatalog` (API mode via `/api/store` proxy, mock fallback
  only when store API disabled), `lib/mock-data` collections/looks,
  personalization/recommendations — untouched.
- Imagery: Cloudinary runway crops (`lib/assets.ts`) for catalog;
  new approved campaign crops in `public/campaign/` (clean photography
  regions cropped from the four approved references, baked-in nav/text
  excluded; AI-generated campaign imagery, disclosed in README).

## Baseline findings (pre-redesign)
- Blush/lavender palette, serif italic marketing headings, oversized
  headlines, uppercase tracked eyebrows sitewide (270 usages).
- Header solid ivory on all pages incl. homepage; logo left.
- Homepage hero: runway image + large headline/paragraph/CTA group.
- Loading/empty/error states exist in catalog, search, stylist, cart.

## Prompt 01+02 implementation
- Tokens remapped to approved palette (white, ivory #F5F2EB, black
  #111111, espresso #1A1311, secondary #686868, border #DADADA,
  product bg #F1F0EE, burgundy #651B25) keeping token names so all
  pages inherit; `.display-title/.display-italic` become clean sans,
  serif reserved for wordmark; radius 0–4px, opaque surfaces, no glass.
- Homepage: full-viewport campaign carousel (3 clean crops), transparent
  centred-wordmark nav over image → solid white on scroll, bottom-left
  campaign title + underlined link, 01/03 controls, compact below-fold
  sections retaining existing data/interactions.
- Later prompts (03–07) will refine collections/catalog/stylist/etc.

## Prompts 05+06 implementation
- /stylist: dark espresso header, 58/42 split — campaign look preview
  with Look 01/03 controls, opaque white workspace (Personal stylist +
  Start over, actual request, 88px product rows, Add look to bag —
  total + square bookmark, Ask for a change input, expandable prefs).
- Floating stylist: 460px opaque white drawer, 100dvh, no clipping.
- /atelier: same split-screen; upload/prompt/colourway/size/save/add
  workflows and simulated-preview disclosure preserved.
- Saved looks: photography grid with counts/totals/remove/open/add;
  wishlist/catalog grid; bag drawer rectangular thumbs + anchored
  checkout; compact checkout/auth/account/search; restrained footer
  (hidden on workspace routes); glass class usages renamed to opaque
  surface classes in customer-facing code.
