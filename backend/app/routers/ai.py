"""Phase 5 AI routes. 5.3: real visual/semantic/similar search over the
pgvector catalog index. 5.5: catalog-grounded stylist (local planner by
default; optional Gemini adapter behind a server-only flag, default off).
Uploads are processed in memory, re-encoded (metadata stripped), never
persisted and never sent to Gemini. Missing models -> 503, no fabrication.
"""
import hashlib

from fastapi import (APIRouter, Depends, File, Form, Header, Query, Request,
                     UploadFile)
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app import models as m
from app import schemas as s
from app import services as svc
from app.ai import recommend as ai_recommend
from app.ai import stylist as ai_stylist
from app.ai import search as ai_search
from app.ai.colors import extract_colors
from app.ai.inference import EmbeddingError, ModelUnavailableError, get_engine
from app.config import get_settings
from app.deps import (Principal, get_optional_principal, get_session,
                      require_admin, settings_for)
from app.errors import ApiError

router = APIRouter(prefix="/ai", tags=["ai"])


def _model_unavailable(feature: str) -> ApiError:
    return ApiError(503, "ai_unavailable",
                    f"{feature} is temporarily unavailable because the "
                    "search model is not loaded. Shopping, cart and "
                    "checkout still work.")


@router.post("/visual-search", response_model=s.AiSearchOut)
async def visual_search(
    file: UploadFile = File(...),
    limit: int = Form(default=12, ge=1, le=50),
    currency: str = Form(default="USD", pattern=r"^[A-Z]{3}$"),
    min_price_minor: int | None = Form(default=None, ge=0),
    max_price_minor: int | None = Form(default=None, ge=0),
    size: str | None = Form(default=None, max_length=32),
    color: str | None = Form(default=None, max_length=80),
    in_stock: bool = Form(default=True),
    session: AsyncSession = Depends(get_session),
):
    """SigLIP 2 image-embedding search (multipart, in-memory only)."""
    data = await file.read(ai_search.MAX_IMAGE_BYTES + 1)
    clean = ai_search.validate_and_reencode(data)  # 413/422 with clear copy
    del data
    try:
        embedded = await get_engine().embed_image_async(clean)
    except ModelUnavailableError:
        raise _model_unavailable("Visual search")
    except EmbeddingError:
        raise ApiError(422, "invalid_image",
                       "That image could not be processed. Try another photo.")
    finally:
        del clean  # release the upload after inference
    filters = s.AiSearchFilters(
        currency=currency, min_price_minor=min_price_minor,
        max_price_minor=max_price_minor, size=size, color=color,
        in_stock=in_stock).model_dump()
    results = await ai_search.visual_search(
        session, embedded.vector, filters, limit)
    return {"mode": "visual", "total": len(results), "results": results}


@router.post("/semantic-search", response_model=s.AiSearchOut)
async def semantic_search(payload: s.SemanticSearchIn,
                          session: AsyncSession = Depends(get_session)):
    """MiniLM text-embedding search over pgvector."""
    try:
        embedded = await get_engine().embed_text_async(payload.query.strip())
    except ModelUnavailableError:
        raise _model_unavailable("Semantic search")
    except EmbeddingError:
        raise ApiError(422, "invalid_query",
                       "That search could not be processed. Try other words.")
    results = await ai_search.semantic_search(
        session, embedded.vector, payload.filters.model_dump(), payload.limit)
    return {"mode": "semantic", "total": len(results), "results": results}


@router.get("/similar/{product_id}", response_model=s.AiSearchOut)
async def similar(product_id: str,
                  limit: int = Query(default=8, ge=1, le=50),
                  currency: str = Query(default="USD", pattern=r"^[A-Z]{3}$"),
                  min_price_minor: int | None = Query(default=None, ge=0),
                  max_price_minor: int | None = Query(default=None, ge=0),
                  size: str | None = Query(default=None, max_length=32),
                  color: str | None = Query(default=None, max_length=80),
                  in_stock: bool = Query(default=True),
                  session: AsyncSession = Depends(get_session)):
    """Related products by text embedding; source product excluded.
    Accepts the product UUID or slug."""
    filters = s.AiSearchFilters(
        currency=currency, min_price_minor=min_price_minor,
        max_price_minor=max_price_minor, size=size, color=color,
        in_stock=in_stock).model_dump()
    results = await ai_search.similar_products(
        session, product_id, filters, limit)
    return {"mode": "similar", "total": len(results), "results": results}


@router.get("/complete-the-look/{product_id}",
            response_model=s.RecommendationOut)
async def complete_the_look(
    request: Request, product_id: str,
    limit: int = Query(default=6, ge=1, le=24),
    currency: str = Query(default="USD", pattern=r"^[A-Z]{3}$"),
    session: AsyncSession = Depends(get_session),
):
    """Complementary categories only — distinct from similar pieces."""
    weights = settings_for(request).ranking_weights
    return await ai_recommend.complete_the_look(
        session, product_id, weights, limit, currency)


@router.get("/recommendations", response_model=s.RecommendationOut)
async def recommendations(
    request: Request,
    limit: int = Query(default=12, ge=1, le=48),
    currency: str = Query(default="USD", pattern=r"^[A-Z]{3}$"),
    user_id: str | None = Query(default=None),
    guest_session: str | None = Header(default=None, alias="x-guest-session"),
    principal: Principal | None = Depends(get_optional_principal),
    session: AsyncSession = Depends(get_session),
):
    """Personal feed from the authenticated principal only. An arbitrary
    user_id is rejected; guests get cold-start or their own isolated
    guest-session history."""
    if user_id is not None:
        raise ApiError(422, "user_id_not_accepted",
                       "Personal recommendations use your signed-in account; "
                       "a user id cannot be supplied.")
    weights = settings_for(request).ranking_weights
    return await ai_recommend.personalized(
        session, weights, limit, currency,
        user_id=principal.user_id if principal else None,
        guest_token=guest_session if principal is None else None)


