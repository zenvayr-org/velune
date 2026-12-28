"""Phase 5.1 inference tests.

Unit tests run without model files. Real-model tests are skipped (not
faked) when weights are absent; run `python -m app.ai.download_models`
then `python -m app.ai.smoke` for the full real check.
"""
import io
import math
from pathlib import Path

import pytest

from app.ai.inference import (
    EmbeddingError,
    InferenceEngine,
    ModelUnavailableError,
    l2_normalize,
    load_manifest,
    mean_pool,
    model_dir,
    preprocess_image,
    validate_dimension,
)


def test_manifest_pins_revisions_checksums_licenses():
    m = load_manifest()
    assert m["models"]["image"]["dimension"] == 768
    assert m["models"]["text"]["dimension"] == 384
    for spec in m["models"].values():
        assert len(spec["revision"]) == 40
        assert "apache-2.0" in spec["license"]
        for f in spec["files"]:
            assert f["sha256"] and len(f["sha256"]) == 64
            assert f["bytes"] > 0


def test_l2_normalize_and_rejections():
    v = l2_normalize([3.0, 4.0])
    assert v == pytest.approx((0.6, 0.8))
    with pytest.raises(EmbeddingError):
        l2_normalize([0.0, 0.0])
    with pytest.raises(EmbeddingError):
        l2_normalize([1.0, float("nan")])
    with pytest.raises(EmbeddingError):
        l2_normalize([float("inf"), 1.0])
    with pytest.raises(EmbeddingError):
        validate_dimension((1.0, 2.0), 384)


def test_mean_pool_respects_attention_mask():
    emb = [[[1.0, 3.0], [3.0, 5.0], [100.0, 100.0]]]
    pooled = mean_pool(emb, [[1, 1, 0]])
    assert pooled[0].tolist() == pytest.approx([2.0, 4.0])


def test_preprocess_image_shape_range_and_bad_input():
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (10, 20), (255, 0, 0)).save(buf, format="PNG")
    arr = preprocess_image(buf.getvalue())
    assert arr.shape == (1, 3, 256, 256)
    assert arr.dtype.name == "float32"
    assert float(arr[0, 0].max()) == pytest.approx(1.0)   # red: (1-.5)/.5
    assert float(arr[0, 1].max()) == pytest.approx(-1.0)  # green: (0-.5)/.5
    with pytest.raises(EmbeddingError):
        preprocess_image(b"not an image")


def test_missing_models_are_explicitly_unavailable(tmp_path: Path):
    engine = InferenceEngine(root=tmp_path)
    for status in engine.statuses():
        assert status.available is False
        assert "download_models" in status.detail
    with pytest.raises(ModelUnavailableError):
        engine.embed_text("scarlet blazer")


def _models_present() -> bool:
    engine = InferenceEngine()
    return all(s.available for s in engine.statuses())


@pytest.mark.skipif(not _models_present(),
                    reason="real model weights not downloaded (see docs/phase-5.md)")
def test_real_encoders_repeatable_finite_dimensions():
    from PIL import Image

    engine = InferenceEngine()
    buf = io.BytesIO()
    Image.new("RGB", (300, 400), (172, 16, 36)).save(buf, format="JPEG")
    img1 = engine.embed_image(buf.getvalue())
    img2 = engine.embed_image(buf.getvalue())
    assert img1.dimension == 768
    assert all(math.isfinite(x) for x in img1.vector)
    assert sum(a * b for a, b in zip(img1.vector, img2.vector)) == pytest.approx(1.0, abs=1e-5)

    txt1 = engine.embed_text("scarlet sculpted blazer with strong shoulders")
    txt2 = engine.embed_text("mini tote bag in black leather")
    assert txt1.dimension == 384
    assert all(math.isfinite(x) for x in txt1.vector)
    cos = sum(a * b for a, b in zip(txt1.vector, txt2.vector))
    assert -1.0 <= cos < 0.99  # different descriptions must differ
    assert model_dir().name == "models"


@pytest.mark.asyncio
async def test_bounded_queue_busy_response(monkeypatch):
    """Phase 8.2: admission is bounded; overflow gets InferenceBusyError
    (mapped to 503 ai_busy) instead of queueing unboundedly."""
    import threading as _t
    from app.ai.inference import InferenceBusyError, InferenceEngine
    monkeypatch.setenv("AI_MAX_QUEUE", "0")
    engine = InferenceEngine()
    assert engine._admission.acquire(blocking=False)  # occupy the only slot
    try:
        with pytest.raises(InferenceBusyError):
            await engine.embed_text_async("burgundy blazer")
    finally:
        engine._admission.release()


def test_lazy_loading_and_idle_unload(monkeypatch):
    """2-GiB host: no session exists before first AI use; unload releases
    sessions and the next request would reload lazily."""
    monkeypatch.setenv("AI_IDLE_UNLOAD_SECONDS", "5")
    engine = InferenceEngine()
    assert engine._idle_unload == 5
    assert all(not s.loaded for s in engine.statuses())
    engine._sessions["text"] = object()  # simulate a loaded session
    engine.unload()
    assert engine._sessions == {}
    assert all(not s.loaded for s in engine.statuses())
