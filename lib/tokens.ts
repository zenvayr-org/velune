/**
 * TypeScript mirror of the CSS design tokens in app/globals.css.
 * Use for values needed in JS (charts, canvas, motion); prefer Tailwind
 * classes (bg-blush-200, text-crimson, font-display, ...) in markup.
 */
export const colors = {
  ivory: "#faf8f5",
  blush: {
    50: "#f7eef3",
    100: "#f1e2ec",
    200: "#eadce8",
    300: "#dec6da",
    400: "#c9a3c2",
  },
  lavender: {
    100: "#e9e1f2",
    200: "#d8c9e8",
    300: "#bfa8d9",
    500: "#8a6fae",
  },
  ink: "#100b0e",
  inkSoft: "#554b50",
  inkMuted: "#554b50",
  crimson: "#8b1026",
  crimsonDeep: "#6d0c1e",
  plum: "#74204c",
  midnight: "#283353",
  gold: "#b08d57",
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
