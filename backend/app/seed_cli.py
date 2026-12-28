"""Seed CLI: python -m app.seed_cli  (uses DATABASE_URL; safe to run twice)."""
import asyncio
import json

from app.config import get_settings
from app.db import make_engine, make_session_factory
from app.seed import seed_catalog


async def main() -> None:
    settings = get_settings()
    engine = make_engine(settings.require("database_url"))
    try:
        async with make_session_factory(engine)() as session:
            report = await seed_catalog(session)
        print(json.dumps({"imported": report.imported, "skipped": report.skipped,
                          "invalid": report.invalid}, indent=2))
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
