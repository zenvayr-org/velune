import type { Metadata, Viewport } from "next";
import { Inter, Playfair_Display } from "next/font/google";
import type { ReactNode } from "react";
import QuickView from "@/components/catalog/QuickView";
import SiteFooter from "@/components/layout/SiteFooter";
import SiteHeader from "@/components/layout/SiteHeader";
import FloatingStylist from "@/components/stylist/FloatingStylist";
import AuthSync from "@/components/layout/AuthSync";
import StoreApiSync from "@/components/layout/StoreApiSync";
import StoreHydration from "@/components/layout/StoreHydration";
import ToastViewport from "@/components/ui/ToastViewport";
import { CAMPAIGN_WINTER, RUNWAY_HERO } from "@/lib/assets";
import "./globals.css";

const playfair = Playfair_Display({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--font-playfair",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://velune-ochre.vercel.app"),
  title: { default: "VÉLUNE — Luxury fashion, tailored by intelligence", template: "%s" },
  description:
    "VÉLUNE luxury tailoring with an AI styling atelier: virtual fitting room, personal stylist and runway looks. Frontend demo with simulated AI.",
  openGraph: {
    title: "VÉLUNE — Luxury fashion, tailored by intelligence",
    description: "Luxury tailoring with an AI styling atelier: virtual fitting room, personal stylist and runway looks.",
    url: "https://velune-ochre.vercel.app", siteName: "VÉLUNE", type: "website",
    images: [{ url: RUNWAY_HERO, alt: "VÉLUNE runway look in a crimson suit" }],
  },
  twitter: { card: "summary_large_image", title: "VÉLUNE", description: "Luxury tailoring with an AI styling atelier.", images: [RUNWAY_HERO] },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#111111",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${playfair.variable} ${inter.variable}`}>
      <head>
        <link rel="preload" as="image" href={CAMPAIGN_WINTER} fetchPriority="high" />
      </head>
      <body>
        <StoreHydration />
        <StoreApiSync />
        <AuthSync>
          <SiteHeader />
          {children}
          <SiteFooter />
        </AuthSync>
        <QuickView />
        <FloatingStylist />
        <ToastViewport />
      </body>
    </html>
  );
}
