"""Phase 5.4 deterministic colour extraction + harmony suggestions.

Bounded sampling (<=4096 px, centre-weighted), deterministic K-Means
(k<=3, fixed quantile init, no RNG -> repeatable), near-white studio
backdrop pixels are excluded unless the garment itself is near-white
everywhere. Approved variant swatches (color_hex) are preferred over
photo extraction; an admin override always wins. Harmony is a styling
suggestion only, never a claim about the garment.
"""
from __future__ import annotations

import colorsys
import io
import math

import numpy as np

EXTRACTION_VERSION = "kmeans-v1"
MAX_SAMPLES = 4096
MAX_COLORS = 3


def _hex(rgb) -> str:
    return "#" + "".join(f"{max(0, min(255, round(c))):02x}" for c in rgb)


def hex_to_rgb(value: str) -> tuple[int, int, int]:
    v = value.lstrip("#")
    return tuple(int(v[i:i + 2], 16) for i in (0, 2, 4))  # type: ignore[return-value]


def extract_colors(data: bytes, k: int = MAX_COLORS) -> list[dict]:
    """Return [{hex, proportion}] sorted desc, <=3, proportions sum ~1."""
    from PIL import Image

    with Image.open(io.BytesIO(data)) as img:
        rgb = img.convert("RGB")
    # Bounded sampling: shrink so total pixels <= MAX_SAMPLES, centre crop
    # first (garment usually centred; edges are backdrop).
    w, h = rgb.size
    crop = rgb.crop((w // 6, h // 8, w - w // 6, h - h // 8)) if w > 60 and h > 60 else rgb
    side = max(8, int(math.sqrt(MAX_SAMPLES)))
    crop.thumbnail((side, side))
    px = np.asarray(crop, dtype=np.float64).reshape(-1, 3)
    if len(px) == 0:
        return []
    # Drop near-white / very low-saturation bright backdrop pixels, unless
    # that would remove almost everything (white garment on white backdrop).
    mx, mn = px.max(axis=1), px.min(axis=1)
    backdrop = (mn > 235) & ((mx - mn) < 18)
    kept = px[~backdrop]
    if len(kept) >= max(32, len(px) // 20):
        px = kept
    # Deterministic init: luminance quantiles of the sample.
    order = np.argsort(px.sum(axis=1))
    sorted_px = px[order]
    kk = min(k, len({tuple(p) for p in px[::max(1, len(px) // 512)]}) or 1)
    centres = np.array([sorted_px[min(len(px) - 1, int((i + 0.5) * len(px) / kk))]
                        for i in range(kk)], dtype=np.float64)
    labels = np.zeros(len(px), dtype=int)
    for _ in range(50):
        dists = ((px[:, None, :] - centres[None, :, :]) ** 2).sum(axis=2)
        new_labels = dists.argmin(axis=1)
        if (new_labels == labels).all() and _ > 0:
            labels = new_labels
            break
        labels = new_labels
        for j in range(kk):
            members = px[labels == j]
            if len(members):
                centres[j] = members.mean(axis=0)
    out = []
    for j in range(kk):
        share = float((labels == j).mean())
        if share >= 0.03:
            out.append({"hex": _hex(centres[j]), "proportion": round(share, 4)})
    out.sort(key=lambda c: -c["proportion"])
    total = sum(c["proportion"] for c in out) or 1.0
    for c in out:
        c["proportion"] = round(c["proportion"] / total, 4)
    return out[:MAX_COLORS]


def _hsv(hex_value: str) -> tuple[float, float, float]:
    r, g, b = (c / 255 for c in hex_to_rgb(hex_value))
    return colorsys.rgb_to_hsv(r, g, b)


def harmony_score(a: str, b: str) -> float:
    """0..1 styling-suggestion score: neutrals pair with anything;
    analogous/complementary hues score high, clashing mid hues lower."""
    try:
        h1, s1, v1 = _hsv(a)
        h2, s2, v2 = _hsv(b)
    except (ValueError, IndexError):
        return 0.5
    if s1 < 0.12 or s2 < 0.12:            # neutral (black/white/grey/beige-ish)
        return 0.9
    if v1 < 0.12 or v2 < 0.12:            # near-black anchors an outfit
        return 0.85
    diff = abs(h1 - h2)
    diff = min(diff, 1 - diff) * 360      # 0..180
    if diff <= 35:                        # analogous / tonal
        return 0.95 - diff / 35 * 0.15
    if diff >= 150:                       # complementary
        return 0.8 + (diff - 150) / 30 * 0.1
    if 80 <= diff <= 110:                 # triadic-ish, wearable with care
        return 0.55
    return 0.35                           # clash zone


def palette_harmony(source: list[dict], candidate: list[dict]) -> float | None:
    """Proportion-weighted best pairing; None when either palette empty."""
    if not source or not candidate:
        return None
    score = 0.0
    for s in source:
        best = max(harmony_score(s["hex"], c["hex"]) for c in candidate)
        score += best * s.get("proportion", 1.0 / len(source))
    return round(min(1.0, score), 4)
