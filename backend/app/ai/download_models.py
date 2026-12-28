"""Download pinned Phase 5.1 model artifacts (separate from app startup).

Usage (from backend/):  python -m app.ai.download_models [--force]
Fetches exactly the files/revisions in manifest.json from Hugging Face,
verifies byte size and SHA-256 where pinned, writes under AI_MODEL_DIR
(default backend/models/, git-ignored). Weights are never committed.
"""
from __future__ import annotations

import argparse
import sys
import urllib.request
from pathlib import Path

from app.ai.inference import load_manifest, model_dir, sha256_file


def download(force: bool = False) -> int:
    manifest = load_manifest()
    root = model_dir()
    failures = 0
    for kind, spec in manifest["models"].items():
        for f in spec["files"]:
            dest = root / f["local"]
            if dest.is_file() and not force:
                ok = _verify(dest, f)
                print(f"[skip] {f['local']} ({'verified' if ok else 'PRESENT BUT MISMATCH'})")
                failures += 0 if ok else 1
                continue
            url = (f"https://huggingface.co/{spec['artifact_repo']}/resolve/"
                   f"{spec['revision']}/{f['path']}")
            dest.parent.mkdir(parents=True, exist_ok=True)
            tmp = dest.with_suffix(dest.suffix + ".part")
            print(f"[get ] {kind}: {url}")
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "velune-phase5"})
                with urllib.request.urlopen(req, timeout=120) as resp, tmp.open("wb") as fh:
                    while chunk := resp.read(1 << 20):
                        fh.write(chunk)
            except Exception as exc:
                print(f"[fail] {f['local']}: {exc}")
                tmp.unlink(missing_ok=True)
                failures += 1
                continue
            if not _verify(tmp, f):
                print(f"[fail] {f['local']}: size/checksum mismatch, discarded")
                tmp.unlink(missing_ok=True)
                failures += 1
                continue
            tmp.replace(dest)
            print(f"[ok  ] {f['local']} {dest.stat().st_size} bytes "
                  f"sha256={sha256_file(dest)}")
    return 1 if failures else 0


def _verify(path: Path, spec_file: dict) -> bool:
    if spec_file.get("bytes") and path.stat().st_size != spec_file["bytes"]:
        return False
    if spec_file.get("sha256") and sha256_file(path) != spec_file["sha256"]:
        return False
    return True


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--force", action="store_true", help="re-download all files")
    sys.exit(download(force=parser.parse_args().force))
