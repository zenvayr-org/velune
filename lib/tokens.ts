/**
 * TypeScript mirror of the CSS design tokens in app/globals.css.
 * Use for values needed in JS (charts, canvas, motion); prefer Tailwind
 * classes (bg-blush-200, text-crimson, font-display, ...) in markup.
 */
export const colors = {
  white: "#ffffff",
  espresso: "#1a1311",
  product: "#f1f0ee",
  line: "#dadada",
  burgundy: "#651b25",
  ivory: "#f5f2eb",
  blush: {
    50: "#ffffff",
    100: "#f1f0ee",
    200: "#f5f2eb",
    300: "#dadada",
    400: "#686868",
  },
  lavender: {
    100: "#f1f0ee",
    200: "#dadada",
    300: "#686868",
    500: "#651b25",
  },
  ink: "#111111",
  inkSoft: "#686868",
  inkMuted: "#686868",
  crimson: "#651b25",
  crimsonDeep: "#651b25",
  plum: "#651b25",
  midnight: "#283353",
  gold: "#651b25",
} as const;

/** Responsive breakpoints (Tailwind defaults plus xs and 3xl). */
export const breakpoints = {
  xs: 480,
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  "2xl": 1536,
  "3xl": 1920,
} as const;

/** Shared premium motion timings for Framer Motion. */
export const motionTokens = {
  easeOut: [0.22, 1, 0.36, 1] as const,
  duration: { fast: 0.25, base: 0.5, slow: 0.9 },
} as const;
