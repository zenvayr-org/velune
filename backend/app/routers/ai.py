"""Future AI contracts (Phase 5): typed, documented, explicitly unavailable.
No fabricated results, no model calls in Phase 3.
"""
from fastapi import APIRouter

from app import schemas as s
from app.errors import ApiError

router = APIRouter(prefix="/ai", tags=["ai (unavailable until Phase 5)"])


def _unavailable(feature: str) -> ApiError:
    return ApiError(503, "ai_unavailable",
                    f"{feature} is not available yet (Phase 5). "
                    "No AI result has been fabricated.")


@router.post("/visual-search", response_model=s.AiResultOut)
async def visual_search(payload: s.VisualSearchIn):
    """SigLIP 2 image-embedding search over pgvector (Phase 5)."""
    raise _unavailable("Visual search")


@router.post("/semantic-search", response_model=s.AiResultOut)
async def semantic_search(payload: s.SemanticSearchIn):
    """MiniLM text-embedding search over pgvector (Phase 5)."""
    raise _unavailable("Semantic search")


@router.post("/stylist", response_model=s.AiResultOut)
async def stylist(payload: s.StylistIn):
    """Gemini-backed stylist via FastAPI (Phase 5)."""
    raise _unavailable("AI stylist")


@router.get("/similar/{product_slug}", response_model=s.AiResultOut)
async def similar(product_slug: str, limit: int = 8):
    """Embedding similarity for a product (Phase 5)."""
    raise _unavailable("Similar items")
