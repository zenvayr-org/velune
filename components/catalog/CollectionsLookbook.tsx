"use client";

import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  CAMPAIGN_STYLIST,
  CAMPAIGN_SUMMER,
  CAMPAIGN_SUMMER_BAG,
  CAMPAIGN_WINTER,
} from "@/lib/assets";
import { bagCount, useVeluneStore } from "@/store/useVeluneStore";

export interface LookbookCollection {
  id: string;
  name: string;
  tagline: string;
  image: { src: string; alt: string; position?: string; filter?: string };
}

/**
 * Editorial lookbook (Prompt 03 / Image 2): 17% left navigation,
 * 49% main photograph, 34% secondary photograph on warm ivory.
 * Slides are the actual collections; photography pairs the approved
 * campaign crops with each collection's own imagery. The browsable
 * catalog (Image 3 grid) follows below in CatalogPage.
 */
const CAMPAIGN_PAIRS: { main: string; mainAlt: string; secondary: string; secondaryAlt: string }[] = [
  {
    main: CAMPAIGN_SUMMER,
    mainAlt: "Summer tailoring — ivory blazer and black skirt in a stone courtyard",
    secondary: CAMPAIGN_SUMMER_BAG,
    secondaryAlt: "The Lina bag in red leather, held detail",
  },
  {
    main: CAMPAIGN_WINTER,
    mainAlt: "Winter 26 — burgundy coat against a coastal mist landscape",
    secondary: CAMPAIGN_SUMMER_BAG,
    secondaryAlt: "Red leather bag detail",
  },
  {
    main: CAMPAIGN_STYLIST,
    mainAlt: "Scarlet sculpted suit against concrete",
    secondary: CAMPAIGN_SUMMER,
    secondaryAlt: "Summer tailoring editorial photograph",
  },
];

const LEFT_NAV: { href: string; label: string; group?: boolean }[] = [
  { href: "/new-arrivals", label: "New arrivals" },
  { href: "/women", label: "Women" },
  { href: "/men", label: "Men" },
  { href: "/collections", label: "Collections" },
  { href: "/atelier", label: "AI Atelier", group: true },
  { href: "/stylist", label: "Stylist" },
  { href: "/saved-looks", label: "Saved looks" },
];

