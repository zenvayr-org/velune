"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Phase 6.2 admin product-media uploader (API mode only).
 * Flow: FastAPI creates a scoped upload intent -> browser uploads directly
 * to Cloudinary with the signed fields (or to the local adapter endpoint
 * in development) with progress/cancel/retry -> FastAPI finalizes after
 * verifying signature + authoritative metadata. Multiple files upload in
 * selection order; the first can be marked primary. A failed replacement
 * keeps the original image (server preserves it until finalize succeeds).
 * Customer portraits / visual-search photos never use this pipeline.
 */
type MediaImage = {
  id: string; src: string; responsive_src: string; alt: string;
  position: number; is_primary: boolean; provider: string | null;
  public_id: string | null; width: number | null; height: number | null;
  format: string | null;
};
type Job = {
  key: string; file: File; state: "queued" | "uploading" | "finalizing"
    | "done" | "error" | "canceled";
  progress: number; error: string; replaceId?: string;
};

const btn = "inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full bg-ink px-5 text-sm font-medium text-ivory transition hover:bg-crimson disabled:opacity-50";
const ghost = "glass-soft inline-flex h-9 cursor-pointer items-center justify-center rounded-full px-4 text-sm transition hover:bg-white/70 disabled:opacity-50";

async function api(path: string, init?: RequestInit) {
  const res = await fetch(`/api/store/${path}`, {
    ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? "Request failed.");
  return data;
}

function uploadWithProgress(
  url: string, fields: Record<string, string>, file: File,
  onProgress: (pct: number) => void, signal: { xhr?: XMLHttpRequest },
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append("file", file);
    const xhr = new XMLHttpRequest();
    signal.xhr = xhr;
    xhr.open("POST", url);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || "{}");
        if (xhr.status >= 200 && xhr.status < 300) resolve(data);
        else reject(new Error(data?.error?.message ?? `Upload failed (${xhr.status}).`));
      } catch { reject(new Error("Upload failed: unreadable response.")); }
    };
    xhr.onerror = () => reject(new Error("Upload interrupted. Retry to continue."));
    xhr.onabort = () => reject(new Error("canceled"));
    xhr.send(form);
  });
}

