"""Catalog embedding indexer CLI (Phase 5.2).

Usage (from backend/, DATABASE_URL = development database):
  python -m app.ai.index_catalog --dry-run        # plan only, no writes
  python -m app.ai.index_catalog --limit 10       # pilot: first 10 products
  python -m app.ai.index_catalog                  # full catalog
  python -m app.ai.index_catalog --resume         # skip ready+unchanged rows
  python -m app.ai.index_catalog --retry-failed   # only failed/pending rows
  python -m app.ai.index_catalog --kinds text     # text or image only

Repeat runs are idempotent: unchanged fingerprints are skipped, changed
sources regenerate in place, stale rows (old revision / removed source /
archived product) are deactivated. Safe to interrupt and --resume.
"""
import argparse
import asyncio
import sys

from app.ai.indexing import index_catalog
from app.config import get_settings
from app.db import make_engine, make_session_factory


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--retry-failed", action="store_true")
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--kinds", default="text,image")
    args = parser.parse_args()
    kinds = tuple(k.strip() for k in args.kinds.split(",") if k.strip())
    if not set(kinds) <= {"text", "image"}:
        parser.error("--kinds must be text, image, or text,image")

    settings = get_settings()
    engine = make_engine(settings.require("database_url"))
    try:
        async with make_session_factory(engine)() as session:
            report = await index_catalog(
                session, limit=args.limit, dry_run=args.dry_run,
                resume=args.resume, retry_failed=args.retry_failed,
                batch_size=args.batch_size, kinds=kinds)
    finally:
        await engine.dispose()
    print(report.summary())
    for failure in report.failures:
        print(f"  FAIL {failure}")
    return 1 if report.failed else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
