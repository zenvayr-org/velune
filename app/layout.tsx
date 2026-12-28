import type { Metadata, Viewport } from "next";
import { Inter, Playfair_Display } from "next/font/google";
import type { ReactNode } from "react";
import QuickView from "@/components/catalog/QuickView";
import SiteFooter from "@/components/layout/SiteFooter";
import SiteHeader from "@/components/layout/SiteHeader";
import FloatingStylist from "@/components/stylist/FloatingStylist";
import StoreHydration from "@/components/layout/StoreHydration";
import ToastViewport from "@/components/ui/ToastViewport";
import { RUNWAY_HERO } from "@/lib/assets";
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
  title: "VÉLUNE — Luxury fashion, tailored by intelligence",
  description:
    "VÉLUNE luxury tailoring with an AI styling atelier: virtual fitting room, personal stylist and runway looks.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#eadce8",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${playfair.variable} ${inter.variable}`}>
      <head>
        <link rel="preload" as="image" href={RUNWAY_HERO} fetchPriority="high" />
      </head>
      <body>
        <StoreHydration />
        <SiteHeader />
        {children}
        <SiteFooter />
        <QuickView />
        <FloatingStylist />
        <ToastViewport />
      </body>
    </html>
  );
}
