"""Phase 5 AI routes. 5.3: real visual/semantic/similar search over the
pgvector catalog index. Stylist remains explicitly unavailable until 5.5.
Uploads are processed in memory, re-encoded (metadata stripped), never
persisted and never sent to Gemini. Missing models -> 503, no fabrication.
"""
from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app import schemas as s
from app.ai import search as ai_search
from app.ai.inference import EmbeddingError, ModelUnavailableError, get_engine
from app.deps import get_session
from app.errors import ApiError

router = APIRouter(prefix="/ai", tags=["ai"])


def _unavailable(feature: str) -> ApiError:
    return ApiError(503, "ai_unavailable",
                    f"{feature} is not available yet (Phase 5). "
                    "No AI result has been fabricated.")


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


@router.post("/stylist", response_model=s.AiResultOut)
async def stylist(payload: s.StylistIn):
    """Catalog-grounded stylist arrives in Phase 5.5."""
    raise _unavailable("AI stylist")
