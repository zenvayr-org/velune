"use client";

import {
  ArrowRight,
  Camera,
  Heart,
  LoaderCircle,
  Plus,
  X,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CAMPAIGN_STYLIST, COLOURWAY_FILTERS, RUNWAY_HERO } from "@/lib/assets";
import { money } from "@/lib/format";
import { lookTotal, mockLooks, productById } from "@/lib/mock-data";
import { STORE_API_ENABLED, classifyAiFailure } from "@/lib/api/store-client";
import { addLookAtomic } from "@/lib/api/server-state";
import { useCatalog } from "@/lib/useCatalog";
import { useVeluneStore } from "@/store/useVeluneStore";

const PROMPT_MATCH: [RegExp, string][] = [
  [/navy|midnight|dark|blue|formal|office|evening/i, "midnight"],
  [/plum|purple|berry|gallery|pink|violet/i, "plum"],
  [/scarlet|red|crimson|bold|fashion week/i, "scarlet"],
];

/**
 * AI Atelier (Prompt 05 / Image 4 split-screen): left visual preview,
 * right opaque white workspace. Preset Scarlet/Midnight/Plum
 * colourways, local photo preview, prompt + generate, Original/AI
 * try-on toggle, saved looks. Simulated preset preview only: no real
 * AI generation, photos never leave the device.
 */
