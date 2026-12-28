"""Pydantic input/output schemas. Money is integer minor units + currency.

Frontend mapping (lib/types.ts): Product.price (dollars) = price_minor/100,
ProductVariant.id = sku, ProductVariant.stock = stock_available,
Product.category/collection = category.name / collection name,
Product.occasion = occasion tag names, rating = rating_avg.
Password hashes, tokens and internal settings never appear in outputs.
"""
import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Gender = Literal["women", "men", "unisex"]
ProductStatus = Literal["draft", "published", "archived"]
ShippingMethod = Literal["standard", "express"]
PaymentMethod = Literal["easypaisa", "jazzcash", "cod", "card-demo"]
OrderStatus = Literal["placed", "confirmed", "processing", "shipped", "delivered", "cancelled"]


class Page(BaseModel):
    items: list[Any]
    total: int
    page: int
    page_size: int


# ------------------------------------------------------------------ catalog
class ImageOut(BaseModel):
    id: uuid.UUID
    src: str
    alt: str
    position: int
    presentation: dict | None = None
    # Phase 6.2 provider metadata (null for seeded/legacy rows).
    provider: str | None = None
    public_id: str | None = None
    version: int | None = None
    width: int | None = None
    height: int | None = None
    format: str | None = None


class CategoryRef(BaseModel):
    slug: str
    name: str


class VariantOut(BaseModel):
    id: uuid.UUID
    sku: str
    product_slug: str
    size: str
    color: str
    color_hex: str | None = None
    price_minor: int
    currency: str
    is_active: bool
    stock_on_hand: int
    stock_reserved: int
    stock_available: int


class ProductOut(BaseModel):
    id: uuid.UUID
    slug: str
    name: str
    description: str
    category: CategoryRef
    collections: list[CategoryRef]
    gender: str
    fabric: str | None = None
    occasion: list[str] = []
    price_minor: int
    compare_at_price_minor: int | None = None
    currency: str
    status: str
    is_new: bool
    is_trending: bool
    rating_avg: float
    review_count: int
    images: list[ImageOut] = []
    variants: list[VariantOut] = []
    created_at: datetime


class CategoryOut(BaseModel):
    id: uuid.UUID
    slug: str
    name: str
    sort_order: int


class CollectionOut(BaseModel):
    id: uuid.UUID
    slug: str
    name: str
    tagline: str | None = None
    image_src: str | None = None
    image_alt: str | None = None
    sort_order: int
    product_count: int = 0


class ReviewOut(BaseModel):
    id: uuid.UUID
    product_slug: str
    author_name: str
    rating: int
    title: str
    body: str
    status: str
    created_at: datetime


class ProductPage(BaseModel):
    items: list[ProductOut]
    total: int
    page: int
    page_size: int


class VariantPage(BaseModel):
    items: list[VariantOut]
    total: int
    page: int
    page_size: int


class ReviewPage(BaseModel):
    items: list[ReviewOut]
    total: int
    page: int
    page_size: int


class VariantStockOut(BaseModel):
    sku: str
    stock_available: int
    in_stock: bool
    price_minor: int
    currency: str
    size: str
    color: str


# ----------------------------------------------------------------- customer
class ProfileOut(BaseModel):
    id: uuid.UUID
    email: str
    display_name: str
    status: str
    email_verified: bool
    roles: list[str]


class ProfilePatch(BaseModel):
    display_name: str = Field(min_length=1, max_length=200)


class AddressIn(BaseModel):
    label: str = Field(default="Home", max_length=50)
    recipient_name: str = Field(min_length=1, max_length=200)
    line1: str = Field(min_length=1, max_length=300)
    line2: str | None = Field(default=None, max_length=300)
    city: str = Field(min_length=1, max_length=120)
    postal_code: str = Field(min_length=1, max_length=32)
    country: str = Field(min_length=1, max_length=120)
    phone: str | None = Field(default=None, max_length=32)
    is_default: bool = False


class AddressOut(AddressIn):
    id: uuid.UUID


class PreferencesIn(BaseModel):
    sizes: list[str] = []
    colours: list[str] = []
    occasions: list[str] = []
    newsletter: bool = True
    order_updates: bool = True
    personalization_enabled: bool = True


class WishlistIn(BaseModel):
    product_slug: str = Field(min_length=1, max_length=160)


class SavedLookIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    source: Literal["atelier", "stylist", "manual"] = "manual"
    items: list["SavedLookItemIn"] = Field(min_length=1)


