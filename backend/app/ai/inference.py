"""Phase 5.1 local CPU inference: SigLIP 2 image + MiniLM text embeddings.

Design rules (docs/phase-5.md):
- ONNX Runtime CPU only, one shared session per model per process, lazy init
  so the store runs with no model files present.
- One concurrent inference (a lock + a single-worker executor); CPU work
  runs off the FastAPI event loop via the async wrappers.
- Bounded ORT threads (default 2 intra-op, 1 inter-op) for the planned
  2-vCPU / 4-GiB host. Override with AI_INFERENCE_THREADS.
- Missing/corrupt models raise ModelUnavailableError explicitly. Nothing
  here ever fabricates a vector.
- Model weights live under AI_MODEL_DIR (default backend/models/, git-ignored)
  and are fetched only by `python -m app.ai.download_models`.
"""
from __future__ import annotations

import asyncio
import hashlib
import io
import json
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

BACKEND_DIR = Path(__file__).resolve().parents[2]
MANIFEST_PATH = Path(__file__).with_name("manifest.json")

Kind = Literal["image", "text"]


class ModelUnavailableError(RuntimeError):
    """Model files missing/invalid; callers must surface this, not fake data."""


class InferenceBusyError(RuntimeError):
    """Bounded inference queue full; caller returns a busy response."""


class EmbeddingError(ValueError):
    """Encoder produced a zero / non-finite / mismatched vector."""


@dataclass(frozen=True)
class EmbeddingResult:
    vector: tuple[float, ...]
    dimension: int
    model_id: str
    model_version: str  # pinned artifact revision
    kind: Kind
    latency_ms: float


@dataclass(frozen=True)
class ModelStatus:
    kind: Kind
    model_id: str
    model_version: str
    license: str
    dimension: int | None
    available: bool
    loaded: bool
    detail: str


def load_manifest() -> dict:
    return json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))


def model_dir() -> Path:
    raw = os.environ.get("AI_MODEL_DIR")
    return Path(raw).expanduser() if raw else BACKEND_DIR / "models"


def _threads() -> int:
    try:
        return max(1, min(8, int(os.environ.get("AI_INFERENCE_THREADS", "2"))))
    except ValueError:
        return 2


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


# --- pure helpers (unit-tested without model files) -------------------------

def l2_normalize(vec) -> tuple[float, ...]:
    import numpy as np

    arr = np.asarray(vec, dtype=np.float64).reshape(-1)
    if arr.size == 0:
        raise EmbeddingError("empty embedding")
    if not np.all(np.isfinite(arr)):
        raise EmbeddingError("non-finite values in embedding")
    norm = float(np.linalg.norm(arr))
    if norm == 0.0 or not np.isfinite(norm):
        raise EmbeddingError("zero embedding")
    return tuple(float(x) for x in (arr / norm))


def validate_dimension(vec: tuple[float, ...], expected: int | None) -> None:
    if expected is not None and len(vec) != expected:
        raise EmbeddingError(
            f"embedding dimension {len(vec)} != expected {expected}")


def mean_pool(token_embeddings, attention_mask):
    """Attention-mask-aware mean pooling (MiniLM 1_Pooling config)."""
    import numpy as np

    emb = np.asarray(token_embeddings, dtype=np.float64)
    mask = np.asarray(attention_mask, dtype=np.float64)
    if emb.ndim != 3 or mask.ndim != 2 or emb.shape[:2] != mask.shape:
        raise EmbeddingError(
            f"mean_pool shape mismatch: embeddings {emb.shape}, mask {mask.shape}")
    weights = mask[:, :, None]
    summed = (emb * weights).sum(axis=1)
    counts = np.clip(weights.sum(axis=1), 1e-9, None)
    return summed / counts


def preprocess_image(data: bytes):
    """SigLIP preprocessor_config: RGB, resize 256x256 bilinear, rescale
    1/255, normalize mean=std=0.5, NCHW float32."""
    import numpy as np
    from PIL import Image

    try:
        with Image.open(io.BytesIO(data)) as img:
            img.draft("RGB", (256, 256))  # JPEG scaled decode (1-GiB host)
            rgb = img.convert("RGB").resize((256, 256), Image.BILINEAR)
            arr = np.asarray(rgb, dtype=np.float32)
    except Exception as exc:  # undecodable input is a caller error
        raise EmbeddingError(f"could not decode image: {exc}") from exc
    arr = arr / 255.0
    arr = (arr - 0.5) / 0.5
    return np.ascontiguousarray(arr.transpose(2, 0, 1)[None, ...], dtype=np.float32)


# --- engine ------------------------------------------------------------------