export default function CollectionsLookbook({
  collections,
}: {
  collections: LookbookCollection[];
}) {
  const [index, setIndex] = useState(0);
  const bag = useVeluneStore((s) => s.bag);
  const setBagOpen = useVeluneStore((s) => s.setBagOpen);
  const user = useVeluneStore((s) => s.user);
  const count = bagCount(bag);
  const total = collections.length;
  if (total === 0) return null;
  const current = collections[Math.min(index, total - 1)];
  const pair = CAMPAIGN_PAIRS[index % CAMPAIGN_PAIRS.length];
  // First slides lead with approved campaign photography; later slides
  // use the collection's own image so every collection is represented.
  const main =
    index < CAMPAIGN_PAIRS.length
      ? { src: pair.main, alt: pair.mainAlt, position: "center", filter: undefined }
      : current.image;
  const secondary =
    index < CAMPAIGN_PAIRS.length
      ? { src: pair.secondary, alt: pair.secondaryAlt, position: "center", filter: undefined }
      : collections[(index + 1) % total].image;
  const href = `/collections?collection=${encodeURIComponent(current.name)}`;
  const step = (delta: number) =>
    setIndex((i) => (i + delta + total) % total);
  const pad = (n: number) => String(n).padStart(2, "0");

  return (
    <section aria-label="Collections lookbook" className="bg-ivory">
      <div className="grid lg:min-h-svh lg:grid-cols-[17%_49%_34%]">
        {/* Left navigation (desktop) */}
        <div className="hidden flex-col px-8 pt-10 pb-10 lg:flex xl:px-10">
          <Link href="/" aria-label="VÉLUNE home"
            className="font-display text-[34px] tracking-[0.08em] text-ink">
            VÉLUNE
          </Link>
          <nav aria-label="Lookbook" className="mt-14 flex flex-col items-start">
            {LEFT_NAV.map((item) => (
              <Link key={item.href} href={item.href}
                aria-current={item.href === "/collections" ? "page" : undefined}
                className={`py-1.5 text-[17px] transition duration-150 hover:underline hover:underline-offset-4 ${item.group ? "mt-9" : ""}`}>
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="mt-auto flex flex-col items-start pt-16">
            <button type="button"
              onClick={() => window.dispatchEvent(new Event("velune:open-search"))}
              className="cursor-pointer py-1.5 text-[17px] transition duration-150 hover:underline hover:underline-offset-4">
              Search
            </button>
            <button type="button" onClick={() => setBagOpen(true)}
              aria-label={`Shopping bag, ${count} items`}
              className="cursor-pointer py-1.5 text-[17px] transition duration-150 hover:underline hover:underline-offset-4">
              Bag ({count})
            </button>
            <Link href="/account"
              className="py-1.5 text-[15px] text-ink-soft transition duration-150 hover:underline hover:underline-offset-4">
              {user ? `Account · ${user.name}` : "Account"}
            </Link>
          </div>
        </div>

        {/* Main photograph */}
        <figure className="flex flex-col px-2.5 pt-[76px] sm:px-4 lg:px-0 lg:pt-0">
          <Link href={href} aria-label={`Shop ${current.name}`}
            className="relative block overflow-hidden bg-product">
            <div role="img" aria-label={main.alt}
              className="aspect-[4/5] w-full bg-cover bg-center sm:aspect-[3/4] lg:aspect-auto lg:h-[calc(100svh-64px)]"
              style={{
                backgroundImage: `url("${main.src}")`,
                backgroundPosition: main.position ?? "center",
                filter: main.filter,
              }} />
          </Link>
          <figcaption className="flex items-baseline gap-6 px-1 pt-3 pb-1 text-[15px] lg:px-0">
            <span>{pad(index + 1)}</span>
            <Link href={href} className="transition duration-150 hover:underline hover:underline-offset-4">
              {current.name}
            </Link>
          </figcaption>
        </figure>

        {/* Secondary photograph + lookbook navigation */}
        <div className="flex flex-col px-2.5 pb-10 sm:px-4 lg:px-10 lg:pt-8 lg:pb-10">
          <div className="flex items-center justify-end gap-8 pt-6 text-[15px] lg:pt-0">
            <span>Lookbook</span>
            <span aria-live="polite">{pad(index + 1)} — {pad(total)}</span>
            <span className="flex items-center gap-4">
              <button type="button" aria-label="Previous collection"
                onClick={() => step(-1)}
                className="cursor-pointer p-1 transition duration-150 hover:opacity-60">
                <ArrowLeft className="size-5" strokeWidth={1.5} />
              </button>
              <button type="button" aria-label="Next collection"
                onClick={() => step(1)}
                className="cursor-pointer p-1 transition duration-150 hover:opacity-60">
                <ArrowRight className="size-5" strokeWidth={1.5} />
              </button>
            </span>
          </div>
          <figure className="mx-auto mt-10 w-full max-w-[440px] lg:mt-auto lg:mb-auto">
            <Link href={href} aria-label={`Shop ${current.name}`}
              className="relative block overflow-hidden bg-product">
              <div role="img" aria-label={secondary.alt}
                className="aspect-[5/6] w-full bg-cover bg-center"
                style={{
                  backgroundImage: `url("${secondary.src}")`,
                  backgroundPosition: secondary.position ?? "center",
                  filter: secondary.filter,
                }} />
            </Link>
            <figcaption className="flex items-baseline justify-between gap-4 pt-3 text-[15px]">
              <span className="flex items-baseline gap-6">
                <span>{pad(((index + 1) % total) + 1)}</span>
                <span>{current.tagline || current.name}</span>
              </span>
              <Link href={href} aria-label={`Open ${current.name}`}
                className="shrink-0 p-1 transition duration-150 hover:opacity-60">
                <ArrowUpRight className="size-5" strokeWidth={1.5} />
              </Link>
            </figcaption>
          </figure>
          <div className="mt-10 flex flex-wrap gap-x-8 gap-y-2 lg:hidden">
            {collections.map((c, i) => (
              <button key={c.id} type="button" onClick={() => setIndex(i)}
                aria-pressed={i === index}
                className={`cursor-pointer py-1 text-[15px] transition duration-150 ${i === index ? "underline underline-offset-4" : "text-ink-soft"}`}>
                {c.name}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
