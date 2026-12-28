"""Phase 6.2 admin product-media routes (intent → upload → finalize).

Admin role is enforced on every route. The browser uploads directly to
Cloudinary with scoped signed fields (or to the local adapter endpoint in
development); FastAPI finalizes only after verifying signature +
authoritative metadata against the pending intent. Previous images are
preserved until a replacement finalize succeeds. Changed image
embeddings are marked stale and reindexing is triggered for the product.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, File, Request, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import media as media_core
from app import models as m
from app import services as svc
from app.ai.indexing import index_catalog, stale_embeddings
from app.deps import Principal, get_session, require_admin, settings_for
from app.errors import ApiError, conflict, not_found, unprocessable
from app.providers import provider_status

router = APIRouter(prefix="/admin", tags=["admin-media"])


class IntentIn(BaseModel):
    alt: str = Field(default="", max_length=400)
    # add: append (position optional); replace: swap this image on finalize
    replace_image_id: uuid.UUID | None = None
    position: int | None = Field(default=None, ge=0)
    primary: bool = False


class FinalizeIn(BaseModel):
    public_id: str = Field(min_length=1, max_length=300)
    version: int = Field(gt=0)
    signature: str = Field(min_length=1, max_length=256)
    # Client-reported values are cross-checked, never trusted.
    format: str | None = None
    bytes: int | None = None
    width: int | None = None
    height: int | None = None
    resource_type: str = "image"


class OrderIn(BaseModel):
    image_ids: list[uuid.UUID] = Field(min_length=1, max_length=50)


class ImagePatchIn(BaseModel):
    alt: str | None = Field(default=None, max_length=400)
    primary: bool = False


def image_out(img: m.ProductImage) -> dict:
    return {
        "id": img.id, "src": img.src,
        "responsive_src": media_core.responsive_url(img.src),
        "alt": img.alt, "position": img.position,
        "is_primary": img.position == 0,
        "provider": img.provider, "public_id": img.public_id,
        "version": img.version, "width": img.width, "height": img.height,
        "format": img.format, "bytes": img.bytes,
    }


async def _product(session: AsyncSession, slug: str) -> m.Product:
    p = (await session.execute(
        select(m.Product).options(*svc.PRODUCT_LOAD)
        .where(m.Product.slug == slug))).scalar_one_or_none()
    if p is None:
        raise not_found("Product")
    return p


def _require_media_ready(request: Request) -> str:
    """Return active backend; fail clearly when selected but incomplete."""
    settings = settings_for(request)
    status = provider_status(settings)["media"]
    if status.state.value == "incomplete":
        raise ApiError(503, "media_not_configured",
                       "Media provider is selected but incomplete: missing "
                       + ", ".join(status.missing) + ".")
    return settings.media_backend


@router.get("/products/{slug}/media")
async def list_media(slug: str, request: Request,
                     session: AsyncSession = Depends(get_session),
                     _: Principal = Depends(require_admin)):
    product = await _product(session, slug)
    return {
        "product_slug": slug,
        "provider": provider_status(settings_for(request))["media"].public(),
        "backend": settings_for(request).media_backend,
        "images": [image_out(i) for i in product.images],
    }


@router.post("/products/{slug}/media/intents", status_code=201)
async def create_intent(slug: str, payload: IntentIn, request: Request,
                        session: AsyncSession = Depends(get_session),
                        admin: Principal = Depends(require_admin)):
    backend = _require_media_ready(request)
    settings = settings_for(request)
    product = await _product(session, slug)
    replace = None
    if payload.replace_image_id is not None:
        replace = await session.get(m.ProductImage, payload.replace_image_id)
        if replace is None or replace.product_id != product.id:
            raise not_found("Image")
        position = replace.position
    elif payload.primary:
        position = 0
    elif payload.position is not None:
        position = payload.position
    else:
        position = (max((i.position for i in product.images), default=-1) + 1)
    public_id = media_core.new_public_id(settings, slug)
    intent = m.MediaUploadIntent(
        product_id=product.id, admin_user_id=admin.user_id, provider=backend,
        public_id=public_id,
        mode="replace" if replace else "add",
        replace_image_id=replace.id if replace else None,
        position=position, alt=payload.alt,
        allowed_formats=list(media_core.ALLOWED_FORMATS),
        max_bytes=settings.media_max_bytes,
        max_pixels=settings.media_max_pixels,
        expires_at=datetime.now(timezone.utc)
        + timedelta(seconds=settings.media_intent_ttl_seconds))
    session.add(intent)
    await svc.audit(session, admin.user_id, "media.intent_create", "product",
                    slug, {"public_id": public_id, "mode": intent.mode})
    await session.flush()
    upload = (media_core.sign_upload_params(settings, public_id)
              if backend == "cloudinary" else {
                  "provider": "local",
                  "upload_url": ("/api/store/admin/media/local-upload/"
                                 f"{intent.id}"),
                  "fields": {"public_id": public_id}})
    return {
        "intent_id": intent.id, "public_id": public_id, "mode": intent.mode,
        "position": position, "expires_at": intent.expires_at.isoformat(),
        "policy": {"allowed_formats": list(media_core.ALLOWED_FORMATS),
                   "max_bytes": settings.media_max_bytes,
                   "max_pixels": settings.media_max_pixels},
        "upload": upload,
    }


@router.post("/media/local-upload/{intent_id}")
async def local_upload(intent_id: uuid.UUID, request: Request,
                       file: UploadFile = File(...),
                       session: AsyncSession = Depends(get_session),
                       admin: Principal = Depends(require_admin)):
    """Local adapter upload target (development only; same contract as a
    signed Cloudinary direct upload). Interrupted/oversize/invalid files
    are rejected and the intent stays pending for retry."""
    settings = settings_for(request)
    if settings.media_backend != "local":
        raise ApiError(404, "not_found", "Local media adapter is disabled.")
    intent = await session.get(m.MediaUploadIntent, intent_id)
    if intent is None or intent.admin_user_id != admin.user_id:
        raise not_found("Upload intent")
    if intent.status != "pending":
        raise conflict("intent_not_pending", "This upload intent is closed.")
    if intent.expires_at < datetime.now(timezone.utc):
        intent.status = "expired"
        raise ApiError(410, "intent_expired",
                       "This upload intent expired; request a new one.")
    data = await file.read(settings.media_max_bytes + 1)
    adapter = media_core.LocalMediaAdapter(settings)
    meta = adapter.store(intent.public_id, data)
    return {
        "public_id": meta.public_id, "version": meta.version,
        "width": meta.width, "height": meta.height, "format": meta.format,
        "bytes": meta.bytes, "secure_url": meta.secure_url,
        "resource_type": "image",
        "signature": adapter.signature(meta.public_id, meta.version),
    }


@router.get("/media/local-assets/{public_id:path}")
async def local_asset(public_id: str, request: Request,
                      _: Principal = Depends(require_admin)):
    """Serve a local-adapter asset to admins (dev only)."""
    settings = settings_for(request)
    if settings.media_backend != "local":
        raise not_found("Asset")
    stem, _, fmt = public_id.rpartition(".")
    adapter = media_core.LocalMediaAdapter(settings)
    data = adapter.read(stem, fmt) if fmt in ("jpg", "png", "webp") else None
    if data is None:
        raise not_found("Asset")
    return Response(content=data,
                    media_type=f"image/{'jpeg' if fmt == 'jpg' else fmt}")


async def _shift_positions(session: AsyncSession, product_id: uuid.UUID,
                           from_position: int) -> None:
    """Make room at from_position (primary insert), preserving order."""
    rows = (await session.execute(
        select(m.ProductImage).where(m.ProductImage.product_id == product_id)
        .order_by(m.ProductImage.position.desc()))).scalars().all()
    # Two-phase shift avoids the (product_id, position) unique constraint.
    offset = 10_000
    for img in rows:
        if img.position >= from_position:
            img.position += offset
    await session.flush()
    for img in rows:
        if img.position >= from_position + offset:
            img.position -= offset - 1
    await session.flush()


@router.post("/products/{slug}/media/intents/{intent_id}/finalize")
async def finalize(slug: str, intent_id: uuid.UUID, payload: FinalizeIn,
                   request: Request,
                   session: AsyncSession = Depends(get_session),
                   admin: Principal = Depends(require_admin)):
    settings = settings_for(request)
    product = await _product(session, slug)
    intent = await session.get(m.MediaUploadIntent, intent_id)
    if intent is None or intent.product_id != product.id:
        raise not_found("Upload intent")
    # Duplicate finalize: return the existing record (idempotent).
    if intent.status == "finalized" and intent.finalized_image_id:
        img = await session.get(m.ProductImage, intent.finalized_image_id)
        if img is not None:
            return {"image": image_out(img), "duplicate": True}
    if intent.admin_user_id != admin.user_id:
        raise ApiError(403, "forbidden",
                       "This upload intent belongs to another admin.")
    if intent.status != "pending":
        raise conflict("intent_not_pending", "This upload intent is closed.")
    if intent.expires_at < datetime.now(timezone.utc):
        intent.status = "expired"
        raise ApiError(410, "intent_expired",
                       "This upload intent expired; request a new one.")
    if payload.public_id != intent.public_id:
        raise unprocessable("asset_mismatch",
                            "Uploaded asset does not match the intent.")
    if payload.resource_type != "image":
        raise unprocessable("invalid_resource_type", "Only images are allowed.")

    # Verify signature + authoritative metadata; never trust the client.
    if intent.provider == "cloudinary":
        if not media_core.verify_response_signature(
                settings, public_id=payload.public_id,
                version=payload.version, signature=payload.signature):
            raise unprocessable("invalid_signature",
                                "Upload signature verification failed.")
        meta = await media_core.fetch_authoritative_metadata(
            settings, intent.public_id)
    else:
        adapter = media_core.LocalMediaAdapter(settings)
        if not adapter.verify(payload.public_id, payload.version,
                              payload.signature):
            raise unprocessable("invalid_signature",
                                "Upload signature verification failed.")
        meta = adapter.metadata(intent.public_id)
        if meta is None:
            raise unprocessable("asset_not_found",
                                "Uploaded asset was not found; retry upload.")
        # Local version is the file mtime recorded at upload; the signed
        # version must match what the adapter issued.
        if meta.version != payload.version:
            raise unprocessable("asset_mismatch",
                                "Uploaded asset version does not match.")
    if meta.public_id != intent.public_id or meta.resource_type != "image":
        raise unprocessable("asset_mismatch",
                            "Provider asset does not match the intent.")
    fmt = "jpg" if meta.format == "jpeg" else meta.format
    if fmt not in intent.allowed_formats:
        raise unprocessable("invalid_format", f"Format {fmt} is not allowed.")
    if meta.bytes > intent.max_bytes or meta.width * meta.height > intent.max_pixels:
        raise ApiError(413, "image_too_large",
                       "Uploaded asset exceeds the intent policy.")
    for field_name, reported, actual in (
            ("format", payload.format, fmt), ("bytes", payload.bytes, meta.bytes),
            ("width", payload.width, meta.width),
            ("height", payload.height, meta.height)):
        if reported is not None and str(reported).lower() != str(actual).lower():
            raise unprocessable("asset_mismatch",
                                f"Reported {field_name} does not match the asset.")

    # Commit point: previous image is preserved until here.
    if intent.mode == "replace" and intent.replace_image_id:
        img = await session.get(m.ProductImage, intent.replace_image_id)
        if img is None or img.product_id != product.id:
            raise not_found("Image")
        await stale_embeddings(session, product.id, image_id=img.id)
        img.src, img.provider, img.public_id = meta.secure_url, intent.provider, meta.public_id
        img.version, img.width, img.height = meta.version, meta.width, meta.height
        img.format, img.bytes = fmt, meta.bytes
        if intent.alt:
            img.alt = intent.alt
    else:
        taken = {i.position for i in product.images}
        position = intent.position
        if position in taken:
            await _shift_positions(session, product.id, position)
        img = m.ProductImage(
            product_id=product.id, src=meta.secure_url, alt=intent.alt,
            position=position, provider=intent.provider,
            public_id=meta.public_id, version=meta.version,
            width=meta.width, height=meta.height, format=fmt,
            bytes=meta.bytes)
        session.add(img)
    await session.flush()
    intent.status = "finalized"
    intent.finalized_image_id = img.id
    await svc.audit(session, admin.user_id, "media.finalize", "product", slug,
                    {"public_id": meta.public_id, "mode": intent.mode,
                     "image_id": str(img.id)})
    await session.flush()
    # Reindex only this product's changed image (best-effort; pending rows
    # remain for the CLI retry path if models are unavailable).
    reindex = "pending"
    try:
        report = await index_catalog(session, product_ids=[product.id],
                                     kinds=("image",))
        reindex = "done" if not report.failed else "pending"
    except Exception:
        reindex = "pending"
    return {"image": image_out(img), "duplicate": False, "reindex": reindex}


@router.put("/products/{slug}/media/order")
async def reorder(slug: str, payload: OrderIn,
                  session: AsyncSession = Depends(get_session),
                  admin: Principal = Depends(require_admin)):
    product = await _product(session, slug)
    by_id = {i.id: i for i in product.images}
    if set(payload.image_ids) != set(by_id):
        raise unprocessable("order_mismatch",
                            "Order must list every product image exactly once.")
    offset = 10_000
    for img in product.images:
        img.position += offset
    await session.flush()
    for pos, image_id in enumerate(payload.image_ids):
        by_id[image_id].position = pos
    await svc.audit(session, admin.user_id, "media.reorder", "product", slug)
    await session.flush()
    images = sorted(product.images, key=lambda i: i.position)
    return {"images": [image_out(i) for i in images]}


@router.patch("/products/{slug}/media/{image_id}")
async def patch_image(slug: str, image_id: uuid.UUID, payload: ImagePatchIn,
                      session: AsyncSession = Depends(get_session),
                      admin: Principal = Depends(require_admin)):
    product = await _product(session, slug)
    img = await session.get(m.ProductImage, image_id)
    if img is None or img.product_id != product.id:
        raise not_found("Image")
    if payload.alt is not None:
        img.alt = payload.alt
    if payload.primary and img.position != 0:
        current = [i for i in product.images if i.position == 0]
        old = img.position
        img.position = 10_000
        await session.flush()
        for other in current:
            other.position = old
        img.position = 0
    await svc.audit(session, admin.user_id, "media.patch", "product", slug,
                    {"image_id": str(image_id)})
    await session.flush()
    return {"image": image_out(img)}