class InferenceEngine:
    """One shared instance per process; sessions load lazily on first use."""

    def __init__(self, root: Path | None = None, manifest: dict | None = None):
        self._root = root or model_dir()
        self._manifest = manifest or load_manifest()
        self._sessions: dict[Kind, object] = {}
        self._tokenizer = None
        self._lock = threading.Lock()          # 1 concurrent inference
        self._load_lock = threading.Lock()
        self._executor = ThreadPoolExecutor(
            max_workers=1, thread_name_prefix="velune-ai")
        # Bounded admission (Phase 8.2): 1 running + AI_MAX_QUEUE waiting
        # (default 8); beyond that callers get InferenceBusyError instead
        # of an unbounded queue on the 2-vCPU host.
        try:
            queue = max(0, int(os.environ.get("AI_MAX_QUEUE", "8")))
        except ValueError:
            queue = 8
        self._admission = threading.BoundedSemaphore(1 + queue)
        # Idle unload (2-GiB host): AI_IDLE_UNLOAD_SECONDS>0 releases both
        # sessions after that many seconds without inference; the next AI
        # request reloads lazily. Catalog/cart never need the models.
        try:
            self._idle_unload = max(
                0, int(os.environ.get("AI_IDLE_UNLOAD_SECONDS", "0")))
        except ValueError:
            self._idle_unload = 0
        self._idle_timer: threading.Timer | None = None

    # -- status ---------------------------------------------------------------
    def _spec(self, kind: Kind) -> dict:
        return self._manifest["models"][kind]

    def _missing(self, kind: Kind) -> list[str]:
        return [f["local"] for f in self._spec(kind)["files"]
                if not (self._root / f["local"]).is_file()]

    def status(self, kind: Kind) -> ModelStatus:
        spec = self._spec(kind)
        missing = self._missing(kind)
        return ModelStatus(
            kind=kind, model_id=spec["model_id"],
            model_version=spec["revision"], license=spec["license"],
            dimension=spec.get("dimension"),
            available=not missing, loaded=kind in self._sessions,
            detail=("ready" if not missing else
                    f"missing files: {', '.join(missing)} — run "
                    "python -m app.ai.download_models"))

    def statuses(self) -> list[ModelStatus]:
        return [self.status("image"), self.status("text")]

    # -- loading ----------------------------------------------------------------
    def _session(self, kind: Kind):
        if kind in self._sessions:
            return self._sessions[kind]
        with self._load_lock:
            if kind in self._sessions:
                return self._sessions[kind]
            missing = self._missing(kind)
            if missing:
                raise ModelUnavailableError(
                    f"{kind} model unavailable; missing {missing} under "
                    f"{self._root}. Run: python -m app.ai.download_models")
            try:
                import onnxruntime as ort
            except ImportError as exc:
                raise ModelUnavailableError(
                    "onnxruntime not installed (pip install -r requirements.txt)"
                ) from exc
            onnx_file = next(f for f in self._spec(kind)["files"]
                             if f["local"].endswith(".onnx"))
            opts = ort.SessionOptions()
            opts.intra_op_num_threads = _threads()
            opts.inter_op_num_threads = 1
            opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
            # 2-GiB host: CPU arena + mem-pattern retain ~27 MiB extra peak
            # (measured 2026-12-29, latency unchanged). Off by default;
            # AI_ORT_CPU_ARENA=1 restores ORT defaults.
            if os.environ.get("AI_ORT_CPU_ARENA", "0") != "1":
                opts.enable_cpu_mem_arena = False
                opts.enable_mem_pattern = False
            try:
                session = ort.InferenceSession(
                    str(self._root / onnx_file["local"]),
                    sess_options=opts, providers=["CPUExecutionProvider"])
            except Exception as exc:
                raise ModelUnavailableError(
                    f"could not load {kind} ONNX model: {exc}") from exc
            self._sessions[kind] = session
            return session

    def io_signature(self, kind: Kind) -> dict:
        session = self._session(kind)
        return {
            "inputs": [{"name": i.name, "shape": i.shape, "type": i.type}
                       for i in session.get_inputs()],
            "outputs": [{"name": o.name, "shape": o.shape, "type": o.type}
                        for o in session.get_outputs()],
        }

    # -- embedding (sync core; call via async wrappers from FastAPI) -------------
    def embed_image(self, data: bytes) -> EmbeddingResult:
        import numpy as np

        spec = self._spec("image")
        start = time.perf_counter()
        pixels = preprocess_image(data)
        with self._lock:
            session = self._session("image")
            input_name = session.get_inputs()[0].name
            outputs = session.run(None, {input_name: pixels})
        pooled = self._pick_pooled(outputs)
        vector = l2_normalize(np.asarray(pooled)[0])
        validate_dimension(vector, spec.get("dimension"))
        return EmbeddingResult(
            vector=vector, dimension=len(vector), model_id=spec["model_id"],
            model_version=spec["revision"], kind="image",
            latency_ms=(time.perf_counter() - start) * 1000)

    @staticmethod
    def _pick_pooled(outputs):
        """Vision export may return pooled [1,D] and/or token states [1,N,D].
        Prefer a 2-D pooled output; otherwise mean-pool tokens (documented
        fallback, recorded in docs/phase-5.md from the real signature)."""
        import numpy as np

        arrays = [np.asarray(o) for o in outputs]
        for arr in arrays:
            if arr.ndim == 2 and arr.shape[0] == 1 and arr.shape[1] > 1:
                return arr
        for arr in arrays:
            if arr.ndim == 3 and arr.shape[0] == 1:
                return arr.mean(axis=1)
        raise EmbeddingError(
            f"no pooled image output in shapes {[a.shape for a in arrays]}")

    def embed_text(self, text: str) -> EmbeddingResult:
        import numpy as np

        if not text or not text.strip():
            raise EmbeddingError("empty text")
        spec = self._spec("text")
        start = time.perf_counter()
        with self._lock:
            session = self._session("text")
            feeds, mask = self._tokenize(session, text)
            outputs = session.run(None, feeds)
        arr = np.asarray(outputs[0])
        if arr.ndim == 3:            # token-level -> mean pooling
            pooled = mean_pool(arr, mask)[0]
        elif arr.ndim == 2:          # already pooled
            pooled = arr[0]
        else:
            raise EmbeddingError(f"unexpected text output shape {arr.shape}")
        vector = l2_normalize(pooled)
        validate_dimension(vector, spec.get("dimension"))
        return EmbeddingResult(
            vector=vector, dimension=len(vector), model_id=spec["model_id"],
            model_version=spec["revision"], kind="text",
            latency_ms=(time.perf_counter() - start) * 1000)

    def _tokenize(self, session, text: str):
        import numpy as np

        if self._tokenizer is None:
            try:
                from tokenizers import Tokenizer
            except ImportError as exc:
                raise ModelUnavailableError(
                    "tokenizers not installed (pip install -r requirements.txt)"
                ) from exc
            path = self._root / "minilm" / "tokenizer.json"
            if not path.is_file():
                raise ModelUnavailableError(f"missing tokenizer: {path}")
            tok = Tokenizer.from_file(str(path))
            tok.no_padding()  # tokenizer.json pads to 128; single-text encode
            tok.enable_truncation(max_length=256)
            self._tokenizer = tok
        enc = self._tokenizer.encode(text)
        ids = np.asarray([enc.ids], dtype=np.int64)
        mask = np.asarray([enc.attention_mask], dtype=np.int64)
        available = {
            "input_ids": ids,
            "attention_mask": mask,
            "token_type_ids": np.zeros_like(ids),
        }
        feeds = {i.name: available[i.name] for i in session.get_inputs()
                 if i.name in available}
        unknown = [i.name for i in session.get_inputs() if i.name not in available]
        if unknown:
            raise EmbeddingError(f"unsupported text model inputs: {unknown}")
        return feeds, mask

    # -- idle unload ------------------------------------------------------------
    def unload(self) -> None:
        """Release sessions/tokenizer; next AI request reloads lazily."""
        with self._lock:
            with self._load_lock:
                self._sessions.clear()
                self._tokenizer = None

    def _arm_idle_timer(self) -> None:
        if self._idle_unload <= 0:
            return
        if self._idle_timer is not None:
            self._idle_timer.cancel()
        self._idle_timer = threading.Timer(self._idle_unload, self.unload)
        self._idle_timer.daemon = True
        self._idle_timer.start()

    # -- async wrappers (CPU off the event loop, serialized) ----------------------
    async def _run_bounded(self, fn, arg):
        if not self._admission.acquire(blocking=False):
            raise InferenceBusyError(
                "AI search is busy right now. Shopping, cart and "
                "checkout still work; please retry shortly.")
        try:
            loop = asyncio.get_running_loop()
            return await loop.run_in_executor(self._executor, fn, arg)
        finally:
            self._admission.release()
            self._arm_idle_timer()

    async def embed_image_async(self, data: bytes) -> EmbeddingResult:
        return await self._run_bounded(self.embed_image, data)

    async def embed_text_async(self, text: str) -> EmbeddingResult:
        return await self._run_bounded(self.embed_text, text)


_engine: InferenceEngine | None = None
_engine_lock = threading.Lock()


def get_engine() -> InferenceEngine:
    """Process-wide shared engine (one model copy per process)."""
    global _engine
    if _engine is None:
        with _engine_lock:
            if _engine is None:
                _engine = InferenceEngine()
    return _engine