class SavedLookItemIn(BaseModel):
    sku: str = Field(min_length=1, max_length=120)
    quantity: int = Field(default=1, ge=1, le=99)


class PreferencesOut(PreferencesIn):
    pass


class WishlistAddOut(BaseModel):
    product_slug: str
    wishlisted: bool


class SavedLookItemOut(BaseModel):
    sku: str
    product_slug: str
    size: str
    color: str
    quantity: int


class SavedLookOut(BaseModel):
    id: uuid.UUID
    title: str
    source: str
    currency: str
    total_minor_snapshot: int | None = None
    items: list[SavedLookItemOut] = []
    created_at: datetime


class SavedLookRevalidateItemOut(BaseModel):
    sku: str
    product_slug: str
    size: str
    color: str
    quantity: int
    unit_price_minor: int
    currency: str
    stock_available: int
    available: bool
    # null when available; else one of: product_unpublished,
    # variant_inactive, insufficient_stock, currency_mismatch.
    reason: str | None = None


class SavedLookRevalidateOut(BaseModel):
    saved_look_id: uuid.UUID
    currency: str
    items: list[SavedLookRevalidateItemOut] = []
    # Sum over available items only, at current server prices.
    total_minor: int
    total_minor_snapshot: int | None = None
    partial: bool


class SavedLookAddToCartIn(BaseModel):
    confirm_partial: bool = False


class ReviewIn(BaseModel):
    product_slug: str = Field(min_length=1, max_length=160)
    rating: int = Field(ge=1, le=5)
    title: str = Field(default="", max_length=300)
    body: str = Field(default="", max_length=5000)


# --------------------------------------------------------------------- cart
class CartItemIn(BaseModel):
    sku: str = Field(min_length=1, max_length=120)
    quantity: int = Field(ge=1, le=99)


class CartItemPatch(BaseModel):
    quantity: int = Field(ge=1, le=99)


class CartBulkIn(BaseModel):
    """Phase 7.3 atomic look add: every line lands or none does."""
    model_config = ConfigDict(extra="forbid")
    items: list[CartItemIn] = Field(min_length=1, max_length=24)


class CouponIn(BaseModel):
    code: str = Field(min_length=1, max_length=64)

    @field_validator("code")
    @classmethod
    def _norm(cls, v: str) -> str:
        return v.strip().upper()


class CartMergeIn(BaseModel):
    guest_cart_id: uuid.UUID
    guest_token: str = Field(min_length=16, max_length=200)


class CartLineOut(BaseModel):
    sku: str
    product_slug: str
    product_name: str
    size: str
    color: str
    quantity: int
    unit_price_minor: int
    line_total_minor: int
    currency: str
    is_active: bool
    product_status: str
    stock_available: int


class CartTotalsOut(BaseModel):
    currency: str
    subtotal_minor: int
    discount_minor: int
    shipping_minor: int
    tax_minor: int = 0
    tax_rate_bps: int = 0
    total_minor: int
    coupon_code: str | None = None
    free_shipping: bool
    free_shipping_threshold_minor: int
    shipping_method: str


class CartOut(BaseModel):
    id: uuid.UUID
    status: str
    currency: str
    owner: Literal["customer", "guest"]
    items: list[CartLineOut] = []
    totals: CartTotalsOut
    expires_at: datetime | None = None
    # Present only once, at guest cart creation; null otherwise.
    guest_token: str | None = None


class CartAdjustmentOut(BaseModel):
    sku: str
    wanted: int
    kept: int


class CartMergeOut(CartOut):
    adjustments: list[CartAdjustmentOut] = []
    # True when this guest cart was already merged into this user and the
    # repeat call changed nothing (idempotent replay).
    already_merged: bool = False


class CartBulkOut(CartOut):
    added: list[str] = []


class SavedLookAddToCartOut(BaseModel):
    cart: CartOut
    added: list[str] = []
    skipped: list[str] = []
    adjustments: list[CartAdjustmentOut] = []
    revalidation: SavedLookRevalidateOut


# ----------------------------------------------------------------- checkout
class CheckoutAddress(BaseModel):
    recipient_name: str = Field(min_length=1, max_length=200)
    line1: str = Field(min_length=1, max_length=300)
    line2: str | None = Field(default=None, max_length=300)
    city: str = Field(min_length=1, max_length=120)
    postal_code: str = Field(min_length=1, max_length=32)
    country: str = Field(min_length=1, max_length=120)
    phone: str | None = Field(default=None, max_length=32)


