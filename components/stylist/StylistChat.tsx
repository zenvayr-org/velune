"use client";

import { ArrowRight, Heart, Plus, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  EMPTY_PREFERENCES,
  STYLIST_SUGGESTIONS,
  createStylistService,
  type StylistMessage,
  type StylistPreferences,
} from "@/lib/ai/stylist-service";
import {
  STORE_API_ENABLED,
  aiStylistApi,
  classifyAiFailure,
  type StylistOutfit,
} from "@/lib/api/store-client";
import { addLookAtomic } from "@/lib/api/server-state";
import { money } from "@/lib/format";
import { mockProducts, productById } from "@/lib/mock-data";
import { useVeluneStore } from "@/store/useVeluneStore";

const STORAGE_KEY = "velune-stylist-v1";
const service = createStylistService(mockProducts);

const WELCOME: StylistMessage = {
  role: "stylist",
  text: STORE_API_ENABLED
    ? "Bonjour — I am your VÉLUNE stylist. I compose looks from the live catalog and honour your budget exactly. Tell me the occasion, colours, size or budget."
    : "Bonjour — I am your VÉLUNE stylist (simulated demo). Tell me the occasion, colours, size or budget, and I will compose a look from the collection.",
};

/** API-mode outfit attached to a stylist message (DB prices/stock). */
interface ApiOutfitMessage extends StylistMessage {
  outfit?: StylistOutfit;
  modeLabel?: string;
}

const PREFERENCE_GROUPS: { label: string; options: string[] }[] = [
  { label: "Occasion", options: ["Wedding", "Business meeting", "Gallery opening", "Evening"] },
  { label: "Budget", options: ["Under $500", "Under $700"] },
  { label: "Colour", options: ["Scarlet", "Midnight", "Plum"] },
  { label: "For", options: ["For men", "For women"] },
];

/**
 * AI stylist chat (Step 6): rule-based mock engine behind the
 * StylistService abstraction, typing indicator, suggested prompts,
 * preference chips, locally persisted history, outfit recommendations
 * with add-to-bag / save-outfit. Labelled simulated demo.
 */
