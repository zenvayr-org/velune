"""Phase 6.2 product-media adapters (Cloudinary signed + local test).

Security boundary:
- The Cloudinary API secret lives only in FastAPI settings. The browser
  receives exactly the scoped signed fields for one server-chosen
  ``public_id``; arbitrary signing parameters are never accepted.
- Uploads never overwrite: ``overwrite=false`` and each intent gets a
  unique asset id, so a failed replacement leaves the original intact.
- Finalize verifies the provider response signature AND authoritative
  metadata (Cloudinary Admin API via the official SDK when live; the
  local adapter's own record in development) against the pending intent.
- Customer portraits and visual-search submissions are excluded: this
  module is only reachable from admin product-media routes.
- Credentials alone do not authorize live uploads: the Cloudinary path
  runs only when MEDIA_BACKEND=cloudinary is set explicitly.
"""
from __future__ import annotations

import hashlib
import hmac
import io
import time
import uuid
from dataclasses import dataclass
from pathlib import Path

from PIL import Image

from app.config import BACKEND_DIR, Settings
from app.errors import ApiError

ALLOWED_FORMATS = ("jpg", "jpeg", "png", "webp")
_FORMAT_BY_PIL = {"JPEG": "jpg", "PNG": "png", "WEBP": "webp"}


@dataclass(frozen=True)
class AssetMetadata:
    public_id: str
    version: int
    width: int
    height: int
    format: str
    bytes: int
    secure_url: str
    resource_type: str = "image"


def new_public_id(settings: Settings, product_slug: str) -> str:
    folder = settings.cloudinary_folder.strip("/")
    return f"{folder}/{product_slug}/{uuid.uuid4().hex}"


def responsive_url(secure_url: str, width: int = 1200) -> str:
    """Cloudinary responsive delivery transform; passthrough otherwise."""
    marker = "/image/upload/"
    if marker in secure_url and "res.cloudinary.com" in secure_url:
        return secure_url.replace(
            marker, f"{marker}w_{width},c_limit,f_auto,q_auto/", 1)
    return secure_url


# ------------------------------------------------------------------ signing

def sign_upload_params(settings: Settings, public_id: str,
                       timestamp: int | None = None) -> dict:
    """Scoped signed fields for one direct browser upload (official SDK)."""
    import cloudinary.utils

    ts = int(timestamp or time.time())
    params = {
        "public_id": public_id,
        "timestamp": ts,
        "overwrite": "false",
        "unique_filename": "false",
        "use_filename": "false",
        "resource_type": "image",
        # Server-controlled incoming transformation: cap dimensions, strip
        # metadata (EXIF/GPS) before storage.
        "transformation": "w_2400,h_2400,c_limit,fl_strip_profile",
    }
    signature = cloudinary.utils.api_sign_request(
        params, settings.cloudinary_api_secret or "")
    return {
        "provider": "cloudinary",
        "upload_url": ("https://api.cloudinary.com/v1_1/"
                       f"{settings.cloudinary_cloud_name}/image/upload"),
        "fields": {**params, "api_key": settings.cloudinary_api_key,
                   "signature": signature},
    }


def verify_response_signature(settings: Settings, *, public_id: str,
                              version: int, signature: str) -> bool:
    """Cloudinary upload-response signature: SHA1(public_id=..&version=..+secret)."""
    expected = hashlib.sha1(
        f"public_id={public_id}&version={version}"
        f"{settings.cloudinary_api_secret or ''}".encode()).hexdigest()
    return hmac.compare_digest(expected, signature or "")


