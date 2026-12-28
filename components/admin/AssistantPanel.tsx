"use client";
import { useCallback, useEffect, useState } from "react";
import {
  StoreApiError, adminApi, type ApiProduct, type AssistantDraft,
} from "@/lib/api/store-client";
import { useVeluneStore } from "@/store/useVeluneStore";

/**
 * Phase 5.6 admin product assistant (API mode). Reviewable draft only:
 * each suggestion shows its source (model/catalog/rules/manual) and must
 * be edited, rejected or approved individually. Nothing reaches the
 * storefront until "Approve draft" commits the approved fields; stale
 * drafts are blocked by FastAPI. Drafts persist server-side, so review
 * resumes after restart. Zero-shot labels are curated/manual — no
 * verified paired SigLIP text encoder exists in the model manifest.
 */
const btn = "inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full bg-ink px-5 text-sm font-medium text-ivory transition hover:bg-crimson disabled:opacity-50";
const ghost = "glass-soft inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full px-4 text-sm transition hover:bg-white/70 disabled:opacity-50";
const input = "glass-soft w-full rounded-2xl px-4 py-3 text-sm outline-none";

function show(value: unknown): string {
  if (value == null) return "—";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value.map((v) =>
      typeof v === "object" && v !== null
        ? `${(v as { name?: string }).name ?? ""} ${(v as { hex?: string }).hex ?? ""}`.trim()
        : String(v)).join(", ") || "—";
  }
  if (typeof value === "object") {
    const o = value as { name?: string; slug?: string };
    return o.name ?? o.slug ?? JSON.stringify(value);
  }
  return String(value);
}

export default function AssistantPanel({ products }: { products: ApiProduct[] }) {
  const notify = useVeluneStore((s) => s.notify);
  const [slug, setSlug] = useState("");
  const [draft, setDraft] = useState<AssistantDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [edits, setEdits] = useState<Record<string, string>>({});

  const run = useCallback(async (fn: () => Promise<AssistantDraft>,
    done?: string) => {
    setBusy(true);
    try {
      const next = await fn();
      setDraft(next);
      if (done) notify(done, next.progress?.message ?? "");
      return next;
    } catch (err) {
      notify("Assistant", err instanceof StoreApiError
        ? err.message : "Please try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }, [notify]);

  // Resume the newest persisted draft when a product is chosen.
  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    adminApi.assistantDrafts(slug)
      .then((drafts) => { if (!cancelled) setDraft(drafts[0] ?? null); })
      .catch(() => { if (!cancelled) setDraft(null); });
    return () => { cancelled = true; };
  }, [slug]);

  const closed = draft && ["approved", "rejected"].includes(draft.status);

  return (
    <div className="mt-8 grid gap-5">
      <section className="glass-panel rounded-[1.5rem] p-6">
        <h3 className="font-display text-[24px]">AI product assistant</h3>
        <p className="mt-2 text-sm text-ink-soft">
          Generates a reviewable draft (colours, tags, title, description,
          category) from approved catalog fields. Every suggestion shows
          its source; edit, reject or approve each one. Only approved
          fields reach the storefront, then embeddings reindex safely.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <label className="sr-only" htmlFor="assistant-product">Product</label>
          <select id="assistant-product" className="glass-soft h-11 rounded-full px-4 text-sm"
            value={slug} onChange={(e) => setSlug(e.target.value)}>
            <option value="">Choose a product…</option>
            {products.map((p) => (
              <option key={p.slug} value={p.slug}>{p.name} ({p.slug})</option>
            ))}
          </select>
          <button type="button" className={btn} disabled={!slug || busy}
            onClick={() => void run(
              () => adminApi.createAssistantDraft(slug), "Draft ready")}>
            {busy ? "Working…" : "Generate draft"}
          </button>
          {draft?.progress?.retryable && !closed && (
            <button type="button" className={ghost} disabled={busy}
              onClick={() => void run(
                () => adminApi.assistantDraftAction(draft.id, "retry"),
                "Draft regenerated")}>
              Retry generation
            </button>
          )}
        </div>
        {draft && (
          <p className="mt-4 text-sm text-ink-muted" role="status">
            Draft {draft.status}
            {draft.progress?.percent != null
              ? ` · ${draft.progress.percent}%` : ""}
            {draft.progress?.message ? ` · ${draft.progress.message}` : ""}
            {draft.progress?.image_error
              ? ` Image: ${draft.progress.image_error}` : ""}
            {draft.status === "approved"
              ? ` Reindex: ${draft.reindex_status}` +
                (draft.reindex_error ? ` (${draft.reindex_error})` : "")
              : ""}
          </p>
        )}
      </section>

      {draft?.suggestions.map((s) => (
        <article key={s.key} className="glass-panel rounded-[1.5rem] p-6">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-display text-[20px] capitalize">{s.key}</h4>
            <span className="rounded-full bg-ink/5 px-3 py-1 text-xs">
              source: {s.source}
            </span>
            <span className="rounded-full bg-ink/5 px-3 py-1 text-xs">
              {s.status}
            </span>
          </div>
          <p className="mt-1 text-xs text-ink-muted">{s.source_detail}</p>
          <p className="mt-3 text-sm text-ink-muted">
            Current: {show(s.current_value)}
          </p>
          <p className="mt-1 text-sm">
            Suggested: {show(s.status === "edited" ? s.edited_value : s.value)}
          </p>
          {!closed && (
            <div className="mt-4 grid gap-3">
              {(s.key === "title" || s.key === "description") && (
                <>
                  <label className="sr-only" htmlFor={`edit-${s.key}`}>
                    Edit {s.key}
                  </label>
                  <textarea id={`edit-${s.key}`} className={input} rows={s.key === "title" ? 1 : 3}
                    value={edits[s.key] ?? show(s.value)}
                    onChange={(e) => setEdits({ ...edits, [s.key]: e.target.value })} />
                </>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" className={ghost} disabled={busy}
                  onClick={() => void run(() =>
                    adminApi.updateAssistantSuggestion(draft.id, s.key, "approve"))}>
                  Approve {s.key}
                </button>
                <button type="button" className={ghost} disabled={busy}
                  onClick={() => void run(() =>
                    adminApi.updateAssistantSuggestion(draft.id, s.key, "reject"))}>
                  Reject {s.key}
                </button>
                {(s.key === "title" || s.key === "description") && (
                  <button type="button" className={ghost} disabled={busy}
                    onClick={() => void run(() =>
                      adminApi.updateAssistantSuggestion(
                        draft.id, s.key, "edit", edits[s.key] ?? show(s.value)),
                      "Manual correction saved")}>
                    Save manual edit
                  </button>
                )}
              </div>
            </div>
          )}
        </article>
      ))}

      {draft && !closed && (
        <div className="flex flex-wrap gap-3">
          <button type="button" className={btn} disabled={busy}
            onClick={() => void run(
              () => adminApi.assistantDraftAction(draft.id, "approve"),
              "Approved changes committed")}>
            Approve draft (commit approved fields)
          </button>
          <button type="button" className={ghost} disabled={busy}
            onClick={() => void run(
              () => adminApi.assistantDraftAction(draft.id, "reject"),
              "Draft rejected — catalog unchanged")}>
            Reject draft
          </button>
        </div>
      )}
      {draft?.status === "approved" && draft.reindex_status === "failed" && (
        <button type="button" className={ghost} disabled={busy}
          onClick={() => void run(
            () => adminApi.assistantDraftAction(draft.id, "reindex"),
            "Reindex queued")}>
          Retry reindex
        </button>
      )}
    </div>
  );
}
