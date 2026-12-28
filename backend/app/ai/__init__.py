"""Phase 5 AI inference (5.1: local ONNX encoders, lazy + unavailable-safe)."""
from app.ai.inference import (  # noqa: F401
    EmbeddingError,
    EmbeddingResult,
    InferenceEngine,
    ModelStatus,
    ModelUnavailableError,
    get_engine,
    load_manifest,
)
