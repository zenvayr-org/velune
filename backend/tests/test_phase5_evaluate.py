"""5.7 eval harness: metrics + eval-set integrity (no DB/models needed)."""
import json
from pathlib import Path

from app.ai.evaluate import metrics, transform

EVAL = Path(__file__).resolve().parent.parent / "eval" / "phase5_eval_set.json"
CATALOG = Path(__file__).resolve().parent.parent / "seed" / "catalog.json"


def test_metrics():
    m = metrics(["a", "x", "b", "y", "z", "c"], ["a", "b", "c"])
    assert m["p_at_5"] == 0.4
    assert m["recall_at_10"] == 1.0
    assert m["mrr"] == 1.0
    assert metrics(["x"], ["a"])["mrr"] == 0.0


def test_eval_set_shape_and_real_slugs():
    data = json.loads(EVAL.read_text())
    slugs = {p["slug"] for p in json.loads(CATALOG.read_text())["products"]}
    assert len(data["text_queries"]) == 20
    assert len(data["visual_queries"]["queries"]) == 10
    assert len(data["outfit_requests"]) == 10
    for q in data["text_queries"]:
        assert q["relevant"] and set(q["relevant"]) <= slugs
    for q in data["visual_queries"]["queries"]:
        assert q["source_slug"] in slugs
    assert data["review_template"]["fields"]


def test_transform_produces_jpeg():
    from PIL import Image
    import io
    buf = io.BytesIO()
    Image.new("RGB", (800, 600), (10, 20, 30)).save(buf, "PNG")
    out = transform(buf.getvalue())
    assert out[:2] == b"\xff\xd8"
    assert Image.open(io.BytesIO(out)).size[0] <= 512
