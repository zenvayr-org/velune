# VÉLUNE FastAPI + AI runtime (Phase 8.2). Build linux/amd64:
#   docker build --platform linux/amd64 -t velune-api:<immutable-tag> backend/
# Model weights are NOT baked in (single shared cache volume, pinned by
# app/ai/manifest.json; fetch via `python -m app.ai.download_models`).
FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    AI_MODEL_DIR=/var/lib/velune/models AI_INFERENCE_THREADS=2 AI_MAX_QUEUE=8 \
    APP_ENV=production LOG_FORMAT=json
WORKDIR /srv/velune
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
 && useradd --system --uid 10001 --home /srv/velune velune \
 && mkdir -p /var/lib/velune/models && chown -R velune:velune /var/lib/velune
COPY app ./app
COPY alembic ./alembic
COPY alembic.ini ./alembic.ini
COPY seed ./seed
USER velune
EXPOSE 8100
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8100/health', timeout=4)"
# ONE worker: models load once per process; never scale workers on 4 GiB.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8100", "--workers", "1", "--proxy-headers", "--forwarded-allow-ips", "127.0.0.1"]