export default function StylistChat({ compact = false }: { compact?: boolean }) {
  const addToBag = useVeluneStore((s) => s.addToBag);
  const setBagOpen = useVeluneStore((s) => s.setBagOpen);
  const saveOutfit = useVeluneStore((s) => s.saveOutfit);
  const notify = useVeluneStore((s) => s.notify);

  const [messages, setMessages] = useState<ApiOutfitMessage[]>([WELCOME]);
  const [preferences, setPreferences] =
    useState<StylistPreferences>(EMPTY_PREFERENCES);
  const [suggestions, setSuggestions] = useState<string[]>(STYLIST_SUGGESTIONS);
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [chosenSku, setChosenSku] = useState<Record<string, string>>({});
  const [removedSku, setRemovedSku] = useState<Record<string, boolean>>({});
  const [lastFailed, setLastFailed] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // Deferred so the first client render matches the server HTML.
    const load = setTimeout(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const data = JSON.parse(raw) as {
          messages?: StylistMessage[];
          preferences?: StylistPreferences;
        };
        if (Array.isArray(data.messages) && data.messages.length) {
          setMessages(data.messages.slice(-40));
        }
        if (data.preferences) {
          setPreferences({ ...EMPTY_PREFERENCES, ...data.preferences });
        }
      }
    } catch {
      // Corrupt history is ignored; the welcome message stands.
    }
    setLoaded(true);
    }, 0);
    return () => clearTimeout(load);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ messages: messages.slice(-40), preferences }),
      );
    } catch {
      // Storage full/blocked: chat still works for the session.
    }
  }, [messages, preferences, loaded]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, typing]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const preferenceSummary = useMemo(() => {
    const parts: string[] = [];
    if (preferences.occasion) parts.push(preferences.occasion);
    if (preferences.colours.length) parts.push(preferences.colours.join(", "));
    if (preferences.budget) parts.push(`under $${preferences.budget}`);
    if (preferences.size) parts.push(`size ${preferences.size}`);
    if (preferences.gender) parts.push(preferences.gender);
    return parts;
  }, [preferences]);

  const send = (raw: string) => {
    const text = raw.trim();
    if (!text || typing) return;
    const history = [...messages, { role: "user" as const, text }];
    setMessages(history);
    setInput("");
    setTyping(true);
    timer.current = setTimeout(async () => {
      if (STORE_API_ENABLED) {
        try {
          const reply = await aiStylistApi.reply(text, {
            occasion: preferences.occasion,
            gender: preferences.gender,
            colors: preferences.colours,
            sizes: preferences.size ? [preferences.size] : [],
            // The storefront prices in USD; the backend never converts.
            currency: "USD",
            budget_minor: preferences.budget
              ? preferences.budget * 100 : undefined,
            budget_strict: true,
          });
          setSuggestions(reply.suggestions.length
            ? reply.suggestions : STYLIST_SUGGESTIONS);
          const outfit = reply.outfits[0];
          const extra = [
            reply.clarification_question,
            ...reply.alternatives,
            reply.outfits.length > 1
              ? `I also composed ${reply.outfits.length - 1} alternative look(s) inside the same constraints — ask me to restyle for a different direction.`
              : null,
          ].filter(Boolean).join(" ");
          setMessages((current) => [...current, {
            role: "stylist",
            text: extra ? `${reply.message} ${extra}` : reply.message,
            outfit,
            total: outfit ? outfit.total_minor / 100 : undefined,
            modeLabel: reply.mode === "gemini"
              ? "Gemini-assisted · catalog prices"
              : reply.mode === "local_fallback"
                ? "Catalog planner · local fallback"
                : "Catalog planner · local",
          }]);
        } catch (err) {
          const failure = classifyAiFailure(err);
          setLastFailed(text);
          setMessages((current) => [...current, {
            role: "stylist",
            text: `${failure.message} I have not composed a look — use Retry below or ask again.`,
          }]);
        }
        setTyping(false);
        return;
      }
      const reply = await service.reply(text, history, preferences);
      setPreferences(reply.preferences);
      setSuggestions(reply.suggestions);
      setMessages((current) => [
        ...current,
        {
          role: "stylist",
          text: reply.text,
          productIds: reply.productIds,
          total: reply.total,
        },
      ]);
      setTyping(false);
    }, 850);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    send(input);
  };

  const variantFor = (productId: string) => {
    const product = productById(productId);
    if (!product) return undefined;
    const wantedSize = preferences.size ?? "M";
    return (
      product.variants.find(
        (v) => v.stock > 0 && preferences.colours.includes(v.color) && v.size === wantedSize,
      ) ??
      product.variants.find((v) => v.stock > 0 && v.size === wantedSize) ??
      product.variants.find(
        (v) => v.stock > 0 && preferences.colours.includes(v.color),
      ) ??
      product.variants.find((v) => v.stock > 0) ??
      product.variants[0]
    );
  };

  const addOutfit = (productIds: string[], total?: number) => {
    productIds.forEach((id) => {
      const variant = variantFor(id);
      if (variant) addToBag(id, variant.id);
    });
    notify("Outfit added to bag", total ? money(total) : undefined);
    setBagOpen(true);
  };

  const outfitSelection = (outfit: StylistOutfit) =>
    outfit.items
      .filter((item) => !removedSku[`${outfit.id}:${item.matching_variant_sku}`])
      .map((item) => ({
        item,
        sku: chosenSku[`${outfit.id}:${item.matching_variant_sku}`]
          ?? item.matching_variant_sku,
      }));
  const selectionTotal = (outfit: StylistOutfit) =>
    outfitSelection(outfit).reduce((sum, { item, sku }) => {
      const variant = item.product.variants.find((v) => v.sku === sku);
      return sum + (variant?.price_minor ?? item.price_minor);
    }, 0);

  const addApiOutfit = async (outfit: StylistOutfit, onlySku?: string) => {
    const selection = outfitSelection(outfit)
      .filter(({ sku }) => !onlySku || sku === onlySku);
    if (!selection.length || addingKey) return; // double-submit guard
    const key = onlySku ?? outfit.id;
    setAddingKey(key);
    try {
      // One atomic bulk request: the whole look lands or none of it,
      // with per-piece problems reported — never a partial bag (7.3).
      await addLookAtomic(selection.map(({ sku }) => ({ sku, quantity: 1 })));
      notify("Outfit added to bag", money(selectionTotal(outfit) / 100));
      setBagOpen(true);
    } catch (err) {
      notify("Look not added", classifyAiFailure(err).message);
    } finally {
      setAddingKey(null);
    }
  };

  return (
    <div className={`box-border flex min-h-0 w-full max-w-full min-w-0 flex-col overflow-x-hidden bg-[#faf8f5] ${compact ? "h-full" : ""}`}>
      <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 px-6 pt-4 pb-2">
        <p className="eyebrow text-ink-muted">
          {STORE_API_ENABLED ? "Catalog planner" : "Simulated demo"}
        </p>
        <button
          type="button"
          onClick={() => {
            setMessages([WELCOME]);
            setPreferences(EMPTY_PREFERENCES);
            setSuggestions(STYLIST_SUGGESTIONS);
          }}
          className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-ink-muted transition hover:text-crimson"
        >
          <Trash2 className="size-3.5" strokeWidth={1.6} /> Clear history
        </button>
      </div>

      <div
        ref={scrollRef}
        aria-live="polite"
        aria-label="Stylist conversation"
        className={`flex w-full max-w-full min-w-0 scroll-pt-24 flex-col gap-5 overflow-x-hidden overflow-y-auto px-6 py-4 ${
          compact ? "min-h-0 flex-1" : "max-h-[560px] min-h-[320px]"
        }`}
      >
        {messages.map((message, i) => (
          <div
            key={i}
            className={`min-w-0 ${message.role === "user" ? "max-w-[85%] self-end" : "w-full max-w-full self-start"}`}
          >
            <p
              className={`max-w-full text-[15px] leading-relaxed break-words [overflow-wrap:anywhere] ${
                message.role === "user"
                  ? "rounded-[6px] bg-ink px-4 py-3 text-ivory"
                  : "border-l-2 border-crimson/70 pl-4 text-ink-soft"
              }`}
            >
              {message.text}
            </p>
            {message.outfit && (
              <div className="mt-3 w-full max-w-full min-w-0 overflow-hidden border border-[#ded8d5] bg-white p-4">
                {message.modeLabel && (
                  <p className="pb-1 text-[11px] tracking-[0.14em] text-ink-muted uppercase">
                    {message.modeLabel}
                  </p>
                )}
                <ul>
                  {message.outfit.items.map((item) => (
                    <li key={item.matching_variant_sku} className="flex items-center gap-3.5 border-b hairline py-3 last:border-0">
                      <Link
                        href={item.link}
                        aria-label={`View ${item.product.name}`}
                        className="aspect-[3/4] w-12 shrink-0 rounded-[2px] bg-blush-100 bg-cover bg-center"
                        style={{ backgroundImage: item.thumbnail ? `url("${item.thumbnail.src}")` : undefined }}
                      />
                      <div className="min-w-0 flex-1">
                        <Link href={item.link} className="font-display text-[17px] leading-tight transition hover:text-crimson">
                          {item.product.name}
                        </Link>
                        <p className="text-[12px] text-ink-muted">
                          {item.reason ?? "Catalog piece"}
                          {!item.thumbnail ? " · image unavailable" : ""}
                        </p>
                        <label className="mt-1 block text-[11px] text-ink-muted">
                          Colour · size
                          <select
                            value={chosenSku[`${message.outfit!.id}:${item.matching_variant_sku}`] ?? item.matching_variant_sku}
                            onChange={(e) => setChosenSku((c) => ({
                              ...c,
                              [`${message.outfit!.id}:${item.matching_variant_sku}`]: e.target.value,
                            }))}
                            className="mt-0.5 block h-9 w-full min-w-0 max-w-full rounded-[3px] border border-[#ded8d5] bg-white px-2.5 text-[12px] text-ink">
                            {item.product.variants
                              .filter((v) => v.stock_available > 0)
                              .map((v) => (
                                <option key={v.sku} value={v.sku}>
                                  {v.color} · {v.size} · {money(v.price_minor / 100)}
                                </option>))}
                          </select>
                        </label>
                        <button type="button"
                          onClick={() => setRemovedSku((r) => ({
                            ...r,
                            [`${message.outfit!.id}:${item.matching_variant_sku}`]:
                              !r[`${message.outfit!.id}:${item.matching_variant_sku}`],
                          }))}
                          className="mt-1 cursor-pointer text-[11px] text-ink-muted underline underline-offset-2 hover:text-crimson">
                          {removedSku[`${message.outfit!.id}:${item.matching_variant_sku}`]
                            ? "Restore piece" : "Remove piece"}
                        </button>
                      </div>
                      <p className="text-sm">{money(item.price_minor / 100)}</p>
                      <button
                        type="button"
                        aria-label={`Add ${item.product.name} to bag`}
                        disabled={addingKey !== null}
                        onClick={() => void addApiOutfit(message.outfit!,
                          chosenSku[`${message.outfit!.id}:${item.matching_variant_sku}`] ?? item.matching_variant_sku)}
                        className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-[3px] bg-ink text-ivory transition duration-200 hover:bg-crimson"
                      >
                        <Plus className="size-4" strokeWidth={1.8} />
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    disabled={addingKey !== null}
                    onClick={() => void addApiOutfit(message.outfit!)}
                    className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-[3px] bg-ink px-5 text-sm font-medium text-center break-words text-ivory transition hover:bg-crimson disabled:opacity-50"
                  >
                    {addingKey === message.outfit.id ? "Adding look…"
                      : `Add outfit to bag · ${money(selectionTotal(message.outfit) / 100)}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      saveOutfit({
                        title: "Stylist outfit",
                        productIds: message.outfit!.items.map((i) => i.product.slug),
                        variantIds: message.outfit!.items.map(
                          (i) => i.matching_variant_sku),
                        total: message.outfit!.total_minor / 100,
                        source: "stylist",
                      });
                      notify("Outfit saved", "Find it under Saved Looks.");
                    }}
                    className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-[3px] border border-[#ded8d5] bg-white px-5 text-sm font-medium transition hover:border-ink"
                  >
                    <Heart className="size-4" strokeWidth={1.6} /> Save outfit
                  </button>
                </div>
              </div>
            )}
            {message.productIds && message.productIds.length > 0 && (
              <div className="mt-3 w-full max-w-full min-w-0 overflow-hidden border border-[#ded8d5] bg-white p-4">
                <ul>
                  {message.productIds.map((id) => {
                    const product = productById(id);
                    if (!product) return null;
                    const image = product.images[0];
                    const variant = variantFor(id);
                    return (
                      <li key={id} className="flex items-center gap-3.5 border-b hairline py-3 last:border-0">
                        <Link
                          href={`/products/${product.slug}`}
                          aria-label={`View ${product.name}`}
                          className="aspect-[3/4] w-12 shrink-0 rounded-[2px] bg-blush-100 bg-cover bg-center"
                          style={{
                            backgroundImage: `url("${image.src}")`,
                            backgroundSize: image.crop ? "1440% auto" : "cover",
                            backgroundPosition: image.crop
                              ? `79.2% ${image.crop.position.split(" ")[1] ?? "center"}`
                              : "center",
                            filter: image.filter,
                          }}
                        />
                        <div className="min-w-0 flex-1">
                          <Link href={`/products/${product.slug}`} className="font-display text-[17px] leading-tight transition hover:text-crimson">
                            {product.name}
                          </Link>
                          <p className="text-[12px] text-ink-muted">
                            {variant ? `${variant.color} · ${variant.size}` : product.category}
                          </p>
                        </div>
                        <p className="text-sm">{money(product.price)}</p>
                        <button
                          type="button"
                          aria-label={`Add ${product.name} to bag`}
                          onClick={() => {
                            if (variant) addToBag(id, variant.id);
                            notify("Added to bag", product.name);
                          }}
                          className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-[3px] bg-ink text-ivory transition duration-200 hover:bg-crimson"
                        >
                          <Plus className="size-4" strokeWidth={1.8} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <div className="mt-4 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => addOutfit(message.productIds!, message.total)}
                    className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-[3px] bg-ink px-5 text-sm font-medium text-center break-words text-ivory transition hover:bg-crimson"
                  >
                    Add outfit to bag{message.total ? ` · ${money(message.total)}` : ""}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      saveOutfit({
                        title: "Stylist outfit",
                        productIds: message.productIds!,
                        variantIds: message.productIds!
                          .map((id) => variantFor(id)?.id)
                          .filter((id): id is string => Boolean(id)),
                        total: message.total ?? 0,
                        source: "stylist",
                      });
                      notify("Outfit saved", "Find it under Saved Looks.");
                    }}
                    className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-[3px] border border-[#ded8d5] bg-white px-5 text-sm font-medium transition hover:border-ink"
                  >
                    <Heart className="size-4" strokeWidth={1.6} /> Save outfit
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
        {typing && (
          <p className="flex items-center gap-2 self-start border-l-2 border-crimson/70 py-1 pl-4 text-sm text-ink-muted" role="status">
            <span className="flex gap-1" aria-hidden>
              <span className="size-1.5 animate-bounce rounded-full bg-crimson [animation-delay:0ms]" />
              <span className="size-1.5 animate-bounce rounded-full bg-crimson [animation-delay:150ms]" />
              <span className="size-1.5 animate-bounce rounded-full bg-crimson [animation-delay:300ms]" />
            </span>
            Stylist is composing…
          </p>
        )}
      </div>

      <div className="w-full max-w-full min-w-0 shrink-0 border-t border-[#ded8d5] bg-[#faf8f5] px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {lastFailed && !typing && (
          <button type="button"
            onClick={() => { const text = lastFailed; setLastFailed(null); send(text); }}
            className="mb-3 cursor-pointer rounded-[3px] border border-[#ded8d5] bg-white px-4 py-2 text-[13px] font-medium transition duration-200 hover:border-ink">
            Retry last stylist request
          </button>
        )}
        {messages.length <= 1 && (<div aria-label="Suggested prompts">
          {suggestions.slice(0, 3).map((suggestion) => (
            <button key={suggestion} type="button" onClick={() => send(suggestion)}
              className="group flex w-full cursor-pointer items-center justify-between gap-4 border-b border-[#ded8d5] py-2.5 text-left text-[14px] transition duration-200 hover:text-crimson">
              <span className="min-w-0">{suggestion}</span>
              <ArrowRight className="size-4 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5" strokeWidth={1.6} />
            </button>
          ))}
        </div>)}
        <details className="group border-b border-[#ded8d5]">
          <summary className="cursor-pointer list-none truncate py-3 text-[13px] font-medium tracking-wide [&::-webkit-details-marker]:hidden">
            Preferences{preferenceSummary.length ? ` · ${preferenceSummary.join(" · ")}` : ""}
          </summary>
          <div className="space-y-4 pb-4">
            {PREFERENCE_GROUPS.map((group) => (
              <div key={group.label}>
                <p className="eyebrow pb-2 text-ink-muted">{group.label}</p>
                <div className="flex flex-wrap gap-2">
                  {group.options.map((option) => (
                    <button key={option} type="button" onClick={() => send(option)}
                      className="cursor-pointer rounded-[3px] border border-[#ded8d5] bg-white px-3.5 py-2 text-[13px] transition duration-200 hover:border-crimson hover:text-crimson">
                      {option}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div>
              <p className="eyebrow pb-2 text-ink-muted">Size{!preferences.size ? " (M assumed)" : ""}</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Your size">
                {["XS", "S", "M", "L", "XL"].map((size) => (
                  <button key={size} type="button" aria-pressed={(preferences.size ?? "M") === size}
                    onClick={() => setPreferences((p) => ({ ...p, size }))}
                    className={`h-9 min-w-11 cursor-pointer rounded-[3px] border px-3 text-[13px] font-medium transition duration-200 ${(preferences.size ?? "M") === size ? "border-ink bg-ink text-ivory" : "border-[#ded8d5] bg-white hover:border-ink"}`}>
                    {size}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </details>
        <form onSubmit={submit} className="mt-3 flex w-full min-w-0 items-center gap-2 border border-[#ded8d5] bg-white p-1.5 focus-within:border-ink">
          <label className="sr-only" htmlFor={compact ? "stylist-input-floating" : "stylist-input"}>
            Ask the stylist
          </label>
          <input
            id={compact ? "stylist-input-floating" : "stylist-input"}
            value={input}
            maxLength={200}
            onChange={(e) => setInput(e.target.value)}
            placeholder="A wedding outfit under $600, plum, size M…"
            className="h-11 min-w-0 flex-1 bg-transparent px-3 text-[15px] outline-none placeholder:text-ink-muted/70"
          />
          <button type="submit" aria-label="Send message" disabled={!input.trim() || typing}
            className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-[3px] bg-ink text-ivory transition duration-200 hover:bg-crimson disabled:opacity-40">
            <Send className="size-4.5" strokeWidth={1.7} />
          </button>
        </form>
        <p className="pt-2.5 text-[12px] text-ink-muted">
          {STORE_API_ENABLED
            ? "Catalog planner over the live catalog: budgets, sizes and stock are checked in the backend. History stays on this device."
            : "Demo stylist: rule-based matching over the mock catalog. History stays on this device."}
        </p>
      </div>
    </div>
  );
}