export default function Atelier() {
  const searchParams = useSearchParams();
  const initialLook = searchParams.get("look");
  const addToBag = useVeluneStore((s) => s.addToBag);
  const setBagOpen = useVeluneStore((s) => s.setBagOpen);
  const setQuickViewId = useVeluneStore((s) => s.setQuickViewId);
  const savedLooks = useVeluneStore((s) => s.savedLooks);
  const toggleSavedLook = useVeluneStore((s) => s.toggleSavedLook);
  const savedOutfits = useVeluneStore((s) => s.savedOutfits);
  const saveOutfit = useVeluneStore((s) => s.saveOutfit);
  const notify = useVeluneStore((s) => s.notify);

  const [lookId, setLookId] = useState(() => mockLooks.some((l) => l.id === initialLook) ? (initialLook as string) : "scarlet");
  const [mode, setMode] = useState<"original" | "tryon">("tryon");
  const [prompt, setPrompt] = useState(mockLooks[0].prompt);
  const [generating, setGenerating] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | undefined>();
  const [size, setSize] = useState("M");
  const [adding, setAdding] = useState(false);
  const catalog = useCatalog();
  // API mode: Shop-the-Look pieces/prices/variants are the real catalog;
  // the runway picture stays a labelled preset preview (7.3).
  const catalogProduct = (id: string) =>
    STORE_API_ENABLED ? catalog.find((p) => p.id === id) : productById(id);
  const fileRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const look = mockLooks.find((l) => l.id === lookId) ?? mockLooks[0];
  const total = STORE_API_ENABLED
    ? look.productIds.reduce(
        (sum, id) => sum + (catalogProduct(id)?.price ?? 0), 0)
    : lookTotal(look);
  const saved = savedLooks.includes(look.id);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  useEffect(
    () => () => {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
    },
    [photoUrl],
  );

  const variantFor = (productId: string) => {
    const product = catalogProduct(productId);
    if (!product) return undefined;
    const orderable = product.variants.filter((v) => v.stock > 0);
    return (
      orderable.find(
        (v) => v.color.toLowerCase() === look.name.toLowerCase() && v.size === size,
      ) ??
      orderable.find((v) => v.size === size) ??
      orderable.find(
        (v) => v.color.toLowerCase() === look.name.toLowerCase(),
      ) ??
      orderable[0] ??
      product.variants[0]
    );
  };

  const chooseLook = (id: string, updatePrompt = true) => {
    const next = mockLooks.find((l) => l.id === id) ?? mockLooks[0];
    setLookId(next.id);
    setMode("tryon");
    if (updatePrompt) setPrompt(next.prompt);
  };

  const generate = (nextId?: string) => {
    if (generating) return;
    setGenerating(true);
    timer.current = setTimeout(() => {
      const index = mockLooks.findIndex((l) => l.id === lookId);
      chooseLook(nextId ?? mockLooks[(index + 1) % mockLooks.length].id);
      setGenerating(false);
      notify("Look generated (simulated)", "Preset colourway preview — no real AI generation yet.");
    }, 900);
  };

  const submitPrompt = (event: FormEvent) => {
    event.preventDefault();
    const match = PROMPT_MATCH.find(([pattern]) => pattern.test(prompt));
    generate(match?.[1]);
  };

  const onPhoto = (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 10 * 1024 * 1024) {
      setPhotoError("Choose a JPG, PNG or WebP image under 10 MB.");
      return;
    }
    setPhotoError(undefined);
    setPhotoUrl(URL.createObjectURL(file));
    setMode("original");
    notify("Photo added", "Preview only — your photo stays on this device.");
  };

  const addLookToBag = async () => {
    if (adding) return; // double-submit guard
    const items = look.productIds.flatMap((id) => {
      const variant = variantFor(id);
      return variant ? [{ sku: variant.id, quantity: 1 }] : [];
    });
    if (STORE_API_ENABLED) {
      setAdding(true);
      try {
        // Atomic: whole look or none, server prices/stock (7.3).
        await addLookAtomic(items);
        notify("Look added to bag", `${look.name} · ${money(total)}`);
        setBagOpen(true);
      } catch (err) {
        notify("Look not added", classifyAiFailure(err).message);
      } finally {
        setAdding(false);
      }
      return;
    }
    look.productIds.forEach((id) => {
      const variant = variantFor(id);
      if (variant) addToBag(id, variant.id);
    });
    notify("Look added to bag", `${look.name} · ${money(total)}`);
    setBagOpen(true);
  };

  const saveLook = () => {
    toggleSavedLook(look.id);
    if (!saved) {
      saveOutfit({
        title: `${look.name} Atelier look`,
        productIds: look.productIds,
        variantIds: look.productIds
          .map((id) => variantFor(id)?.id)
          .filter((id): id is string => Boolean(id)),
        total,
        source: "atelier",
      });
    }
    notify(saved ? "Removed from saved looks" : "Saved look", `${look.name} · ${money(total)}`);
  };

  const lookIndex = mockLooks.findIndex((l) => l.id === look.id);
  const stepLook = (delta: number) =>
    chooseLook(mockLooks[(lookIndex + delta + mockLooks.length) % mockLooks.length].id);

  return (
    <main className="overflow-x-clip bg-white pt-[68px]">
      <section className="grid lg:h-[calc(100svh-68px)] lg:grid-cols-[58%_42%]">
        {/* Left visual preview */}
        <div className="relative min-h-[56svh] overflow-hidden bg-product lg:min-h-0">
          <div
            aria-hidden
            className="absolute inset-0 bg-cover bg-[center_14%] transition-[filter] duration-300"
            style={{
              backgroundImage: `url("${mode === "tryon" && look.id === "scarlet" ? CAMPAIGN_STYLIST : RUNWAY_HERO}")`,
              filter: mode === "tryon" ? COLOURWAY_FILTERS[look.id] : undefined,
            }}
          />
          {mode === "original" && photoUrl && (
            <div
              role="img"
              aria-label="Your photo, original view"
              className="absolute inset-0 bg-cover bg-center"
              style={{ backgroundImage: `url("${photoUrl}")` }}
            />
          )}
          {generating && (
            <div className="absolute inset-0 z-20 grid place-items-center bg-white/70" role="status">
              <p className="flex items-center gap-3 border border-line bg-white px-6 py-3.5 text-sm font-medium">
                <LoaderCircle className="size-5 animate-spin" strokeWidth={1.6} />
                Composing your {look.name.toLowerCase()} look… (simulated)
              </p>
            </div>
          )}
          {mode === "tryon" && (
            <>
              <button
                type="button"
                aria-label="View sculpted blazer"
                onClick={() => setQuickViewId("sculpted-blazer")}
                className="absolute top-[30%] left-[56%] z-10 grid size-6 cursor-pointer place-items-center rounded-full border-2 border-white bg-ink/40 transition hover:bg-crimson"
              >
                <span aria-hidden className="size-1.5 rounded-full bg-white" />
              </button>
              <button
                type="button"
                aria-label="View mini tote"
                onClick={() => setQuickViewId("mini-tote")}
                className="absolute top-[62%] left-[38%] z-10 grid size-6 cursor-pointer place-items-center rounded-full border-2 border-white bg-ink/40 transition hover:bg-crimson"
              >
                <span aria-hidden className="size-1.5 rounded-full bg-white" />
              </button>
            </>
          )}
          <div className="absolute bottom-6 left-6 z-10 flex items-center gap-4 text-white sm:left-10">
            <span className="text-sm">
              Look {String(lookIndex + 1).padStart(2, "0")} /{" "}
              {String(mockLooks.length).padStart(2, "0")}
            </span>
            <button type="button" aria-label="Previous look" onClick={() => stepLook(-1)}
              className="cursor-pointer p-1 text-lg transition hover:opacity-70">←</button>
            <button type="button" aria-label="Next look" onClick={() => stepLook(1)}
              className="cursor-pointer p-1 text-lg transition hover:opacity-70">→</button>
          </div>
          <div
            role="group"
            aria-label="Preview mode"
            className="absolute right-6 bottom-6 z-10 flex border border-line bg-white p-1 sm:right-10"
          >
            {([["original", "Original"], ["tryon", "AI try-on"]] as const).map(
              ([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={mode === value}
                  onClick={() => setMode(value)}
                  className={`h-9 cursor-pointer px-4 text-sm font-medium whitespace-nowrap transition ${
                    mode === value ? "bg-ink text-white" : "text-ink-soft hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ),
            )}
          </div>
        </div>

        {/* Right workspace — fully opaque white */}
        <div className="min-h-0 min-w-0 overflow-y-auto bg-white px-6 py-6 sm:px-8 lg:h-full">
          <h1 className="text-[30px] font-normal tracking-[-0.01em] sm:text-[34px]">
            Virtual fitting room
          </h1>
          <p className="mt-2 border-b border-ink pb-4 text-[13px] leading-relaxed text-ink-muted">
            Simulated preset preview — no real AI generation or garment
            fitting yet. Your photo never leaves this device.
          </p>

          {/* Photo */}
          <div className="flex items-center gap-4 border-b border-line py-4">
            <div
              role="img"
              aria-label={photoUrl ? "Your uploaded photo preview" : "Placeholder portrait"}
              className="aspect-[3/4] w-16 shrink-0 bg-product bg-cover bg-[center_18%]"
              style={{
                backgroundImage: `url("${photoUrl ?? CAMPAIGN_STYLIST}")`,
                backgroundPosition: photoUrl ? "center" : "center 18%",
              }}
            />
            <div className="min-w-0">
              <p className="text-[15px] font-medium">Your photo</p>
              <div className="mt-1 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex cursor-pointer items-center gap-1.5 text-sm underline underline-offset-4 transition hover:text-crimson"
                >
                  <Camera className="size-4" strokeWidth={1.5} />
                  {photoUrl ? "Change" : "Upload photo"}
                </button>
                {photoUrl && (
                  <button
                    type="button"
                    onClick={() => { setPhotoUrl(null); setMode("tryon"); }}
                    className="inline-flex cursor-pointer items-center gap-1 text-sm text-ink-muted transition hover:text-crimson"
                  >
                    <X className="size-4" strokeWidth={1.5} /> Remove
                  </button>
                )}
              </div>
              <p className="mt-1 text-[12px] text-ink-muted">Local preview only — never uploaded.</p>
              {photoError && (
                <p role="alert" className="mt-1 text-[12px] text-crimson">{photoError}</p>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              aria-label="Upload your photo"
              onChange={(e) => { onPhoto(e.target.files?.[0]); e.target.value = ""; }}
            />
          </div>

          {/* Prompt + colourways */}
          <form onSubmit={submitPrompt} className="flex items-center gap-2 border-b border-ink">
            <label className="sr-only" htmlFor="atelier-prompt">Describe a look</label>
            <input
              id="atelier-prompt"
              value={prompt}
              maxLength={120}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="A bold look for fashion week"
              className="h-12 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-muted/70"
            />
            <button
              type="submit"
              aria-label="Preview a matching look"
              disabled={generating}
              className="grid size-11 shrink-0 cursor-pointer place-items-center text-ink transition hover:text-crimson disabled:opacity-50"
            >
              <ArrowRight className="size-5" strokeWidth={1.5} />
            </button>
          </form>
          <div className="flex flex-wrap items-center gap-2 py-4">
            <div className="flex gap-2" role="group" aria-label="Look colourway">
              {mockLooks.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={item.id === lookId}
                  onClick={() => chooseLook(item.id)}
                  className={`inline-flex h-10 cursor-pointer items-center gap-2 border px-3.5 text-sm transition ${
                    item.id === lookId ? "border-ink bg-ink text-white" : "border-line hover:border-ink"
                  }`}
                >
                  <span aria-hidden className="size-3 rounded-full border border-white/70" style={{ background: item.swatch }} />
                  {item.name}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => generate()}
              disabled={generating}
              className="inline-flex h-10 cursor-pointer items-center text-sm underline underline-offset-4 transition hover:text-crimson disabled:opacity-50"
            >
              Generate another look
            </button>
          </div>

          {/* Shop the look */}
          <h2 className="border-t border-line pt-4 text-[18px] font-medium">Shop the look</h2>
          <p className="mt-1 text-[13px] text-ink-muted">
            {mode === "original"
              ? `Original scarlet look shown · ${look.name} selected for AI try-on`
              : `${look.name} colourway · preset preview`}
          </p>
          <ul>
            {look.productIds.map((id) => {
              const product = catalogProduct(id);
              if (!product) return null;
              const image = product.images[0];
              const variant = variantFor(id);
              return (
                <li key={id} className="flex min-w-0 items-center gap-4 border-b border-line py-3.5 last:border-0">
                  <Link
                    href={`/products/${product.slug}`}
                    aria-label={`View ${product.name}`}
                    className="aspect-[3/4] w-[72px] shrink-0 bg-product bg-cover bg-center sm:w-[88px]"
                    style={{
                      backgroundImage: `url("${image.src}")`,
                      backgroundSize: image.crop?.size ?? "cover",
                      backgroundPosition: image.crop?.position ?? "center",
                      filter: product.category === "Accessories" ? image.filter : COLOURWAY_FILTERS[look.id],
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <Link href={`/products/${product.slug}`} className="text-[16px] font-medium leading-tight transition hover:text-crimson">
                      {product.name}
                    </Link>
                    <p className="pt-0.5 text-[13px] text-ink-muted">
                      {variant ? `${variant.color} · ${variant.size}` : ""}
                    </p>
                  </div>
                  <p className="text-[15px]">{money(product.price)}</p>
                  <button
                    type="button"
                    aria-label={`Add ${product.name} to bag`}
                    disabled={adding}
                    onClick={() => {
                      if (!variant) return;
                      if (STORE_API_ENABLED) {
                        setAdding(true);
                        void addLookAtomic([{ sku: variant.id, quantity: 1 }])
                          .then(() => notify("Added to bag", `${product.name} · ${variant.color}`))
                          .catch((err) => notify("Not added", classifyAiFailure(err).message))
                          .finally(() => setAdding(false));
                      } else {
                        addToBag(id, variant.id);
                        notify("Added to bag", `${product.name} · ${variant.color ?? look.name}`);
                      }
                    }}
                    className="grid size-9 shrink-0 cursor-pointer place-items-center text-ink transition hover:text-crimson"
                  >
                    <Plus className="size-5" strokeWidth={1.5} />
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="flex items-center gap-1.5 pt-4" role="group" aria-label="Your size">
            <span className="text-[13px] text-ink-muted">Size</span>
            {["XS", "S", "M", "L", "XL"].map((s) => (
              <button key={s} type="button" aria-pressed={size === s}
                onClick={() => setSize(s)}
                className={`h-9 min-w-10 cursor-pointer border px-2.5 text-[13px] font-medium transition ${size === s ? "border-ink bg-ink text-white" : "border-line hover:border-ink"}`}>
                {s}
              </button>
            ))}
          </div>
          <p className="pt-3 text-[12px] leading-relaxed text-ink-muted">
            The preview is a preset colourway, not a generated try-on.{" "}
            {STORE_API_ENABLED
              ? "Pieces are real catalog products at server prices."
              : "Pieces and prices are from the demo catalog."}
          </p>
          <div className="flex gap-2.5 pt-4 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              disabled={adding}
              onClick={() => void addLookToBag()}
              className="flex h-[52px] min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-[2px] bg-espresso px-5 text-[15px] font-medium text-white transition hover:bg-crimson disabled:opacity-50"
            >
              {adding ? "Adding look…" : `Add look to bag — ${money(total)}`}
            </button>
            <button
              type="button"
              aria-pressed={saved}
              aria-label={saved ? "Saved look" : "Save this look"}
              onClick={saveLook}
              className={`grid size-[52px] shrink-0 cursor-pointer place-items-center border transition ${saved ? "border-crimson bg-crimson text-white" : "border-ink hover:bg-ivory"}`}
            >
              <Heart className={`size-5 ${saved ? "fill-white" : ""}`} strokeWidth={1.5} />
            </button>
          </div>

          {/* Saved strip */}
          <div className="border-t border-line pt-5 pb-4">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-[18px] font-medium">Saved looks</h2>
              <Link href="/saved-looks" className="text-sm underline underline-offset-4 transition hover:text-crimson">
                View all
              </Link>
            </div>
            {savedLooks.length === 0 && savedOutfits.length === 0 ? (
              <p className="pt-2 text-sm leading-relaxed text-ink-soft">
                Nothing saved yet. Choose a colourway and save the look — it
                stays on this device.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2 pt-3">
                {mockLooks
                  .filter((item) => savedLooks.includes(item.id))
                  .map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => chooseLook(item.id)}
                      className="inline-flex cursor-pointer items-center gap-2 border border-line py-2 pr-4 pl-2.5 text-sm font-medium transition hover:border-ink"
                    >
                      <span aria-hidden className="size-5 rounded-full" style={{ background: item.swatch }} />
                      {item.name} look · {money(lookTotal(item))}
                    </button>
                  ))}
                {savedOutfits
                  .filter((o) => o.source === "atelier")
                  .slice(0, 4)
                  .map((outfit) => (
                    <Link
                      key={outfit.id}
                      href="/saved-looks"
                      className="inline-flex items-center border border-line px-4 py-2 text-sm font-medium transition hover:border-ink"
                    >
                      {outfit.title} · {money(outfit.total)}
                    </Link>
                  ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