class CheckoutIn(BaseModel):
    model_config = ConfigDict(extra="forbid")  # no card/wallet fields, ever
    cart_id: uuid.UUID
    email: str = Field(min_length=3, max_length=320)
    address: CheckoutAddress
    shipping_method: ShippingMethod = "standard"
    payment_method: PaymentMethod
    currency: str = Field(default="USD", pattern=r"^[A-Z]{3}$")
    # Client may echo its computed total; server recomputes and rejects mismatch.
    expected_total_minor: int | None = Field(default=None, ge=0)

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        v = v.strip().lower()
        if "@" not in v or v.startswith("@") or v.endswith("@"):
            raise ValueError("invalid email")
        return v


class CheckoutQuoteIn(BaseModel):
    """Phase 7.4 pre-checkout quote: server totals for review, no reserve."""
    model_config = ConfigDict(extra="forbid")
    cart_id: uuid.UUID
    address: CheckoutAddress
    shipping_method: ShippingMethod = "standard"
    currency: str = Field(default="USD", pattern=r"^[A-Z]{3}$")


class SimulatePaymentIn(BaseModel):
    outcome: Literal["success", "failure", "cod"]


class OrderTransitionIn(BaseModel):
    status: OrderStatus
    note: str | None = Field(default=None, max_length=300)


# -------------------------------------------------------------------- admin
class VariantIn(BaseModel):
    sku: str = Field(min_length=1, max_length=120)
    size: str = Field(min_length=1, max_length=32)
    color: str = Field(min_length=1, max_length=80)
    color_hex: str | None = Field(default=None, max_length=9)
    price_minor: int | None = Field(default=None, ge=0)
    stock_on_hand: int = Field(default=0, ge=0)
    is_active: bool = True


class VariantPatch(BaseModel):
    expected_updated_at: datetime | None = None
    size: str | None = Field(default=None, max_length=32)
    color: str | None = Field(default=None, max_length=80)
    color_hex: str | None = Field(default=None, max_length=9)
    price_minor: int | None = Field(default=None, ge=0)
    stock_on_hand: int | None = Field(default=None, ge=0)
    is_active: bool | None = None


class ImageIn(BaseModel):
    src: str = Field(min_length=1)
    alt: str = Field(default="", max_length=400)
    position: int = Field(ge=0)
    presentation: dict | None = None


class ProductIn(BaseModel):
    slug: str = Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=160)
    name: str = Field(min_length=1, max_length=300)
    description: str = ""
    category_slug: str = Field(min_length=1, max_length=120)
    gender: Gender
    fabric: str | None = Field(default=None, max_length=120)
    price_minor: int = Field(ge=0)
    compare_at_price_minor: int | None = Field(default=None, ge=0)
    currency: str = Field(default="USD", pattern=r"^[A-Z]{3}$")
    status: ProductStatus = "published"
    is_new: bool = False
    is_trending: bool = False
    variants: list[VariantIn] = []
    images: list[ImageIn] = []


class ProductPatch(BaseModel):
    expected_updated_at: datetime | None = None
    name: str | None = Field(default=None, max_length=300)
    description: str | None = None
    category_slug: str | None = None
    gender: Gender | None = None
    fabric: str | None = None
    price_minor: int | None = Field(default=None, ge=0)
    compare_at_price_minor: int | None = Field(default=None, ge=0)
    status: ProductStatus | None = None
    is_new: bool | None = None
    is_trending: bool | None = None


class CategoryIn(BaseModel):
    slug: str = Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=120)
    name: str = Field(min_length=1, max_length=200)
    sort_order: int = 0


class CollectionIn(BaseModel):
    slug: str = Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=120)
    name: str = Field(min_length=1, max_length=200)
    tagline: str | None = Field(default=None, max_length=300)
    image_src: str | None = None
    image_alt: str | None = Field(default=None, max_length=300)
    sort_order: int = 0


class CategoryPatch(BaseModel):
    expected_updated_at: datetime | None = None
    name: str = Field(min_length=1, max_length=200)
    sort_order: int = 0


class CollectionPatch(BaseModel):
    expected_updated_at: datetime | None = None
    name: str = Field(min_length=1, max_length=200)
    tagline: str | None = Field(default=None, max_length=300)
    image_src: str | None = None
    image_alt: str | None = Field(default=None, max_length=300)
    sort_order: int = 0


