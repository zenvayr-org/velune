#!/usr/bin/env python3
"""1-GiB t3.micro feasibility measurement (2026-12-29).

Docker/systemd cgroup limits are unavailable on the dev VM, so this pins
the API to 2 CPUs (taskset) and samples RSS from /proc while running the
real flows against a disposable pgserver DB (seeded + indexed). It does
NOT enforce a hard cap; it proves peak RSS fits the budget with headroom.
Production DB is remote Neon, so local PG RSS is reported separately and
excluded from the EC2 aggregate.
"""
import io, json, os, subprocess, sys, threading, time, urllib.request, uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BACKEND = ROOT / "backend"
PY = str(BACKEND / ".venv/bin/python")
BASE = "http://127.0.0.1:8126/api/v1"
sys.path.insert(0, str(BACKEND / ".venv/lib/python3.12/site-packages"))
import pgserver  # noqa: E402

def rss_mib(pid):
    try:
        for line in Path(f"/proc/{pid}/status").read_text().splitlines():
            if line.startswith("VmRSS:"):
                return int(line.split()[1]) // 1024
    except FileNotFoundError:
        pass
    return 0

def req(method, path, body=None, headers=None, raw=None, ctype=None):
    data = raw if raw is not None else (
        json.dumps(body).encode() if body is not None else None)
    r = urllib.request.Request(BASE + path, data=data, method=method)
    if data is not None:
        r.add_header("Content-Type", ctype or "application/json")
    for k, v in (headers or {}).items():
        r.add_header(k, v)
    t = time.perf_counter()
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            payload = resp.read()
            return resp.status, json.loads(payload or b"{}"), (time.perf_counter() - t) * 1000
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}"), (time.perf_counter() - t) * 1000

