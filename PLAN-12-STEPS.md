# VÉLUNE — Complete Frontend in 12 Sequential Prompts

Shared by Muhammad Humayun on 2026-12-28. Build one step at a time, preserving
previous features and the reference visual identity. Mock data first; no backend,
database, real AI, real payments, or AWS EC2 during frontend development.
Later phases: database → backend → AI models → API integration → deployment.
Full original wording is in the Velune side chat (2026-12-28).

Stack: Next.js App Router, TypeScript, Tailwind CSS, Framer Motion,
Lucide React, Zustand. Repo: github.com/zenvayr-org/velune.
Design reference: design/velune (reference.png, runway.png, prototype).

1. Project setup and design system — scalable structure, tokens, typography
   (serif/italic serif/sans), blush/ivory/lavender/black/crimson, frosted glass,
   reusable buttons/cards/inputs/drawers/modals/skeletons/notifications,
   mock data, API interfaces, responsive breakpoints. Build passes.
2. Navigation and homepage — VÉLUNE, Collections, Men, Women, AI Atelier,
   Saved Looks, search, account, bag count; cinematic hero, featured/new
   arrivals, AI stylist intro, Shop the Look, trending, men/women editorial,
   recommendations, newsletter, footer; transparent nav, parallax, mobile nav.
3. Product collections and catalog — collections/men/women/new/accessories/
   footwear/trending; grid, wishlist, quick view/add, hover image; filters
   (category, gender, price, size, color, fabric, occasion, availability),
   sorting, load more, URL-synced filters, mobile filter drawer; 30+ products.
4. Product details /products/[slug] — gallery/zoom/swipe, variants, size guide,
   stock, quantity, bag/wishlist, description/materials/delivery/reviews,
   AI style/complete-the-look/similar/recommended/color compatibility (mock).
5. AI Atelier /atelier — reproduce reference design accurately in React:
   runway model in crimson suit, Virtual Fitting Room, glass panels, hotspots,
   Shop the Look ($240/$160/$120 = $520), photo upload, prompt, generate look,
   Original/AI try-on toggle, saved looks, bag; simulated try-on disclosed.
6. AI fashion stylist chatbot — /stylist + floating assistant, typing,
   suggested prompts, occasion/budget/color/size, history, product/outfit
   recommendations from catalog, add to bag, save outfits; service abstraction
   for future FastAPI/Gemini; no real AI calls or keys.
7. AI visual and semantic search — natural-language + image upload/drag-drop
   search, overlay, preview, recent/suggested/history, loading, results,
   refinement, empty/error; local mock matching; typed services for future
   SigLIP 2 / MiniLM / FastAPI / pgvector; images stay local.
8. Recommendations and wishlist — wishlist, saved looks, recommended,
   recently viewed, complete-the-look, similar; local interaction tracking,
   mock recommendation algorithm, Zustand + localStorage persistence.
9. Cart and checkout — bag drawer + cart page, variants, quantity, discount,
   shipping, totals; checkout forms, Easypaisa/JazzCash/COD/card demo,
   simulated payment success/failure, validation, confirmation. No real money
   or real card credentials.
10. Authentication and dashboard — login/register/forgot/reset/Google UI;
    dashboard, profile, addresses, orders + tracking timeline, wishlist,
    saved outfits, preferences, settings, logout; mock auth/demo account.
11. Admin dashboard /admin — analytics, product CRUD + inventory, AI product
    assistant UI, orders, customers, coupons, categories, reviews, AI usage,
    settings; functional mock CRUD persisted, shared catalog with storefront.
12. Final integration and optimization — full audit of design/functionality,
    routes, filters, cart, persistence, checkout, admin CRUD, loading/error
    states; image/performance/a11y/SEO/favicon/OG; .env.example; FastAPI prep;
    test 1920x1080, 1440x900, 1366x768, 1024x768, 768x1024, 390x844, 360x800;
    lint + typecheck + production build; final report.

