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
import { useVeluneStore } from "@/store/useVeluneStore";

const service = new MockSearchService(mockProducts);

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
  const fileRef = useRef<HTMLInputElement>(null);
  const searchHistory = useVeluneStore((s) => s.searchHistory);
  const addSearchHistory = useVeluneStore((s) => s.addSearchHistory);
  const clearSearchHistory = useVeluneStore((s) => s.clearSearchHistory);

  const runText = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) { setResults(null); setParsed(null); return; }
    setLoading(true); setError(null); setVisualNote(null); setPreview(null);
    setParsed(parseSearchQuery(trimmed));
    try {
      const found = await service.searchText(trimmed);
      setResults(found);
      addSearchHistory(trimmed);
    } catch { setError("Search could not run in this demo. Try again."); }
    finally { setLoading(false); }
  }, [addSearchHistory]);

  useEffect(() => {
    if (!initialQ) return;
    const timer = setTimeout(() => void runText(initialQ), 0);
    return () => clearTimeout(timer);
  }, [initialQ, runText]);

  const runVisual = async (file: File | undefined) => {
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) { setError(problem); return; }
    setError(null); setLoading(true); setParsed(null);
    setPreview(URL.createObjectURL(file));
    const dominantColour = await sampleColour(file);
    try {
      const found = await service.searchVisual({ fileName: file.name, dominantColour });
      setResults(found);
      setVisualNote(`Simulated visual match${dominantColour ? ` from ${dominantColour.toLowerCase()} tones sampled on your device` : ""}. Your image was not uploaded.`);
    } catch { setError("Visual search could not run in this demo."); }
    finally { setLoading(false); }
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
        <button type="submit" className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full bg-ink px-5 text-sm font-medium text-ivory transition hover:bg-crimson">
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
          <p className="text-sm text-ink-soft">Drag a photo here or upload one. It stays on your device — matching is simulated in this demo.</p>
        </div>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only"
          aria-label="Upload an image to search" onChange={(e) => void runVisual(e.target.files?.[0])} />
        <button type="button" onClick={() => fileRef.current?.click()}
          className="glass-soft inline-flex h-11 cursor-pointer items-center gap-2 rounded-full px-5 text-sm font-medium transition hover:bg-white/80">
          <ImagePlus className="size-4" /> Upload image
        </button>
      </div>

      {error && <p role="alert" className="mt-4 rounded-2xl bg-crimson/10 px-5 py-3 text-sm text-crimson">{error}</p>}
      {visualNote && <p className="mt-4 text-sm text-ink-soft">{visualNote}</p>}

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
          <LoaderCircle className="size-5 animate-spin" /> Reading your brief and matching the catalog (simulated)…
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
          <p className="mt-8 text-sm text-ink-muted">{results.length} piece{results.length === 1 ? "" : "s"} matched · simulated semantic search over the mock catalog</p>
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