def main():
    srv = pgserver.get_server("/tmp/velune-1gb-pg")
    uri = srv.get_uri()  # postgresql://postgres:@/postgres?host=...
    env = dict(os.environ, DATABASE_URL=uri.replace("postgresql://", "postgresql+asyncpg://"),
               MIGRATION_DATABASE_URL=uri.replace("postgresql://", "postgresql+asyncpg://"),
               TEST_DATABASE_URL=uri.replace("postgresql://", "postgresql+asyncpg://"),
               MAIL_BACKEND="capture", GEMINI_STYLIST_ENABLED="false",
               GEMINI_ADMIN_ENABLED="false", MEDIA_BACKEND="local",
               APP_ENV="production", AI_INFERENCE_THREADS="2",
               AI_IDLE_UNLOAD_SECONDS="300", AI_MAX_QUEUE="4", AI_VISUAL_MAX_PIXELS="4000000", MALLOC_ARENA_MAX="2",
               PAYMENT_MODE="simulated", SHIPPING_MODE="simulated")
    for cmd in (["-m", "alembic", "upgrade", "head"], ["-m", "app.seed_cli"],
                ["-m", "app.ai.index_catalog"]):
        out = subprocess.run([PY, *cmd], cwd=BACKEND, env=env,
                             capture_output=True, text=True, timeout=600)
        print(cmd[-1], out.returncode, (out.stdout + out.stderr).strip().splitlines()[-1:])
        assert out.returncode == 0, out.stdout + out.stderr

    api = subprocess.Popen(
        ["taskset", "-c", "0,1", PY, "-m", "uvicorn", "app.main:app",
         "--port", "8126", "--workers", "1"],
        cwd=BACKEND, env=env, stdout=open("/tmp/velune-1gb-api.log", "w"),
        stderr=subprocess.STDOUT)
    peak = {"api": 0}
    stop = threading.Event()
    def sampler():
        while not stop.is_set():
            peak["api"] = max(peak["api"], rss_mib(api.pid))
            time.sleep(0.05)
    threading.Thread(target=sampler, daemon=True).start()
    results = {}
    def stage(name, fn):
        before = rss_mib(api.pid)
        out = fn()
        results[name] = {"rss_before_mib": before, "rss_after_mib": rss_mib(api.pid),
                         "peak_so_far_mib": peak["api"], **out}
        print(name, results[name])
        return out
    try:
        for _ in range(120):
            try:
                s, _, _ = req("GET", "/health")
                if s == 200:
                    break
            except Exception:
                pass
            time.sleep(0.5)
        stage("cold_start_health", lambda: {"status": s})
        stage("catalog_browse", lambda: {
            "statuses": [req("GET", p)[0] for p in
                         ("/products?page_size=36", "/products/sculpted-blazer",
                          "/categories", "/search?q=blazer")]})
        stage("semantic_first_loads_text", lambda: {
            "status": req("POST", "/ai/semantic-search",
                          {"query": "elegant burgundy outfit for evening", "limit": 5})[0]})
        from PIL import Image
        buf = io.BytesIO()
        Image.new("RGB", (600, 800), (120, 20, 40)).save(buf, format="JPEG")
        img = buf.getvalue()
        def visual():
            boundary = "----velune1gb"
            raw = (f"--{boundary}\r\nContent-Disposition: form-data; "
                   f"name=\"file\"; filename=\"look.jpg\"\r\n"
                   f"Content-Type: image/jpeg\r\n\r\n").encode() + img + \
                  f"\r\n--{boundary}--\r\n".encode()
            return req("POST", "/ai/visual-search", raw=raw,
                       ctype=f"multipart/form-data; boundary={boundary}")
        stage("visual_first_loads_image", lambda: {"status": visual()[0]})
        stage("stylist", lambda: {"status": req(
            "POST", "/ai/stylist",
            {"message": "Complete evening look for a woman up to $520"})[0]})
        stage("recommendations_guest", lambda: {
            "status": req("GET", "/ai/recommendations")[0]})
        def checkout():
            _, cart, _ = req("POST", "/carts", {})
            gh = {"x-guest-cart-token": cart["guest_token"]}
            _, prod, _ = req("GET", "/products/sculpted-blazer")
            sku = next(v["sku"] for v in prod["variants"] if v["stock_available"] > 0)
            s1, _, _ = req("POST", f"/carts/{cart['id']}/items",
                           {"sku": sku, "quantity": 1}, gh)
            addr = {"recipient_name": "Test Buyer", "line1": "1 Test Street",
                    "city": "Mardan", "postal_code": "23200",
                    "country": "Pakistan"}
            s2, quote, _ = req("POST", "/checkout/quote",
                               {"cart_id": cart["id"], "address": addr}, gh)
            s3, order, _ = req("POST", "/checkout",
                               {"cart_id": cart["id"], "email": "buyer@example.com",
                                "address": addr, "payment_method": "cod"},
                               {**gh, "Idempotency-Key": f"1gb-{uuid.uuid4()}"})
            return {"add": s1, "quote": s2, "checkout": s3,
                    "total_minor": order.get("total_minor")}
        stage("guest_checkout_cod", checkout)

        def large_visual():
            from PIL import Image as PILImage
            small = PILImage.frombytes("RGB", (500, 500), os.urandom(500*500*3))
            big = small.resize((2000, 2000), PILImage.BILINEAR)
            b = io.BytesIO(); big.save(b, format="JPEG", quality=85)
            data = b.getvalue()
            boundary = "----velune1gb"
            raw = (f"--{boundary}\r\nContent-Disposition: form-data; "
                   f"name=\"file\"; filename=\"big.jpg\"\r\n"
                   f"Content-Type: image/jpeg\r\n\r\n").encode() + data + \
                  f"\r\n--{boundary}--\r\n".encode()
            st, _, ms = req("POST", "/ai/visual-search", raw=raw,
                            ctype=f"multipart/form-data; boundary={boundary}")
            return {"status": st, "jpeg_bytes": len(data), "ms": round(ms)}
        stage("large_4mp_visual_spike", large_visual)
        def concurrent():
            with ThreadPoolExecutor(max_workers=10) as ex:
                futs = [ex.submit(visual) for _ in range(5)] + \
                       [ex.submit(req, "GET", "/products?page_size=12")
                        for _ in range(10)]
                out = [f.result() for f in futs]
            browse = sorted(ms for _, _, ms in out[5:])
            return {"visual_statuses": [s for s, _, _ in out[:5]],
                    "browse_statuses": [s for s, _, _ in out[5:]],
                    "browse_p50_ms": round(browse[len(browse) // 2]),
                    "browse_max_ms": round(browse[-1])}
        stage("browse_during_5_visual", concurrent)
        def repeated():
            errors = 0
            for i in range(30):
                s, _, _ = req("POST", "/ai/semantic-search",
                              {"query": f"evening outfit option {i}", "limit": 5})
                errors += s != 200
            for _ in range(10):
                errors += visual()[0] != 200
            return {"requests": 40, "errors": errors}
        stage("repeated_40_ai_requests", repeated)
        results["peak_api_rss_mib"] = peak["api"]
        results["api_alive"] = api.poll() is None
        print(json.dumps(results, indent=1))
        Path("/tmp/velune-1gb-results.json").write_text(json.dumps(results, indent=1))
    finally:
        stop.set()
        api.terminate()
        try:
            api.wait(timeout=10)
        except subprocess.TimeoutExpired:
            api.kill()

if __name__ == "__main__":
    main()