class CouponAdminIn(BaseModel):
    code: str = Field(min_length=1, max_length=64)
    percent_off: int = Field(ge=1, le=100)
    is_active: bool = True
    min_subtotal_minor: int = Field(default=0, ge=0)
    max_redemptions: int | None = Field(default=None, ge=1)
    starts_at: datetime | None = None
    ends_at: datetime | None = None

    @field_validator("code")
    @classmethod
    def _norm(cls, v: str) -> str:
        return v.strip().upper()


class CouponPatch(BaseModel):
    expected_updated_at: datetime | None = None
    percent_off: int | None = Field(default=None, ge=1, le=100)
    is_active: bool | None = None
    min_subtotal_minor: int | None = Field(default=None, ge=0)
    max_redemptions: int | None = Field(default=None, ge=1)
    starts_at: datetime | None = None
    ends_at: datetime | None = None


class ReviewModerationIn(BaseModel):
    status: Literal["pending", "approved", "rejected"]


# ----------------------------------------------------------------------- AI
class AiSearchFilters(BaseModel):
    """Filters applied to eligible variants BEFORE vector ranking (5.3)."""
    model_config = ConfigDict(extra="forbid")

    currency: str = Field(default="USD", pattern=r"^[A-Z]{3}$")
    min_price_minor: int | None = Field(default=None, ge=0)
    max_price_minor: int | None = Field(default=None, ge=0)
    size: str | None = Field(default=None, max_length=32)
    color: str | None = Field(default=None, max_length=80)
    in_stock: bool = True


class SemanticSearchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: str = Field(min_length=1, max_length=500)
    limit: int = Field(default=12, ge=1, le=50)
    filters: AiSearchFilters = AiSearchFilters()


class AiThumbnailOut(BaseModel):
    src: str
    alt: str


class ProductColorOut(BaseModel):
    hex: str
    name: str | None = None
    proportion: float
    source: Literal["swatch", "extracted", "admin_override"]
    extraction_version: str = ""


class AiSearchItemOut(BaseModel):
    rank: int
    product: ProductOut
    link: str
    matching_variant_sku: str
    thumbnail: AiThumbnailOut | None = None
    reason: str | None = None
    role: str | None = None
    colors: list[ProductColorOut] = []


class AiSearchOut(BaseModel):
    """Real ranked results. No similarity score is exposed (never a
    probability); order is exact pgvector cosine with stable tie-break."""
    status: Literal["ok"] = "ok"
    mode: Literal["visual", "semantic", "similar"]
    total: int
    results: list[AiSearchItemOut] = []


class RecommendationOut(BaseModel):
    """5.4 feed. Personal data comes only from the authenticated
    principal (or isolated guest session); no user id is accepted."""
    status: Literal["ok"] = "ok"
    mode: Literal["personalized", "curated", "complete_the_look"]
    personalized: bool = False
    tracking_enabled: bool = True
    source_slug: str | None = None
    total: int
    results: list[AiSearchItemOut] = []


class InteractionEventIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    event_type: Literal["view", "wishlist", "bag", "saved_outfit",
                        "purchase", "search_click"]
    product_slug: str = Field(min_length=1, max_length=160)
    client_event_id: str = Field(min_length=1, max_length=128)


class InteractionEventOut(BaseModel):
    recorded: bool
    duplicate: bool = False
    tracking_enabled: bool = True


class ColorOverrideIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    colors: list[ProductColorOut] = Field(min_length=1, max_length=3)


class ProductColorsOut(BaseModel):
    product_slug: str
    colors: list[ProductColorOut] = []


class AssistantDraftCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    force: bool = False  # duplicate request returns the open draft


class AssistantSuggestionUpdateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["approve", "reject", "edit"]
    value: Any = None  # required for edit; validated per suggestion key


class AssistantSuggestionOut(BaseModel):
    id: str
    key: str
    value: Any = None
    current_value: Any = None
    source: Literal["model", "catalog", "rules", "manual"]
    source_detail: str = ""
    status: Literal["pending", "approved", "rejected", "edited"] = "pending"
    edited_value: Any = None


class AssistantDraftOut(BaseModel):
    """Reviewable admin draft (5.6). Nothing is committed until approval;
    every suggestion shows its source."""
    id: uuid.UUID
    product_slug: str
    status: str
    suggestions: list[AssistantSuggestionOut] = []
    progress: dict[str, Any] = {}
    source_fingerprint: str
    reindex_status: str = "not_required"
    reindex_error: str | None = None
    applied: dict[str, Any] = {}
    duplicate: bool = False
    created_at: datetime | None = None
    updated_at: datetime | None = None
    reviewed_at: datetime | None = None


class StylistPreferencesIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    occasion: str | None = Field(default=None, max_length=40)
    gender: Gender | None = None
    colors: list[str] = Field(default=[], max_length=6)
    sizes: list[str] = Field(default=[], max_length=6)
    category: str | None = Field(default=None, max_length=60)
    excluded_categories: list[str] = Field(default=[], max_length=8)
    excluded_colors: list[str] = Field(default=[], max_length=8)
    currency: str | None = Field(default=None, pattern=r"^[A-Za-z]{3}$")
    budget_minor: int | None = Field(default=None, ge=0)
    budget_strict: bool = False


class StylistHistoryItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "stylist"]
    text: str = Field(max_length=500)


class StylistIn(BaseModel):
    """5.5 stylist request. History is parsed locally for preferences
    only and is never forwarded to any external provider."""
    model_config = ConfigDict(extra="forbid")

    message: str = Field(min_length=1, max_length=2000)
    preferences: StylistPreferencesIn | None = None
    history: list[StylistHistoryItem] = Field(default=[], max_length=10)


class StylistItemOut(BaseModel):
    rank: int
    product: ProductOut
    link: str
    variant_id: uuid.UUID
    matching_variant_sku: str
    size: str
    color: str
    price_minor: int
    currency: str
    stock_available: int
    thumbnail: AiThumbnailOut | None = None
    reason: str | None = None
    role: str | None = None
    colors: list[ProductColorOut] = []


class StylistOutfitOut(BaseModel):
    id: str
    items: list[StylistItemOut]
    total_minor: int
    currency: str
    explanation: str


class StylistExtractedOut(BaseModel):
    occasion: str | None = None
    gender: str | None = None
    colors: list[str] = []
    sizes: list[str] = []
    categories: list[str] = []
    excluded_categories: list[str] = []
    excluded_colors: list[str] = []
    currency: str | None = None
    budget_minor: int | None = None
    budget_strict: bool = False


class StylistProviderOut(BaseModel):
    enabled: bool = False
    used: bool = False
    fallback_reason: str | None = None


class StylistOut(BaseModel):
    """Catalog-grounded outfits. Every product, variant, price and total
    is read from the database; mode labels local planner vs Gemini."""
    status: Literal["ok", "clarification", "no_fit"]
    mode: Literal["local", "gemini", "local_fallback"]
    message: str
    clarification_question: str | None = None
    extracted: StylistExtractedOut
    provider: StylistProviderOut
    outfits: list[StylistOutfitOut] = []
    alternatives: list[str] = []
    suggestions: list[str] = []


class AiResultOut(BaseModel):
    status: Literal["unavailable"] = "unavailable"
    detail: str
    products: list[ProductOut] = []


# ----------------------------------------------------------------------- auth
class _AuthIn(BaseModel):
    # extra="forbid": role/status injection attempts are rejected outright.
    model_config = ConfigDict(extra="forbid")


class RegisterIn(_AuthIn):
    display_name: str = Field(min_length=2, max_length=100)
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=128)


class VerifyEmailIn(_AuthIn):
    token: str = Field(min_length=10, max_length=512)


class ResendVerificationIn(_AuthIn):
    email: str = Field(min_length=3, max_length=320)


class VerifyCredentialsIn(_AuthIn):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=128)


class GoogleExchangeIn(_AuthIn):
    # Provider-validated claims forwarded by the Auth.js server callback.
    # Client-posted profile JSON is never accepted: this endpoint requires
    # scoped service authentication from the Next.js server.
    subject: str = Field(min_length=1, max_length=255)
    email: str = Field(min_length=3, max_length=320)
    email_verified: bool
    display_name: str = Field(default="", max_length=100)


class GoogleLinkIn(GoogleExchangeIn):
    user_id: uuid.UUID
    session_id: uuid.UUID
    current_password: str | None = Field(default=None, max_length=128)


class ForgotPasswordIn(_AuthIn):
    email: str = Field(min_length=3, max_length=320)


class ResetPasswordIn(_AuthIn):
    token: str = Field(min_length=10, max_length=512)
    new_password: str = Field(min_length=1, max_length=128)


class ChangePasswordIn(_AuthIn):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=1, max_length=128)


class InternalLogoutIn(_AuthIn):
    session_id: uuid.UUID


class CustomerStatusIn(_AuthIn):
    status: Literal["active", "disabled"]
