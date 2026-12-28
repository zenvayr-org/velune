# VÉLUNE — Project Brief

Status: ALL 12 STEPS COMPLETE 2026-12-28. Batch 3 (Steps 10+11+12): demo auth + customer dashboard (/account), simulated admin (/admin, product CRUD overrides feed storefront, coupons/settings wired into checkout, order status feeds tracking), final audit/SEO/OG/favicon/sitemap/robots/.env.example/README final report. Earlier: Batch 2 search/recommendations/cart-checkout, Batch 1 product/Atelier/stylist, Steps 1-3 setup/homepage/catalog. Mock only; mobile visual unverified.
Repository: https://github.com/zenvayr-org/velune (main)
Live URL: https://velune-ochre.vercel.app (Vercel project velune, production).
Step 2 added the site header/footer, cinematic homepage with all ten
sections, interactive Shop the Look ($520), bag drawer, search preview
overlay, and honest placeholder/preview routes for later steps.
Step 3 added the 36-product catalog with filters, sorting and quick view.
Phases 2–4 done 2026-12-28 (Neon DB, FastAPI, Auth.js auth — local dev only, see docs/auth.md). Next: Phase 5 AI models (Gemini/SigLIP 2/MiniLM/pgvector), not started; needs user go-ahead + credentials.
Rule (2026-12-28): when each step completes, push to GitHub and deploy to
Vercel for every step. Email zenvayr@gmail.com BEFORE any approval card.

## What VÉLUNE is
Luxury fashion e-commerce with an AI styling atelier (virtual fitting room,
AI stylist chatbot, visual/semantic search, recommendations). Frontend first
with mock data; later phases add database, FastAPI backend, AI models and
API integration. No real payments, auth, AI calls or API keys in the
frontend phase. Simulated features must be disclosed honestly.

## Design direction
From the supplied reference (design/velune/): soft blush pink, ivory,
lavender, black and crimson; high-contrast serif headings, elegant italic
serif, clean sans body; frosted glass panels, subtle white borders,
cinematic runway photography, generous spacing, smooth premium motion.
No generic SaaS layouts, excessive gradients or bulky cards.

## Stack
Next.js App Router, TypeScript, Tailwind CSS v4, Framer Motion,
Lucide React, Zustand. Artwork hosted on Cloudinary (lib/assets.ts);
original PNGs stay in design/velune/assets/ locally because the GitHub
snapshot push route is UTF-8 only.
Footwear exception: the supplied artwork only shows a shoe toe under the
hem, so the four footwear products use AI-generated demo product imagery
(black/burgundy/scarlet/midnight heels, blush studio background) hosted on
Cloudinary as velune/footwear-<colour>; originals in
design/generated-footwear/. Disclose as demo imagery, not real photography
of a physical product.

## ZENVAYR workflow
1. Muse writes the code as requested, step by step.
2. Push to GitHub under zenvayr-org.
3. Deploy to Vercel for every completed step.
4. Cloudinary for images and Neon for database, only when needed.
5. Email zenvayr@gmail.com BEFORE any approval card.
6. Verify (typecheck / lint / tests / build / live check) before claiming done.
