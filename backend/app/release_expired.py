"""Release expired stock reservations exactly once (repeatable command).

Usage (from backend/): python -m app.release_expired
Safe to run repeatedly / on a schedule: already-released orders are skipped
by the conditional reservation_status transition.
"""
import asyncio

from app.config import get_settings
from app.db import make_engine, make_session_factory, session_scope
from app.services import release_expired_reservations


async def main() -> int:
    settings = get_settings()
    engine = make_engine(settings.require("database_url"))
    try:
        async with session_scope(make_session_factory(engine)) as session:
            released = await release_expired_reservations(session)
        print(f"released {released} expired reservation(s)")
        return released
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
