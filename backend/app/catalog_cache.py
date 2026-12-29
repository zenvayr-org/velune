"""In-memory TTL cache for public catalog reads.

EC2 (Mumbai) -> Neon (us-east) round-trips make even batched catalog
queries take seconds; a full page can exceed the frontend proxy
timeout. Public catalog data changes rarely, so serialized responses
are cached for 120s keyed by request parameters. Admin endpoints never
read this cache, and any successful admin mutation invalidates it
(see middleware in main.py), so admin edits are never stale.
Thread-safe; values are deep-copied in and out.
"""
import copy
import threading
import time

TTL_SECONDS = 120.0
MAX_ENTRIES = 512

_lock = threading.Lock()
_store: dict = {}


def get(key):
    now = time.monotonic()
    with _lock:
        entry = _store.get(key)
        if entry is None:
            return None
        expires, value = entry
        if expires <= now:
            del _store[key]
            return None
        return copy.deepcopy(value)


def put(key, value, ttl: float = TTL_SECONDS) -> None:
    with _lock:
        if len(_store) >= MAX_ENTRIES:
            _store.clear()
        _store[key] = (time.monotonic() + ttl, copy.deepcopy(value))


def invalidate() -> None:
    with _lock:
        _store.clear()


async def cached(key, factory):
    """Return cached value or compute, store and return it.

    Concurrent cold misses may both compute (acceptable; last write
    wins) rather than holding a lock across the DB query.
    """
    hit = get(key)
    if hit is not None:
        return hit
    value = await factory()
    put(key, value)
    return value
