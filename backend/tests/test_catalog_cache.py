"""Catalog cache unit tests (no DB needed)."""
import asyncio
import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import catalog_cache as cc  # noqa: E402


def setup_function():
    cc.invalidate()


def test_hit_miss_and_invalidate():
    assert cc.get(("k",)) is None
    cc.put(("k",), {"items": [1]})
    assert cc.get(("k",)) == {"items": [1]}
    cc.invalidate()
    assert cc.get(("k",)) is None


def test_ttl_expiry():
    cc.put(("k",), 1, ttl=-1)
    assert cc.get(("k",)) is None


def test_deepcopy_isolation():
    cc.put(("k",), {"items": [{"price": 1}]})
    cc.get(("k",))["items"][0]["price"] = 999
    assert cc.get(("k",))["items"][0]["price"] == 1


def test_cached_factory_runs_once():
    calls = []

    async def factory():
        calls.append(1)
        return {"total": 36}

    async def run():
        a = await cc.cached(("products", 1), factory)
        b = await cc.cached(("products", 1), factory)
        return a, b

    a, b = asyncio.run(run())
    assert a == b == {"total": 36}
    assert len(calls) == 1


def test_thread_safety_smoke():
    def worker(n):
        for i in range(200):
            cc.put((n, i % 10), i)
            cc.get((n, i % 10))

    threads = [threading.Thread(target=worker, args=(n,)) for n in range(8)]
    [t.start() for t in threads]
    [t.join() for t in threads]