async def fetch_authoritative_metadata(settings: Settings,
                                       public_id: str) -> AssetMetadata:
    """Admin API resource lookup via the official SDK (safe-retry read)."""
    import asyncio

    import cloudinary
    import cloudinary.api

    from app.providers import bounded_retry

    cloudinary.config(
        cloud_name=settings.cloudinary_cloud_name,
        api_key=settings.cloudinary_api_key,
        api_secret=settings.cloudinary_api_secret, secure=True)

    def _fetch() -> dict:
        return cloudinary.api.resource(public_id, resource_type="image")

    try:
        data = await bounded_retry(
            lambda: asyncio.to_thread(_fetch), settings=settings, safe=True)
    except Exception:
        raise ApiError(502, "media_provider_unavailable",
                       "Could not verify the uploaded asset with the provider.")
    return AssetMetadata(
        public_id=data["public_id"], version=int(data["version"]),
        width=int(data["width"]), height=int(data["height"]),
        format=str(data["format"]).lower(), bytes=int(data["bytes"]),
        secure_url=data["secure_url"],
        resource_type=str(data.get("resource_type", "image")))


# ------------------------------------------------------------- local adapter

class LocalMediaAdapter:
    """Development adapter: same intent/finalize contract, no external
    writes. Files land in a git-ignored directory; the 'signature' is an
    HMAC over public_id+version with a server-only local secret derived
    from SERVICE_AUTH_SECRET (never sent to the browser)."""

    def __init__(self, settings: Settings):
        self.settings = settings
        base = Path(settings.media_local_dir)
        self.root = base if base.is_absolute() else BACKEND_DIR / base

    def _secret(self) -> bytes:
        seed = self.settings.service_auth_secret or "velune-local-media-dev"
        return hashlib.sha256(f"media:{seed}".encode()).digest()

    def signature(self, public_id: str, version: int) -> str:
        return hmac.new(self._secret(),
                        f"public_id={public_id}&version={version}".encode(),
                        hashlib.sha256).hexdigest()

    def verify(self, public_id: str, version: int, signature: str) -> bool:
        return hmac.compare_digest(self.signature(public_id, version),
                                   signature or "")

    def _path(self, public_id: str, fmt: str) -> Path:
        safe = public_id.replace("/", "__")
        return self.root / f"{safe}.{fmt}"

    def store(self, public_id: str, data: bytes) -> AssetMetadata:
        """Validate decoded image + policy, persist, return metadata."""
        if len(data) > self.settings.media_max_bytes:
            raise ApiError(413, "image_too_large",
                           "That image exceeds the upload size limit.")
        try:
            with Image.open(io.BytesIO(data)) as img:
                img.verify()
            with Image.open(io.BytesIO(data)) as img:
                fmt = _FORMAT_BY_PIL.get(img.format or "")
                width, height = img.size
        except Exception:
            raise ApiError(422, "invalid_image",
                           "Upload a valid JPEG, PNG or WebP image.")
        if fmt is None:
            raise ApiError(422, "invalid_image",
                           "Upload a valid JPEG, PNG or WebP image.")
        if width * height > self.settings.media_max_pixels:
            raise ApiError(413, "image_too_large",
                           "That image exceeds the pixel limit.")
        self.root.mkdir(parents=True, exist_ok=True)
        path = self._path(public_id, fmt)
        if path.exists():  # never overwrite an existing asset
            raise ApiError(409, "asset_exists",
                           "That asset already exists; request a new intent.")
        path.write_bytes(data)
        version = int(time.time())
        return AssetMetadata(
            public_id=public_id, version=version, width=width, height=height,
            format=fmt, bytes=len(data),
            secure_url=f"/api/store/admin/media/local-assets/{public_id}.{fmt}")

    def metadata(self, public_id: str) -> AssetMetadata | None:
        for fmt in ("jpg", "png", "webp"):
            path = self._path(public_id, fmt)
            if path.exists():
                with Image.open(path) as img:
                    width, height = img.size
                return AssetMetadata(
                    public_id=public_id, version=int(path.stat().st_mtime),
                    width=width, height=height, format=fmt,
                    bytes=path.stat().st_size,
                    secure_url=("/api/store/admin/media/local-assets/"
                                f"{public_id}.{fmt}"))
        return None

    def read(self, public_id: str, fmt: str) -> bytes | None:
        path = self._path(public_id, fmt)
        return path.read_bytes() if path.exists() else None