@router.post("/events", response_model=s.InteractionEventOut)
async def record_event(
    payload: s.InteractionEventIn,
    guest_session: str | None = Header(default=None, alias="x-guest-session"),
    principal: Principal | None = Depends(get_optional_principal),
    session: AsyncSession = Depends(get_session),
):
    """Behavioural event, deduplicated by client_event_id per owner.
    Tracking preference off -> nothing recorded. Guests are isolated by
    hashed guest-session token; no cross-user history is ever read."""
    product = (await session.execute(select(m.Product).where(
        m.Product.slug == payload.product_slug,
        m.Product.status == "published"))).scalar_one_or_none()
    if product is None:
        raise ApiError(404, "not_found", "Product not found.")
    if principal is not None:
        pref = await session.get(m.UserPreference, principal.user_id)
        if pref is not None and not pref.personalization_enabled:
            return {"recorded": False, "duplicate": False,
                    "tracking_enabled": False}
        values = {"user_id": principal.user_id, "guest_session_hash": None}
        conflict = {"index_elements": ["user_id", "client_event_id"],
                    "index_where": m.Interaction.user_id.is_not(None)
                    & m.Interaction.client_event_id.is_not(None)}
    elif guest_session:
        values = {"user_id": None, "guest_session_hash":
                  hashlib.sha256(guest_session.encode()).hexdigest()}
        conflict = {"index_elements": ["guest_session_hash", "client_event_id"],
                    "index_where": m.Interaction.guest_session_hash.is_not(None)
                    & m.Interaction.client_event_id.is_not(None)}
    else:
        raise ApiError(401, "unauthorized",
                       "Sign in or provide a guest session to record events.")
    stmt = pg_insert(m.Interaction).values(
        product_id=product.id, event_type=payload.event_type,
        client_event_id=payload.client_event_id, **values)
    stmt = stmt.on_conflict_do_nothing(**conflict)
    result = await session.execute(stmt)
    await session.flush()
    recorded = bool(result.rowcount)
    return {"recorded": recorded, "duplicate": not recorded,
            "tracking_enabled": True}


@router.get("/products/{product_id}/colors",
            response_model=s.ProductColorsOut)
async def product_colors(product_id: str,
                         session: AsyncSession = Depends(get_session)):
    source, _ = await ai_recommend._source_product(session, product_id)
    palette = await ai_recommend.palettes_for(session, [source.id])
    return {"product_slug": source.slug, "colors": palette.get(source.id, [])}


@router.put("/admin/products/{slug}/colors",
            response_model=s.ProductColorsOut)
async def set_product_colors(
    slug: str, payload: s.ColorOverrideIn,
    principal: Principal = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    """Admin colour override — always wins over swatch/extraction."""
    source, _ = await ai_recommend._source_product(session, slug)
    await ai_recommend.set_color_override(
        session, source.id, [c.model_dump() for c in payload.colors])
    await svc.audit(session, principal.user_id, "product.colors.override",
                    "product", source.id,
                    {"colors": [c.hex for c in payload.colors]})
    palette = await ai_recommend.palettes_for(session, [source.id])
    return {"product_slug": source.slug, "colors": palette.get(source.id, [])}


@router.delete("/admin/products/{slug}/colors",
               response_model=s.ProductColorsOut)
async def clear_product_colors(
    slug: str, principal: Principal = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    source, _ = await ai_recommend._source_product(session, slug)
    await ai_recommend.clear_color_override(session, source.id)
    await svc.audit(session, principal.user_id, "product.colors.override_clear",
                    "product", source.id, {})
    palette = await ai_recommend.palettes_for(session, [source.id])
    return {"product_slug": source.slug, "colors": palette.get(source.id, [])}


@router.post("/admin/products/{slug}/colors/extract",
             response_model=s.ProductColorsOut)
async def extract_product_colors(
    slug: str, file: UploadFile = File(...),
    principal: Principal = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    """Deterministic K-Means extraction from an uploaded product photo.
    Stored as 'extracted'; swatches/overrides still take precedence."""
    source, _ = await ai_recommend._source_product(session, slug)
    data = await file.read(ai_search.MAX_IMAGE_BYTES + 1)
    clean = ai_search.validate_and_reencode(data)
    del data
    colors = extract_colors(clean)
    del clean
    if not colors:
        raise ApiError(422, "invalid_image",
                       "No garment colours could be extracted from that photo.")
    await ai_recommend.store_extracted(session, source.id, colors)
    await svc.audit(session, principal.user_id, "product.colors.extract",
                    "product", source.id, {"colors": [c["hex"] for c in colors]})
    palette = await ai_recommend.palettes_for(session, [source.id])
    return {"product_slug": source.slug, "colors": palette.get(source.id, [])}


@router.post("/stylist", response_model=s.StylistOut)
async def stylist(request: Request, payload: s.StylistIn,
                  session: AsyncSession = Depends(get_session)):
    """Catalog-grounded stylist (5.5). Local planner by default; Gemini
    only explains/selects among backend-validated outfits when the
    server-only flag is on. Budgets/currency/stock enforced in backend;
    raw chat is never forwarded to any provider."""
    history_texts = [h.text for h in payload.history if h.role == "user"]
    return await ai_stylist.stylist(
        session, settings_for(request), payload.message,
        preferences=(payload.preferences.model_dump()
                     if payload.preferences else None),
        history_texts=history_texts)
