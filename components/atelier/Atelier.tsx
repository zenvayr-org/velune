"use client";

import {
  ArrowRight,
  Camera,
  Heart,
  LoaderCircle,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { COLOURWAY_FILTERS, RUNWAY_HERO } from "@/lib/assets";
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
 * AI Atelier (Step 5): the reference Virtual Fitting Room reproduced in
 * React — runway stage, frosted glass panels, garment hotspots, Shop
 * the Look $520, preset Scarlet/Midnight/Plum colourways, local photo
 * preview, prompt + generate, Original/AI try-on toggle, saved looks.
 * Simulated preset preview only: no real AI generation, photos never
 * leave the device.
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

  return (
    <main className="overflow-x-clip">
      <section className="relative overflow-hidden">
        {/* Runway stage */}
        <div
          aria-hidden
          className="absolute inset-0 animate-pulse bg-[#e6d2df] bg-cover bg-[center_6%] transition-[filter] duration-700"
          style={{
            backgroundImage: `url("${RUNWAY_HERO}")`,
            filter:
              mode === "tryon" ? COLOURWAY_FILTERS[look.id] : "saturate(0.55) brightness(1.05)",
          }}
        />
        <div
          aria-hidden
          className="absolute inset-0 bg-gradient-to-r from-blush-100/70 via-transparent to-blush-100/40"
        />
        {generating && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-blush-100/40 backdrop-blur-[2px]" role="status">
            <p className="glass-panel flex items-center gap-3 rounded-full px-6 py-3.5 text-sm font-medium">
              <LoaderCircle className="size-5 animate-spin" strokeWidth={1.8} />
              Composing your {look.name.toLowerCase()} look… (simulated)
            </p>
          </div>
        )}

        <div className="relative mx-auto grid w-full max-w-[1600px] gap-8 px-4 pt-36 pb-28 sm:px-6 lg:min-h-[100svh] lg:grid-cols-[minmax(320px,1fr)_1.15fr_380px] lg:items-center lg:px-10 lg:pt-36">
          {/* Left: title, photo, prompt */}
          <div className="relative z-10 max-w-xl">
            <p className="eyebrow text-ink-soft">AI styling studio</p>
            <h1 className="display-title mt-3 text-[56px] sm:text-[84px]">
              Virtual
              <span className="display-italic block">Fitting Room</span>
            </h1>
            <p className="glass-soft mt-5 inline-block rounded-full px-4 py-2 text-[12px] text-ink-soft">
              Simulated preset preview — no real AI generation or garment
              fitting yet. Your photo never leaves this device.
            </p>

            <div className="glass-panel mt-7 flex items-center gap-5 rounded-[1.5rem] p-4">
              <div
                role="img"
                aria-label={photoUrl ? "Your uploaded photo preview" : "Placeholder portrait"}
                className="aspect-[4/5] w-24 shrink-0 rounded-2xl bg-cover bg-[center_20%]"
                style={{
                  backgroundImage: `url("${photoUrl ?? RUNWAY_HERO}")`,
                  backgroundPosition: photoUrl ? "center" : "50% 12%",
                  backgroundSize: photoUrl ? "cover" : "340% auto",
                }}
              />
              <div>
                <p className="font-display text-[24px]">Your photo</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium underline-offset-4 transition hover:text-crimson hover:underline"
                  >
                    <Camera className="size-4" strokeWidth={1.7} />
                    {photoUrl ? "Change" : "Upload photo"}
                  </button>
                  {photoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoUrl(null);
                        setMode("tryon");
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 text-sm text-ink-muted transition hover:text-crimson"
                    >
                      <X className="size-4" strokeWidth={1.7} /> Remove
                    </button>
                  )}
                </div>
                <p className="mt-1.5 text-[12px] text-ink-muted">
                  Local preview only — never uploaded.
                </p>
                {photoError && (
                  <p role="alert" className="mt-1.5 text-[12px] text-crimson">{photoError}</p>
                )}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                aria-label="Upload your photo"
                onChange={(e) => {
                  onPhoto(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>

            <form onSubmit={submitPrompt} className="glass-panel mt-4 flex items-center gap-2 rounded-full p-1.5">
              <label className="sr-only" htmlFor="atelier-prompt">Describe a look</label>
              <input
                id="atelier-prompt"
                value={prompt}
                maxLength={120}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="A bold look for fashion week"
                className="h-11 w-full bg-transparent px-4 text-[15px] outline-none placeholder:text-ink-muted/70"
              />
              <button
                type="submit"
                aria-label="Preview a matching look"
                disabled={generating}
                className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-ink text-ivory transition hover:bg-crimson disabled:opacity-50"
              >
                <ArrowRight className="size-5" strokeWidth={1.8} />
              </button>
            </form>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => generate()}
                disabled={generating}
                className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full bg-ink px-6 text-sm font-medium text-ivory transition hover:bg-crimson disabled:opacity-50"
              >
                <Sparkles className="size-4" strokeWidth={1.7} />
                Generate another look
              </button>
              <div className="flex gap-2" role="group" aria-label="Look colourway">
                {mockLooks.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={item.id === lookId}
                    onClick={() => chooseLook(item.id)}
                    className={`inline-flex h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-sm transition ${
                      item.id === lookId ? "bg-ink text-ivory" : "glass-soft hover:bg-white/70"
                    }`}
                  >
                    <span aria-hidden className="size-3.5 rounded-full border border-white/70" style={{ background: item.swatch }} />
                    {item.name}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Centre: model space with hotspots (desktop) */}
          <div className="relative hidden min-h-[560px] lg:block" aria-hidden={mode === "original"}>
            {mode === "tryon" && (
              <>
                <button
                  type="button"
                  aria-label="View sculpted blazer"
                  onClick={() => setQuickViewId("sculpted-blazer")}
                  className="absolute top-[27%] left-[58%] z-10 grid size-6 cursor-pointer place-items-center rounded-full border-2 border-white bg-ink/30 backdrop-blur transition hover:scale-125 hover:bg-crimson"
                >
                  <span aria-hidden className="size-1.5 rounded-full bg-white" />
                </button>
                <button
                  type="button"
                  aria-label="View mini tote"
                  onClick={() => setQuickViewId("mini-tote")}
                  className="absolute top-[61%] left-[34%] z-10 grid size-6 cursor-pointer place-items-center rounded-full border-2 border-white bg-ink/30 backdrop-blur transition hover:scale-125 hover:bg-crimson"
                >
                  <span aria-hidden className="size-1.5 rounded-full bg-white" />
                </button>
              </>
            )}
            {mode === "original" && photoUrl && (
              <div
                role="img"
                aria-label="Your photo, original view"
                className="glass-panel absolute top-1/2 left-1/2 aspect-[3/4] w-[320px] -translate-x-1/2 -translate-y-1/2 rounded-[1.8rem] bg-cover bg-center p-0"
                style={{ backgroundImage: `url("${photoUrl}")` }}
              />
            )}
          </div>

          {/* Mobile original photo */}
          {mode === "original" && photoUrl && (
            <div
              role="img"
              aria-label="Your photo, original view"
              className="glass-panel relative z-10 aspect-[3/4] w-full max-w-sm rounded-[1.8rem] bg-cover bg-center lg:hidden"
              style={{ backgroundImage: `url("${photoUrl}")` }}
            />
          )}

          {/* Right: Shop the look */}
          <aside aria-labelledby="shop-look-title" className="glass-panel relative z-10 rounded-[1.8rem] p-6 sm:p-7">
            <h2 id="shop-look-title" className="font-display text-[34px] leading-none">
              Shop the look
            </h2>
            <p className="mt-2 text-[13px] text-ink-muted">
              {mode === "original"
                ? `Original scarlet look shown · ${look.name} selected for AI try-on`
                : `${look.name} colourway · preset preview`}
            </p>
            <ul className="mt-4">
              {look.productIds.map((id) => {
                const product = catalogProduct(id);
                if (!product) return null;
                const image = product.images[0];
                const variant = variantFor(id);
                return (
                  <li key={id} className="flex items-center gap-4 border-b hairline py-3.5 last:border-0">
                    <Link
                      href={`/products/${product.slug}`}
                      aria-label={`View ${product.name}`}
                      className="glass-soft aspect-[156/148] w-[72px] shrink-0 rounded-xl bg-cover bg-center"
                      style={{
                        backgroundImage: `url("${image.src}")`,
                        backgroundSize: image.crop?.size ?? "cover",
                        backgroundPosition: image.crop?.position ?? "center",
                        filter:
                          product.category === "Accessories"
                            ? image.filter
                            : COLOURWAY_FILTERS[look.id],
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <Link href={`/products/${product.slug}`} className="font-display text-[19px] leading-tight transition hover:text-crimson">
                        {product.name}
                      </Link>
                      <p className="text-[12px] tracking-wide text-ink-muted">
                        {variant ? `${variant.color} · ${variant.size}` : ""}
                      </p>
                      <p className="mt-0.5 text-sm">{money(product.price)}</p>
                    </div>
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
                      className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full bg-ink text-ivory transition hover:bg-crimson"
                    >
                      <Plus className="size-4" strokeWidth={1.8} />
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="mt-4 flex items-center gap-1.5" role="group" aria-label="Your size">
              <span className="text-[12px] tracking-wide text-ink-muted">Size:</span>
              {["XS", "S", "M", "L", "XL"].map((s) => (
                <button key={s} type="button" aria-pressed={size === s}
                  onClick={() => setSize(s)}
                  className={`h-8 cursor-pointer rounded-full px-3 text-[13px] font-medium transition ${size === s ? "bg-ink text-ivory" : "glass-soft hover:bg-white/80"}`}>
                  {s}
                </button>
              ))}
            </div>
            <p className="mt-3 text-[12px] text-ink-muted">
              The runway picture is a preset colourway preview, not a
              generated try-on. {STORE_API_ENABLED
                ? "The pieces below are real catalog products at server prices."
                : "Pieces and prices are from the demo catalog."}
            </p>
            <button
              type="button"
              disabled={adding}
              onClick={() => void addLookToBag()}
              className="mt-5 flex h-[52px] w-full cursor-pointer items-center justify-between rounded-full bg-ink px-6 text-[15px] font-medium text-ivory transition hover:bg-crimson disabled:opacity-50"
            >
              <span>{adding ? "Adding look…" : "Add look to bag"}</span>
              <span>{money(total)}</span>
            </button>
            <button
              type="button"
              aria-pressed={saved}
              onClick={saveLook}
              className={`mt-3 flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full text-sm font-medium transition ${
                saved ? "bg-crimson text-ivory" : "glass-soft hover:bg-white/70"
              }`}
            >
              <Heart className={`size-4 ${saved ? "fill-ivory" : ""}`} strokeWidth={1.6} />
              {saved ? "Saved look" : "Save this look"}
            </button>
          </aside>
        </div>

        {/* Original / AI try-on toggle */}
        <div
          role="group"
          aria-label="Preview mode"
          className="glass-panel absolute bottom-8 left-1/2 z-10 flex -translate-x-1/2 rounded-full p-1.5"
        >
          {(
            [
              ["original", "Original"],
              ["tryon", "AI try-on"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => setMode(value)}
              className={`h-10 cursor-pointer rounded-full px-6 text-sm font-medium whitespace-nowrap transition ${
                mode === value ? "bg-white text-ink shadow-lift" : "text-ink-soft hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Saved looks strip */}
      <section className="mx-auto w-full max-w-[1600px] px-4 py-14 sm:px-6 lg:px-10" aria-label="Saved looks">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="display-title text-[38px] sm:text-[50px]">
            Saved <span className="display-italic">looks</span>
          </h2>
          <Link href="/saved-looks" className="text-sm font-medium underline-offset-4 transition hover:text-crimson hover:underline">
            View all saved looks
          </Link>
        </div>
        {savedLooks.length === 0 && savedOutfits.length === 0 ? (
          <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-ink-soft">
            Nothing saved yet. Choose a colourway above and save the look —
            it stays on this device for your next visit.
          </p>
        ) : (
          <div className="mt-7 flex flex-wrap gap-3">
            {mockLooks
              .filter((item) => savedLooks.includes(item.id))
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => chooseLook(item.id)}
                  className="glass-panel inline-flex cursor-pointer items-center gap-2.5 rounded-full py-2.5 pr-5 pl-3 text-sm font-medium transition hover:bg-white/60"
                >
                  <span aria-hidden className="size-6 rounded-full border border-white/80" style={{ background: item.swatch }} />
                  {item.name} look · {money(lookTotal(item))}
                </button>
              ))}
            {savedOutfits
              .filter((o) => o.source === "stylist")
              .slice(0, 4)
              .map((outfit) => (
                <Link
                  key={outfit.id}
                  href="/saved-looks"
                  className="glass-panel inline-flex items-center gap-2.5 rounded-full px-5 py-2.5 text-sm font-medium transition hover:bg-white/60"
                >
                  <Sparkles className="size-4 text-crimson" strokeWidth={1.6} />
                  {outfit.title} · {money(outfit.total)}
                </Link>
              ))}
          </div>
        )}
        <p className="mt-10 text-[12px] text-ink-muted">
          Demo disclosure: colourways are preset filters over the supplied
          runway artwork. Real virtual try-on arrives with the AI backend
          phase; nothing here generates or alters your photo.
        </p>
      </section>
    </main>
  );
}
