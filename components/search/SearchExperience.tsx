"use client";

import { Camera, Clock, ImagePlus, LoaderCircle, Search, Sparkles, Trash2, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ProductCard from "@/components/ui/ProductCard";
import {
  MockSearchService, SUGGESTED_SEARCHES, nearestColour, parseSearchQuery,
  validateImageFile, type ParsedSearch, type SearchResult,
} from "@/lib/ai/search-service";
import { mockProducts } from "@/lib/mock-data";
import { STORE_API_ENABLED, StoreApiError, aiSearchApi, classifyAiFailure, toProduct } from "@/lib/api/store-client";
import { useVeluneStore } from "@/store/useVeluneStore";

const service = new MockSearchService(mockProducts);
let activeSearch: AbortController | null = null; // cancellation handle

/** Sample average colour locally via canvas; image never leaves device. */
async function sampleColour(file: File): Promise<string | undefined> {
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = 24; canvas.height = 24;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(bitmap, 0, 0, 24, 24);
    const data = ctx.getImageData(0, 0, 24, 24).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < data.length; i += 16) { r += data[i]; g += data[i+1]; b += data[i+2]; n++; }
    return nearestColour([r/n, g/n, b/n]);
  } catch { return undefined; }
}

export default function SearchExperience() {
  const params = useSearchParams();
  const initialQ = params.get("q") ?? "";
  const [query, setQuery] = useState(initialQ);
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [parsed, setParsed] = useState<ParsedSearch | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [visualNote, setVisualNote] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [modeNote, setModeNote] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = fileRef.current;
    if (!input) return;
    const onCancel = () =>
      setVisualNote("Photo selection cancelled — nothing was uploaded.");
    input.addEventListener("cancel", onCancel);
    return () => input.removeEventListener("cancel", onCancel);
  }, []);
  const searchHistory = useVeluneStore((s) => s.searchHistory);
  const addSearchHistory = useVeluneStore((s) => s.addSearchHistory);
  const clearSearchHistory = useVeluneStore((s) => s.clearSearchHistory);

  const runText = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) { setResults(null); setParsed(null); return; }
    activeSearch?.abort();
    const controller = new AbortController();
    activeSearch = controller;
    setLoading(true); setError(null); setVisualNote(null); setPreview(null);
    setModeNote(null);
    const parsedQuery = parseSearchQuery(trimmed);
    setParsed(parsedQuery);
    try {
      if (STORE_API_ENABLED) {
        try {
          const res = await aiSearchApi.semantic(trimmed, {
            ...(parsedQuery.maxPrice ? { max_price_minor: parsedQuery.maxPrice * 100 } : {}),
            ...(parsedQuery.colours[0] ? { color: parsedQuery.colours[0] } : {}),
          }, controller.signal);
          setResults(res.results.map((r) => ({
            product: toProduct(r.product), score: 0,
            reasons: ["Semantic match"],
          })));
          setModeNote("Real semantic search (MiniLM) over the store catalog.");
        } catch (err) {
          if (controller.signal.aborted) return;
          if (err instanceof StoreApiError && err.status === 503) {
            const found = await aiSearchApi.keyword(trimmed, controller.signal);
            setResults(found.map((product) => ({
              product, score: 0, reasons: ["Keyword match"],
            })));
            setModeNote("Semantic search is unavailable right now — showing clearly labelled keyword results instead.");
          } else {
            setResults(null);
            setError(classifyAiFailure(err).message);
            return;
          }
        }
      } else {
        const found = await service.searchText(trimmed);
        if (controller.signal.aborted) return;
        setResults(found);
      }
      addSearchHistory(trimmed);
    } catch {
      if (!controller.signal.aborted) {
        setError(STORE_API_ENABLED
          ? classifyAiFailure(new StoreApiError(0, "network_error", "")).message
          : "Search could not run in this demo. Try again.");
      }
    } finally { if (!controller.signal.aborted) setLoading(false); }
  }, [addSearchHistory]);

  useEffect(() => {
    if (!initialQ) return;
    const timer = setTimeout(() => void runText(initialQ), 0);
    return () => clearTimeout(timer);
  }, [initialQ, runText]);

  const runVisual = async (file: File | undefined) => {
    if (!file) { // canceled photo selection: explicit, nothing sent
      setVisualNote("Photo selection cancelled — nothing was uploaded.");
      return;
    }
    const problem = validateImageFile(file);
    if (problem) { setError(problem); return; }
    if (STORE_API_ENABLED && !consent) {
      setError("Please confirm you understand the photo will be sent to the store backend for visual search (processed in memory, not stored).");
      return;
    }
    activeSearch?.abort();
    const controller = new AbortController();
    activeSearch = controller;
    setError(null); setLoading(true); setParsed(null); setModeNote(null);
    setPreview(URL.createObjectURL(file));
    try {
      if (STORE_API_ENABLED) {
        const res = await aiSearchApi.visual(file, {}, controller.signal);
        setResults(res.results.map((r) => ({
          product: toProduct(r.product), score: 0,
          reasons: ["Visual match"],
        })));
        setVisualNote("Real visual search (SigLIP 2). Your photo was resized in your browser, processed in memory by the store backend, not stored, and never sent to Gemini.");
      } else {
        const dominantColour = await sampleColour(file);
        const found = await service.searchVisual({ fileName: file.name, dominantColour });
        if (controller.signal.aborted) return;
        setResults(found);
        setVisualNote(`Simulated visual match${dominantColour ? ` from ${dominantColour.toLowerCase()} tones sampled on your device` : ""}. Your image was not uploaded.`);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setResults(null);
        const failure = classifyAiFailure(err);
        setError(failure.kind === "invalid"
          ? `${failure.message} No matches were invented — try a clearer clothing photo, or search by description instead.`
          : failure.message);
      }
    } finally { if (!controller.signal.aborted) setLoading(false); }
  };

  const chips = useMemo(() => {
    if (!parsed) return [];
    return [
      ...parsed.colours.map((c) => ({ label: c, clear: () => runText(query.replace(new RegExp(c, "i"), "").trim() || "tailoring") })),
      ...parsed.categories.map((c) => ({ label: c, clear: () => runText(parsed.colours.join(" ") || "evening") })),
      ...(parsed.maxPrice ? [{ label: `Under $${parsed.maxPrice}`, clear: () => runText(query.replace(/under\s*\$?[\d,]+/i, "").trim()) }] : []),
      ...(parsed.gender ? [{ label: parsed.gender === "women" ? "Women" : "Men", clear: () => runText(query.replace(/\b(women|men)\b/i, "").trim()) }] : []),
    ];
  }, [parsed, query, runText]);

  return (
    <div className="mt-10">
      <form onSubmit={(e) => { e.preventDefault(); void runText(query); }}
        className="glass-panel flex items-center gap-3 rounded-full px-5 py-1.5">
        <Sparkles className="size-5 shrink-0 text-crimson" strokeWidth={1.5} />
        <label className="sr-only" htmlFor="semantic-search">Describe what you are looking for</label>
        <input id="semantic-search" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Elegant burgundy outfit for evening under $600…"
          className="h-12 w-full bg-transparent text-[15px] outline-none placeholder:text-ink-muted/70" />
        {query && <button type="button" aria-label="Clear" onClick={() => { setQuery(""); setResults(null); setParsed(null); }} className="cursor-pointer rounded-full p-1 hover:bg-white/60"><X className="size-4" /></button>}
        <button type="submit" disabled={loading} className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full bg-ink px-5 text-sm font-medium text-ivory transition hover:bg-crimson disabled:opacity-50">
          <Search className="size-4" /> Search
        </button>
      </form>

      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); void runVisual(e.dataTransfer.files[0]); }}
        className={`mt-4 flex flex-wrap items-center gap-4 rounded-[1.4rem] border border-dashed p-5 transition ${dragging ? "border-crimson bg-white/70" : "border-ink/20 bg-white/40"}`}
      >
        {preview
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={preview} alt="Your uploaded reference (local preview)" className="size-16 rounded-xl object-cover" />
          : <span className="glass-soft grid size-12 place-items-center rounded-full"><Camera className="size-5" strokeWidth={1.5} /></span>}
        <div className="min-w-0 flex-1">
          <p className="font-display text-xl">Search by image</p>
          <p className="text-sm text-ink-soft">{STORE_API_ENABLED
            ? "Drag a clothing photo here or upload one. It will be resized in your browser, then sent to the store backend for visual search — processed in memory, not stored, never sent to Gemini. (The Atelier portrait preview stays entirely on your device.)"
            : "Drag a photo here or upload one. It stays on your device — matching is simulated in this demo."}</p>
          {STORE_API_ENABLED && (
            <label className="mt-2 flex cursor-pointer items-start gap-2 text-[13px] text-ink-soft">
              <input type="checkbox" checked={consent}
                onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
              I understand my photo will be sent to the store backend for this search.
            </label>)}
        </div>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only"
          aria-label="Upload an image to search"
          onChange={(e) => void runVisual(e.target.files?.[0])} />
        <button type="button" onClick={() => fileRef.current?.click()}
          className="glass-soft inline-flex h-11 cursor-pointer items-center gap-2 rounded-full px-5 text-sm font-medium transition hover:bg-white/80">
          <ImagePlus className="size-4" /> Upload image
        </button>
      </div>

      {error && <p role="alert" className="mt-4 rounded-2xl bg-crimson/10 px-5 py-3 text-sm text-crimson">{error}</p>}
      {visualNote && <p className="mt-4 text-sm text-ink-soft">{visualNote}</p>}
      {modeNote && <p className="mt-4 text-sm text-ink-soft">{modeNote}</p>}

      {results === null && !loading && (
        <div className="mt-8 grid gap-8 md:grid-cols-2">
          <div>
            <p className="eyebrow text-ink-muted">Suggested searches</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {SUGGESTED_SEARCHES.map((s) => (
                <button key={s} type="button" onClick={() => { setQuery(s); void runText(s); }}
                  className="glass-soft cursor-pointer rounded-full px-4 py-2 text-sm transition hover:bg-white/80">{s}</button>
              ))}
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between">
              <p className="eyebrow flex items-center gap-2 text-ink-muted"><Clock className="size-4" /> Recent searches</p>
              {searchHistory.length > 0 && (
                <button type="button" onClick={clearSearchHistory} className="inline-flex cursor-pointer items-center gap-1 text-[13px] text-ink-muted transition hover:text-crimson">
                  <Trash2 className="size-3.5" /> Clear history
                </button>)}
            </div>
            {searchHistory.length === 0
              ? <p className="mt-3 text-sm text-ink-muted">Your searches will appear here, saved only on this device.</p>
              : <div className="mt-3 flex flex-wrap gap-2">{searchHistory.map((h) => (
                  <button key={h} type="button" onClick={() => { setQuery(h); void runText(h); }}
                    className="glass-soft cursor-pointer rounded-full px-4 py-2 text-sm transition hover:bg-white/80">{h}</button>))}
                </div>}
          </div>
        </div>
      )}

      {chips.length > 0 && (
        <div className="mt-6 flex flex-wrap items-center gap-2" aria-label="Refine search">
          <span className="text-sm text-ink-muted">Understood:</span>
          {chips.map((chip) => (
            <button key={chip.label} type="button" onClick={chip.clear} title="Remove this refinement"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-ink px-3.5 py-1.5 text-[13px] text-ivory transition hover:bg-crimson">
              {chip.label} <X className="size-3" />
            </button>
          ))}
        </div>
      )}

      {loading && (
        <p className="mt-12 flex items-center gap-3 text-ink-soft" role="status">
          <LoaderCircle className="size-5 animate-spin" />
          {STORE_API_ENABLED ? "Matching the real catalog…" : "Reading your brief and matching the catalog (simulated)…"}
          <button type="button" onClick={() => { activeSearch?.abort(); setLoading(false); }}
            className="cursor-pointer rounded-full border border-ink/20 px-4 py-1.5 text-[13px] transition hover:bg-white/70">
            Cancel search
          </button>
        </p>
      )}

      {!loading && results !== null && results.length === 0 && (
        <div className="glass-panel mt-10 rounded-[1.5rem] p-8">
          <p className="font-display text-2xl">Nothing matched that brief.</p>
          <p className="mt-2 text-sm text-ink-soft">Try removing a refinement, raising the budget, or a suggested search above.</p>
        </div>
      )}

      {!loading && results !== null && results.length > 0 && (
        <>
          <p className="mt-8 text-sm text-ink-muted">{results.length} piece{results.length === 1 ? "" : "s"} matched{STORE_API_ENABLED ? " · real catalog" : " · simulated semantic search over the mock catalog"}</p>
          <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
            {results.map(({ product, reasons }) => (
              <div key={product.id}>
                <ProductCard product={product} />
                {reasons.length > 0 && <p className="px-1 pt-2 text-[12px] tracking-wide text-crimson">{reasons.join(" · ")}</p>}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