Status: Step 1 COMPLETE 2026-12-28 (live https://velune-ochre.vercel.app,
commit 76d62ca). Step 2 COMPLETE 2026-12-28 — navigation (transparent to
glass on scroll, mobile drawer, search overlay preview, account, live bag
count + bag drawer) and homepage (cinematic parallax hero, featured
collections, new arrivals, AI stylist intro demo, interactive Shop the Look
$520 with Scarlet/Midnight/Plum, trending, men/women editorial,
recommendations preview, local-only newsletter, footer) plus honest
destination routes /collections /men /women /atelier /saved-looks /account
/search. Pushed to github.com/zenvayr-org/velune and deployed to Vercel
production for Step 2. Desktop visual check done; visual defects fixed
(opaque scrolled header, clean runway crops instead of reference-UI
screenshot, de-duplicated cards/recommendations, aligned product cards,
colourway bag thumbnails, tighter section spacing, hero preload).
Final polish: colour/copy aligned to artwork (Soft Light/Ivory/Lavender
renamed to The Burgundy Edit / Burgundy editorial look / Navy evening
blazer), men/women editorial panels top-aligned so heads stay in frame,
garment crops scaled to fill the 3/4 card height with no pale band, and
bag/Shop-the-Look thumbnail alt text follows the selected colourway.
Mobile visual still unverified (browser cannot resize).
Step 3 COMPLETE 2026-12-28 — catalog pages /collections /men /women
/new-arrivals /accessories /footwear /trending over a centralized 36-product
mock catalog (typed, seed-driven, scales to 150+), reusable grid with hover
alternate image, colour dots, wishlist, quick add and accessible quick-view
modal (colour/size/quantity/availability), functional filters (category,
gender, collection, price, colour, size, fabric, occasion, availability)
synchronized with URL parameters, sorting, load more, active-filter chips,
clear filters, empty state and mobile filter drawer. Pushed to GitHub and
deployed to Vercel production for Step 3; typecheck/lint/tests/build and
live route checks passed. Mobile visual still unverified.
Step 3 polish 2026-12-28 (live-check defects fixed): bag/wishlist/saved
looks persist in localStorage (SSR-safe rehydration); quick-view title and
description follow the selected colour; tight shoe/bag crops and honest
"styled look" names for footwear/accessories; face-free garment-detail
crops for menswear; four distinct collection cards with preloaded imagery;
equal-height card text, labelled colour swatches (Noir renamed Charcoal),
scoped filter facets shown checked/locked, results scroll into view on
filter change, sticky self-scrolling filter sidebar, opaque hover Add.
Catalog pages no longer remount on query change (mobile drawer stays open).
Tests 10/10. Remaining imagery limit: only the supplied runway/reference
artwork exists, so some poses still repeat across colourways.
Batch 1 (Steps 4+5+6) COMPLETE 2026-12-28 — user directed 2-3 steps at a
time. Step 4: /products/[slug] for all 36 products (gallery thumbnails,
hover zoom + lightbox + mobile swipe, colour/size/stock, size-guide modal,
quantity, bag/wishlist, accordions, mock reviews, breadcrumbs, simulated
Style with AI / Complete the Look / Similar / Recommended / colour pairing;
cards, search and quick view link to detail pages). Step 5: AI Atelier
Virtual Fitting Room reproducing the reference (runway stage, glass panels,
hotspots, Shop the Look $240+$160+$120=$520, Scarlet/Midnight/Plum presets,
local photo preview, prompt + generate with loading, Original/AI try-on
toggle, saved looks strip; simulated preset disclosed). Step 6: AI stylist
/stylist + floating assistant (typing, suggested prompts, preference chips
for occasion/budget/colours/size/gender, locally persisted history, outfit
recommendations with images/prices/total, add outfit to bag, save outfit;
rule-based mock behind lib/ai/stylist-service.ts for future FastAPI/Gemini).
Saved outfits persist and show on /saved-looks. Footwear hover alternate
fixed to the generated full-shoe image. Tests 16/16.
Batch 2 COMPLETE 2026-12-28 (Steps 7+8+9): Step 7 AI visual + semantic
search (/search + upgraded overlay, natural-language parsing, local image
upload/drag-drop with on-device colour sampling, recent/suggested history,
refinement chips, lib/ai/search-service.ts for SigLIP 2/MiniLM/FastAPI/
pgvector; simulated, images never uploaded). Step 8 recommendations +
wishlist (/wishlist with variant move-to-bag, /for-you recommended with
reasons + recently viewed + complete-the-look/similar, homepage
personalization, saved-looks reopen in Atelier via ?look=, all persisted).
Step 9 cart + checkout (bag drawer + /cart, discount codes VELUNE10/
ATELIER15, demo shipping/free over $400, /checkout with validation,
Easypaisa/JazzCash/COD/card-demo simulated payment, decline path, demo
order saved locally for Step 10, bag cleared on success). Batch 1 visual
defects fixed inside Batch 2 (toast/floating overlap, artwork preload +
skeleton bg, Atelier head/nav spacing, Original-mode label, XS-XL size
order, varied reviews, consistent $240/$160/$120 look prices, stylist
default size M + size chips, chat scroll padding, higher-res imagery).
Tests 20/20.
Batch 3 (Steps 10+11+12) COMPLETE 2026-12-28 — ALL 12 STEPS DONE.
Step 10: /account demo auth (login/register/forgot/reset/Google UI, one-click
demo account, passwords never stored) + customer dashboard (overview, orders
with placed→delivered tracking incl. checkout demo orders + samples, addresses
CRUD, wishlist, saved AI outfits, preferences, settings/profile, logout;
header reflects signed-in state; lib/account.ts AuthService seam for
Auth.js/FastAPI). Step 11: /admin simulated authorization — analytics
(revenue/orders/customers/best sellers/low stock, SVG charts), product CRUD
persisted as overrides/custom products merged into the storefront catalog
(reset option), simulated AI product assistant (tags/description/colours/
category/embedding status), orders with status updates feeding customer
tracking, customers, coupons CRUD wired into checkout, categories, review
moderation, AI usage panel, store settings wired into checkout shipping.
Step 12: audit (no step-preview copy, all links valid, on-brand 404/loading/
error), per-page SEO metadata + Open Graph/Twitter, favicon, sitemap/robots,
.env.example, README final report. Responsive CSS audited for
390/768/1024/1440; mobile visual still unverified (browser cannot resize).
Mock only throughout: no backend, real auth/passwords, real AI, payments.
Delivery rule (user, 2026-12-28): when each step is complete, push the code to
github.com/zenvayr-org/velune AND deploy to Vercel — for every step, not only
the final one. Email zenvayr@gmail.com before any approval card. Updated
2026-12-28: build 2-3 steps at a time (2 if information is missing), one
push + one deploy per batch.
Standing approval (user, 2026-12-28): Muse may approve improvements/decisions
for all steps and proceed sequentially without waiting for go-ahead each step.
Push + deploy each step; email before approval cards. No spending/registrations/
real payments/backend/secrets under this approval.
