# VÉLUNE — Project Brief

Status: Step 1 (project setup and design system) built 2026-12-28.
Repository: https://github.com/zenvayr-org/velune (main)
Live URL: https://velune-ochre.vercel.app (Vercel project velune, production,
deployment dpl_FUdQs1bYRDaETsjDRHr1xanPWFRY READY, verified 200 on 2026-12-28).
GitHub push BLOCKED 2026-12-28: 403 Resource not accessible by integration —
the Muse GitHub App installation does not include zenvayr-org/velune yet
(it was limited to forma-architecture). Add velune to the app installation,
then push the 35-file snapshot on main. Code is verified locally meanwhile.
Plan: see PLAN-12-STEPS.md — 12 sequential frontend prompts, one at a time.
Next: Step 2 (navigation and homepage), only when Muhammad Humayun asks.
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

## ZENVAYR workflow
1. Muse writes the code as requested, step by step.
2. Push to GitHub under zenvayr-org.
3. Deploy to Vercel for every completed step.
4. Cloudinary for images and Neon for database, only when needed.
5. Email zenvayr@gmail.com BEFORE any approval card.
6. Verify (typecheck / lint / tests / build / live check) before claiming done.