export default function MediaUploader({ products }: { products: { slug: string; name: string }[] }) {
  const [slug, setSlug] = useState(products[0]?.slug ?? "");
  const [images, setImages] = useState<MediaImage[]>([]);
  const [backend, setBackend] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [alt, setAlt] = useState("");
  const [primaryFirst, setPrimaryFirst] = useState(false);
  const [error, setError] = useState("");
  const signals = useRef<Map<string, { xhr?: XMLHttpRequest }>>(new Map());

  const load = useCallback(async () => {
    if (!slug) return;
    try {
      const data = await api(`admin/products/${slug}/media`);
      setImages(data.images); setBackend(data.backend); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load media."); }
  }, [slug]);
  useEffect(() => { const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer); }, [load]);

  const runJob = useCallback(async (job: Job, primary: boolean) => {
    const set = (patch: Partial<Job>) =>
      setJobs((js) => js.map((j) => (j.key === job.key ? { ...j, ...patch } : j)));
    try {
      set({ state: "uploading", progress: 0, error: "" });
      const intent = await api(`admin/products/${slug}/media/intents`, {
        method: "POST",
        body: JSON.stringify({ alt, primary, replace_image_id: job.replaceId ?? null }),
      });
      const signal: { xhr?: XMLHttpRequest } = {};
      signals.current.set(job.key, signal);
      const fields: Record<string, string> = {};
      for (const [k, v] of Object.entries(intent.upload.fields ?? {})) {
        fields[k] = String(v);
      }
      const uploaded = await uploadWithProgress(
        intent.upload.upload_url, fields, job.file,
        (pct) => set({ progress: pct }), signal);
      set({ state: "finalizing", progress: 100 });
      await api(`admin/products/${slug}/media/intents/${intent.intent_id}/finalize`, {
        method: "POST",
        body: JSON.stringify({
          public_id: uploaded.public_id, version: uploaded.version,
          signature: uploaded.signature, format: uploaded.format,
          bytes: uploaded.bytes, width: uploaded.width,
          height: uploaded.height, resource_type: "image",
        }),
      });
      set({ state: "done" });
      await load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Upload failed.";
      set({ state: msg === "canceled" ? "canceled" : "error",
            error: msg === "canceled" ? "" : msg });
    }
  }, [slug, alt, load]);

  const addFiles = (files: FileList | null, replaceId?: string) => {
    if (!files?.length) return;
    const newJobs: Job[] = [...files].map((file, i) => ({
      key: `${Date.now()}-${i}-${file.name}`, file, state: "queued",
      progress: 0, error: "", replaceId,
    }));
    setJobs((js) => [...js, ...newJobs]);
    // Sequential: preserves selection order in the gallery.
    void (async () => {
      for (const [i, job] of newJobs.entries()) {
        await runJob(job, primaryFirst && i === 0 && !replaceId);
      }
    })();
  };

  const move = async (index: number, dir: -1 | 1) => {
    const ids = images.map((i) => i.id);
    const j = index + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    try {
      const data = await api(`admin/products/${slug}/media/order`, {
        method: "PUT", body: JSON.stringify({ image_ids: ids }),
      });
      setImages(data.images);
    } catch (e) { setError(e instanceof Error ? e.message : "Reorder failed."); }
  };

  const makePrimary = async (id: string) => {
    try {
      await api(`admin/products/${slug}/media/${id}`, {
        method: "PATCH", body: JSON.stringify({ primary: true }),
      });
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not set primary."); }
  };

  return (
    <div className="mt-8">
      <p className="text-sm text-ink/70">
        Product photography only — uploads go directly to{" "}
        {backend === "cloudinary" ? "Cloudinary (signed, server-scoped)"
          : "the local development adapter (no external upload)"}.
        Previous images stay live until a replacement is verified.
      </p>
      {error && <p role="alert" className="mt-4 rounded-2xl bg-crimson/10 px-5 py-3 text-sm text-crimson">{error}</p>}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <label className="text-sm">Product
          <select value={slug} onChange={(e) => setSlug(e.target.value)}
            className="glass-soft ml-2 h-10 rounded-full px-4 text-sm outline-none">
            {products.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
          </select>
        </label>
        <input value={alt} onChange={(e) => setAlt(e.target.value)}
          placeholder="Alt text for new images"
          className="glass-soft h-10 rounded-full px-4 text-sm outline-none" />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={primaryFirst}
            onChange={(e) => setPrimaryFirst(e.target.checked)} />
          First upload becomes primary
        </label>
        <label className={btn}>
          Add images
          <input type="file" accept="image/jpeg,image/png,image/webp" multiple
            className="hidden" onChange={(e) => addFiles(e.target.files)} />
        </label>
      </div>

      {jobs.length > 0 && (
        <ul className="mt-5 space-y-2" aria-label="Uploads">
          {jobs.map((job) => (
            <li key={job.key} className="glass-soft flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm">
              <span className="min-w-40 flex-1 truncate">{job.file.name}</span>
              <span aria-live="polite">
                {job.state === "uploading" ? `Uploading ${job.progress}%`
                  : job.state === "finalizing" ? "Verifying…"
                  : job.state === "done" ? "Saved ✓"
                  : job.state === "canceled" ? "Canceled"
                  : job.state === "error" ? job.error : "Queued"}
              </span>
              {job.state === "uploading" && (
                <button type="button" className={ghost}
                  onClick={() => signals.current.get(job.key)?.xhr?.abort()}>Cancel</button>
              )}
              {(job.state === "error" || job.state === "canceled") && (
                <button type="button" className={ghost}
                  onClick={() => void runJob(job, false)}>Retry</button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {images.map((img, i) => (
          <figure key={img.id} className="glass-soft overflow-hidden rounded-3xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img.responsive_src} alt={img.alt}
              className="aspect-[4/5] w-full object-cover" loading="lazy" />
            <figcaption className="space-y-2 px-4 py-3 text-sm">
              <p>{img.is_primary ? "★ Primary" : `Position ${img.position + 1}`}
                {img.width ? ` · ${img.width}×${img.height}` : ""}
                {img.format ? ` · ${img.format}` : ""}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={ghost} onClick={() => void move(i, -1)}>↑</button>
                <button type="button" className={ghost} onClick={() => void move(i, 1)}>↓</button>
                {!img.is_primary && (
                  <button type="button" className={ghost}
                    onClick={() => void makePrimary(img.id)}>Make primary</button>
                )}
                <label className={ghost}>Replace
                  <input type="file" accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => addFiles(e.target.files, img.id)} />
                </label>
              </div>
            </figcaption>
          </figure>
        ))}
        {images.length === 0 && <p className="text-sm text-ink/60">No images yet.</p>}
      </div>
    </div>
  );
}
