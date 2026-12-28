"""VÉLUNE database schema (Phase 2).

Conventions:
- UUID primary keys, timestamptz everywhere.
- Money is integer minor units (cents) + ISO currency. Catalog currency is USD
  (frontend lib/format.ts renders "$"); one currency per cart/order enforced.
- Historical order lines snapshot product/SKU/price; catalog FKs use RESTRICT
  or SET NULL so deleting/archiving catalog rows never deletes order history.
- Embeddings (Phase 5.2): image and text vectors live in separate columns
  (image_embedding vector(768) SigLIP 2, text_embedding vector(384) MiniLM)
  and must never be compared across spaces. Only status='ready' AND
  is_active rows are searchable; pending/failed/stale rows are inactive.
"""
import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship
from sqlalchemy.types import UserDefinedType


class Vector(UserDefinedType):
    """pgvector column with a locked dimension (Phase 5.1 verified dims)."""

    cache_ok = True

    def __init__(self, dimension: int | None = None):
        self.dimension = dimension

    def get_col_spec(self, **kw):  # noqa: ANN003
        return f"vector({self.dimension})" if self.dimension else "vector"

    def bind_processor(self, dialect):  # noqa: ANN001
        def process(value):  # noqa: ANN001
            if value is None:
                return None
            return "[" + ",".join(repr(float(v)) for v in value) + "]"
        return process

    def result_processor(self, dialect, coltype):  # noqa: ANN001
        def process(value):  # noqa: ANN001
            if value is None or isinstance(value, (list, tuple)):
                return list(value) if value is not None else None
            return [float(v) for v in str(value).strip("[]").split(",") if v]
        return process


class Base(DeclarativeBase):
    pass


def _pk() -> Mapped[uuid.UUID]:
    return mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)


def _created() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


def _updated() -> Mapped[datetime]:
    return mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


# ---------------------------------------------------------------- identity
class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("email = lower(email)", name="ck_users_email_normalized"),
        CheckConstraint("status IN ('active','disabled','pending_verification')", name="ck_users_status"),
    )

    id: Mapped[uuid.UUID] = _pk()
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False, index=True)
    display_name: Mapped[str] = mapped_column(String(200), nullable=False)
    # Nullable: Google-only accounts have no password. Argon2id hash (Phase 4).
    password_hash: Mapped[str | None] = mapped_column(Text)
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(32), default="pending_verification", server_default=text("'pending_verification'"), nullable=False)
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()

    roles: Mapped[list["UserRole"]] = relationship(
        back_populates="user", cascade="all, delete-orphan", foreign_keys="UserRole.user_id")
    addresses: Mapped[list["Address"]] = relationship(back_populates="user", cascade="all, delete-orphan")


class Role(Base):
    __tablename__ = "roles"

    id: Mapped[uuid.UUID] = _pk()
    name: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)  # customer | admin
    created_at: Mapped[datetime] = _created()


class UserRole(Base):
    __tablename__ = "user_roles"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    role_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("roles.id", ondelete="CASCADE"), primary_key=True)
    granted_at: Mapped[datetime] = _created()
    granted_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    user: Mapped[User] = relationship(back_populates="roles", foreign_keys=[user_id])


class ProviderIdentity(Base):
    """External identity (e.g. Google). Unique per provider + subject."""

    __tablename__ = "provider_identities"
    __table_args__ = (UniqueConstraint("provider", "provider_subject", name="uq_provider_subject"),)

    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    provider: Mapped[str] = mapped_column(String(50), nullable=False)
    provider_subject: Mapped[str] = mapped_column(String(255), nullable=False)
    provider_email: Mapped[str | None] = mapped_column(String(320))
    created_at: Mapped[datetime] = _created()


class AuthToken(Base):
    """Hashed, single-use email-verification / password-reset tokens."""

    __tablename__ = "auth_tokens"
    __table_args__ = (
        CheckConstraint("purpose IN ('email_verification','password_reset')", name="ck_auth_tokens_purpose"),
        Index("ix_auth_tokens_user_purpose", "user_id", "purpose"),
    )

    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    purpose: Mapped[str] = mapped_column(String(32), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created()


class UserSession(Base):
    """Revocable server-side session record (Auth.js cookie holds only its ID)."""

    __tablename__ = "user_sessions"
    __table_args__ = (Index("ix_user_sessions_user_active", "user_id", "revoked_at"),)

    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    created_at: Mapped[datetime] = _created()
    last_seen_at: Mapped[datetime] = _created()
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoke_reason: Mapped[str | None] = mapped_column(String(100))


class Address(Base):
    __tablename__ = "addresses"

    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    label: Mapped[str] = mapped_column(String(50), default="Home", server_default=text("'Home'"), nullable=False)
    recipient_name: Mapped[str] = mapped_column(String(200), nullable=False)
    line1: Mapped[str] = mapped_column(String(300), nullable=False)
    line2: Mapped[str | None] = mapped_column(String(300))
    city: Mapped[str] = mapped_column(String(120), nullable=False)
    postal_code: Mapped[str] = mapped_column(String(32), nullable=False)
    country: Mapped[str] = mapped_column(String(120), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(32))
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"), nullable=False)
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()

    user: Mapped[User] = relationship(back_populates="addresses")


class UserPreference(Base):
    __tablename__ = "user_preferences"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    sizes: Mapped[list] = mapped_column(JSONB, default=list, server_default=text("'[]'::jsonb"), nullable=False)
    colours: Mapped[list] = mapped_column(JSONB, default=list, server_default=text("'[]'::jsonb"), nullable=False)
    occasions: Mapped[list] = mapped_column(JSONB, default=list, server_default=text("'[]'::jsonb"), nullable=False)
    newsletter: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"), nullable=False)
    order_updates: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"), nullable=False)
    # Phase 5.4 tracking preference: when false, no behavioural events are
    # recorded and personalization falls back to the curated cold-start feed.
    personalization_enabled: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default=text("true"), nullable=False)
    updated_at: Mapped[datetime] = _updated()


# ----------------------------------------------------------------- catalog
class Category(Base):
    __tablename__ = "categories"

    id: Mapped[uuid.UUID] = _pk()
    slug: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"), nullable=False)
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class Collection(Base):
    __tablename__ = "collections"

    id: Mapped[uuid.UUID] = _pk()
    slug: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    tagline: Mapped[str | None] = mapped_column(String(300))
    image_src: Mapped[str | None] = mapped_column(Text)
    image_alt: Mapped[str | None] = mapped_column(String(300))
    image_presentation: Mapped[dict | None] = mapped_column(JSONB)  # crop/filter/position from frontend
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"), nullable=False)
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class Product(Base):
    __tablename__ = "products"
    __table_args__ = (
        CheckConstraint("price_minor >= 0", name="ck_products_price_nonneg"),
        CheckConstraint("compare_at_price_minor IS NULL OR compare_at_price_minor >= price_minor", name="ck_products_compare_at"),
        CheckConstraint("gender IN ('women','men','unisex')", name="ck_products_gender"),
        CheckConstraint("status IN ('draft','published','archived')", name="ck_products_status"),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_products_currency"),
        CheckConstraint("rating_avg >= 0 AND rating_avg <= 5", name="ck_products_rating"),
        CheckConstraint("review_count >= 0", name="ck_products_review_count"),
        Index("ix_products_status_category", "status", "category_id"),
        Index("ix_products_gender_status", "gender", "status"),
    )

    id: Mapped[uuid.UUID] = _pk()
    slug: Mapped[str] = mapped_column(String(160), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(300), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", server_default=text("''"), nullable=False)
    category_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("categories.id", ondelete="RESTRICT"), nullable=False)
    gender: Mapped[str] = mapped_column(String(16), nullable=False)
    fabric: Mapped[str | None] = mapped_column(String(120))
    price_minor: Mapped[int] = mapped_column(Integer, nullable=False)
    compare_at_price_minor: Mapped[int | None] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(String(3), default="USD", server_default=text("'USD'"), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="published", server_default=text("'published'"), nullable=False)
    is_new: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"), nullable=False)
    is_trending: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"), nullable=False)
    # Denormalized aggregates from the frontend catalog; reviews table is source
    # of truth once real reviews exist (recompute job in a later phase).
    rating_avg: Mapped[float] = mapped_column(Numeric(3, 2), default=0, server_default=text("0"), nullable=False)
    review_count: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"), nullable=False)
    source_created_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # frontend createdAt
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()

    images: Mapped[list["ProductImage"]] = relationship(back_populates="product", cascade="all, delete-orphan", order_by="ProductImage.position")
    variants: Mapped[list["ProductVariant"]] = relationship(back_populates="product", cascade="all, delete-orphan")


class CollectionProduct(Base):
    __tablename__ = "collection_products"

    collection_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("collections.id", ondelete="CASCADE"), primary_key=True)
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), primary_key=True)
    position: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"), nullable=False)


class ProductImage(Base):
    __tablename__ = "product_images"
    __table_args__ = (
        UniqueConstraint("product_id", "position", name="uq_product_image_position"),
        CheckConstraint("position >= 0", name="ck_product_images_position"),
    )

    id: Mapped[uuid.UUID] = _pk()
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True)
    src: Mapped[str] = mapped_column(Text, nullable=False)
    alt: Mapped[str] = mapped_column(String(400), default="", server_default=text("''"), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    # Frontend presentation hints: {crop:{size,position}, filter, exactColour, position}
    presentation: Mapped[dict | None] = mapped_column(JSONB)
    # Phase 6.2 verified provider metadata (NULL for seeded/legacy rows).
    provider: Mapped[str | None] = mapped_column(String(32))  # cloudinary|local
    public_id: Mapped[str | None] = mapped_column(String(300), index=True)
    version: Mapped[int | None] = mapped_column(Integer)
    width: Mapped[int | None] = mapped_column(Integer)
    height: Mapped[int | None] = mapped_column(Integer)
    format: Mapped[str | None] = mapped_column(String(16))
    bytes: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()

    product: Mapped[Product] = relationship(back_populates="images")


class MediaUploadIntent(Base):
    """Phase 6.2 server-created upload intent (admin product media only).

    The asset identifier, policy and expiry are chosen by FastAPI; the
    browser only receives scoped signed fields. Finalize matches the
    verified provider response against this row exactly once (repeat
    finalize returns the same image). Customer portraits and visual-search
    submissions never enter this pipeline.
    """

    __tablename__ = "media_upload_intents"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending','finalized','expired','rejected')",
            name="ck_media_intents_status"),
        CheckConstraint("max_bytes > 0", name="ck_media_intents_max_bytes"),
        Index("ix_media_intents_product_status", "product_id", "status"),
    )

    id: Mapped[uuid.UUID] = _pk()
    product_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True)
    admin_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True)
    provider: Mapped[str] = mapped_column(String(32), nullable=False)
    public_id: Mapped[str] = mapped_column(String(300), unique=True, nullable=False)
    # add = new image at position; replace = swap replace_image_id on finalize
    mode: Mapped[str] = mapped_column(
        String(16), default="add", server_default=text("'add'"), nullable=False)
    replace_image_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("product_images.id", ondelete="SET NULL"))
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    alt: Mapped[str] = mapped_column(
        String(400), default="", server_default=text("''"), nullable=False)
    allowed_formats: Mapped[list] = mapped_column(JSONB, nullable=False)
    max_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    max_pixels: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(
        String(16), default="pending", server_default=text("'pending'"),
        nullable=False)
    finalized_image_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("product_images.id", ondelete="SET NULL"))
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class ProductVariant(Base):
    __tablename__ = "product_variants"
    __table_args__ = (
        UniqueConstraint("product_id", "size", "color", name="uq_variant_product_size_color"),
        CheckConstraint("price_minor IS NULL OR price_minor >= 0", name="ck_variants_price_nonneg"),
        Index("ix_variants_product_active", "product_id", "is_active"),
    )

    id: Mapped[uuid.UUID] = _pk()
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    sku: Mapped[str] = mapped_column(String(120), unique=True, nullable=False, index=True)
    size: Mapped[str] = mapped_column(String(32), nullable=False)
    color: Mapped[str] = mapped_column(String(80), nullable=False)
    color_hex: Mapped[str | None] = mapped_column(String(9))
    price_minor: Mapped[int | None] = mapped_column(Integer)  # NULL = product price
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"), nullable=False)
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()

    product: Mapped[Product] = relationship(back_populates="variants")
    inventory: Mapped["Inventory"] = relationship(back_populates="variant", uselist=False, cascade="all, delete-orphan")


class Inventory(Base):
    """One inventory source. available = stock_on_hand - stock_reserved."""

    __tablename__ = "inventory"
    __table_args__ = (
        CheckConstraint("stock_on_hand >= 0", name="ck_inventory_on_hand_nonneg"),
        CheckConstraint("stock_reserved >= 0", name="ck_inventory_reserved_nonneg"),
        CheckConstraint("stock_reserved <= stock_on_hand", name="ck_inventory_reserved_le_on_hand"),
    )

    variant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("product_variants.id", ondelete="CASCADE"), primary_key=True)
    stock_on_hand: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"), nullable=False)
    stock_reserved: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"), nullable=False)
    updated_at: Mapped[datetime] = _updated()

    variant: Mapped[ProductVariant] = relationship(back_populates="inventory")


class Tag(Base):
    __tablename__ = "tags"
    __table_args__ = (UniqueConstraint("kind", "slug", name="uq_tag_kind_slug"),)

    id: Mapped[uuid.UUID] = _pk()
    kind: Mapped[str] = mapped_column(String(32), nullable=False)  # occasion | style | ai
    slug: Mapped[str] = mapped_column(String(120), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)


class ProductTag(Base):
    __tablename__ = "product_tags"

    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), primary_key=True)
    tag_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True)


# ---------------------------------------------------------------- shopping
class Cart(Base):
    __tablename__ = "carts"
    __table_args__ = (
        CheckConstraint("status IN ('active','converted','abandoned','merged')", name="ck_carts_status"),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_carts_currency"),
        CheckConstraint(
            "(user_id IS NOT NULL AND guest_token_hash IS NULL) OR (user_id IS NULL AND guest_token_hash IS NOT NULL)",
            name="ck_carts_single_owner",
        ),
        Index("ix_carts_user_status", "user_id", "status"),
    )

    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # SHA-256 hash of the unguessable guest cart token (raw token never stored).
    guest_token_hash: Mapped[str | None] = mapped_column(String(128), unique=True)
    currency: Mapped[str] = mapped_column(String(3), default="USD", server_default=text("'USD'"), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="active", server_default=text("'active'"), nullable=False)
    coupon_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("coupons.id", ondelete="SET NULL"))
    # Phase 7.2: set when a guest cart is merged into a user cart, so a
    # repeat merge by the same user is an idempotent no-op and a merge
    # attempt by a different user is rejected without leaking.
    merged_into_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    items: Mapped[list["CartItem"]] = relationship(back_populates="cart", cascade="all, delete-orphan")


class CartItem(Base):
    __tablename__ = "cart_items"
    __table_args__ = (
        UniqueConstraint("cart_id", "variant_id", name="uq_cart_item_variant"),
        CheckConstraint("quantity > 0", name="ck_cart_items_quantity_positive"),
    )

    id: Mapped[uuid.UUID] = _pk()
    cart_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("carts.id", ondelete="CASCADE"), nullable=False, index=True)
    variant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("product_variants.id", ondelete="RESTRICT"), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()

    cart: Mapped[Cart] = relationship(back_populates="items")


class WishlistItem(Base):
    """Frontend wishlist is product-level (store wishlist: string[] of product IDs)."""

    __tablename__ = "wishlist_items"
    __table_args__ = (UniqueConstraint("user_id", "product_id", name="uq_wishlist_user_product"),)

    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    created_at: Mapped[datetime] = _created()


class SavedOutfit(Base):
    __tablename__ = "saved_outfits"
    __table_args__ = (CheckConstraint("source IN ('atelier','stylist','manual')", name="ck_saved_outfits_source"),)

    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    source: Mapped[str] = mapped_column(String(16), default="atelier", server_default=text("'atelier'"), nullable=False)
    # Display snapshot only; chargeable totals are always recomputed server-side.
    total_minor_snapshot: Mapped[int | None] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(String(3), default="USD", server_default=text("'USD'"), nullable=False)
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()

    items: Mapped[list["SavedOutfitItem"]] = relationship(back_populates="outfit", cascade="all, delete-orphan", order_by="SavedOutfitItem.position")


class SavedOutfitItem(Base):
    __tablename__ = "saved_outfit_items"
    __table_args__ = (
        UniqueConstraint("outfit_id", "variant_id", name="uq_outfit_item_variant"),
        CheckConstraint("quantity > 0", name="ck_outfit_items_quantity_positive"),
    )

    id: Mapped[uuid.UUID] = _pk()
    outfit_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("saved_outfits.id", ondelete="CASCADE"), nullable=False, index=True)
    variant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("product_variants.id", ondelete="RESTRICT"), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, default=1, server_default=text("1"), nullable=False)
    position: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"), nullable=False)

    outfit: Mapped[SavedOutfit] = relationship(back_populates="items")


# ---------------------------------------------------------- orders/payments
class Coupon(Base):
    __tablename__ = "coupons"
    __table_args__ = (
        CheckConstraint("code = upper(code)", name="ck_coupons_code_normalized"),
        CheckConstraint("percent_off > 0 AND percent_off <= 100", name="ck_coupons_percent"),
        CheckConstraint("min_subtotal_minor >= 0", name="ck_coupons_min_subtotal"),
        CheckConstraint("max_redemptions IS NULL OR max_redemptions > 0", name="ck_coupons_max_redemptions"),
    )

    id: Mapped[uuid.UUID] = _pk()
    code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    percent_off: Mapped[int] = mapped_column(Integer, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"), nullable=False)
    min_subtotal_minor: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"), nullable=False)
    max_redemptions: Mapped[int | None] = mapped_column(Integer)
    starts_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class Order(Base):
    __tablename__ = "orders"
    __table_args__ = (
        CheckConstraint(
            "status IN ('placed','confirmed','processing','shipped','delivered','cancelled')",
            name="ck_orders_status",
        ),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_orders_currency"),
        CheckConstraint("subtotal_minor >= 0 AND discount_minor >= 0 AND shipping_minor >= 0 AND tax_minor >= 0 AND total_minor >= 0", name="ck_orders_amounts_nonneg"),
        CheckConstraint("total_minor = subtotal_minor - discount_minor + shipping_minor + tax_minor", name="ck_orders_total_math"),
        CheckConstraint("shipping_method IN ('standard','express')", name="ck_orders_shipping_method"),
        Index("ix_orders_user_placed", "user_id", "placed_at"),
        Index("ix_orders_status_placed", "status", "placed_at"),
    )

    id: Mapped[uuid.UUID] = _pk()
    order_number: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="placed", server_default=text("'placed'"), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="USD", server_default=text("'USD'"), nullable=False)
    subtotal_minor: Mapped[int] = mapped_column(Integer, nullable=False)
    discount_minor: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"), nullable=False)
    shipping_minor: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"), nullable=False)
    tax_minor: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"), nullable=False)
    total_minor: Mapped[int] = mapped_column(Integer, nullable=False)
    shipping_method: Mapped[str] = mapped_column(String(16), default="standard", server_default=text("'standard'"), nullable=False)
    coupon_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("coupons.id", ondelete="SET NULL"))
    # Stock reservation lifecycle (Phase 3): none|reserved|consumed|released|restocked.
    # Transitions are conditional updates, so release/restock happens exactly once.
    reservation_status: Mapped[str] = mapped_column(
        String(16), default="none", server_default=text("'none'"), nullable=False)
    reservation_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cart_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("carts.id", ondelete="SET NULL"))
    guest_token_hash: Mapped[str | None] = mapped_column(String(128))
    placed_at: Mapped[datetime] = _created()
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()

    items: Mapped[list["OrderItem"]] = relationship(back_populates="order", cascade="all, delete-orphan")


class OrderItem(Base):
    """Immutable snapshot line. variant_id SET NULL keeps history if catalog row goes."""

    __tablename__ = "order_items"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_order_items_quantity_positive"),
        CheckConstraint("unit_price_minor >= 0 AND line_total_minor = unit_price_minor * quantity", name="ck_order_items_math"),
    )

    id: Mapped[uuid.UUID] = _pk()
    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True)
    variant_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("product_variants.id", ondelete="SET NULL"))
    product_slug_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    product_name_snapshot: Mapped[str] = mapped_column(String(300), nullable=False)
    sku_snapshot: Mapped[str] = mapped_column(String(120), nullable=False)
    size_snapshot: Mapped[str] = mapped_column(String(32), nullable=False)
    color_snapshot: Mapped[str] = mapped_column(String(80), nullable=False)
    unit_price_minor: Mapped[int] = mapped_column(Integer, nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    line_total_minor: Mapped[int] = mapped_column(Integer, nullable=False)

    order: Mapped[Order] = relationship(back_populates="items")


class OrderAddressSnapshot(Base):
    __tablename__ = "order_address_snapshots"

    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), primary_key=True)
    recipient_name: Mapped[str] = mapped_column(String(200), nullable=False)
    line1: Mapped[str] = mapped_column(String(300), nullable=False)
    line2: Mapped[str | None] = mapped_column(String(300))
    city: Mapped[str] = mapped_column(String(120), nullable=False)
    postal_code: Mapped[str] = mapped_column(String(32), nullable=False)
    country: Mapped[str] = mapped_column(String(120), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(32))


class OrderStatusHistory(Base):
    __tablename__ = "order_status_history"
    __table_args__ = (Index("ix_order_status_history_order", "order_id", "created_at"),)

    id: Mapped[uuid.UUID] = _pk()
    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), nullable=False)
    from_status: Mapped[str | None] = mapped_column(String(16))
    to_status: Mapped[str] = mapped_column(String(16), nullable=False)
    changed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    note: Mapped[str | None] = mapped_column(String(300))
    created_at: Mapped[datetime] = _created()


class Payment(Base):
    """Simulated payments only in this phase; never store card/wallet credentials."""

    __tablename__ = "payments"
    __table_args__ = (
        CheckConstraint("method IN ('easypaisa','jazzcash','cod','card-demo')", name="ck_payments_method"),
        CheckConstraint("status IN ('pending','succeeded','failed','refunded')", name="ck_payments_status"),
        CheckConstraint("amount_minor >= 0", name="ck_payments_amount_nonneg"),
        Index("ix_payments_order", "order_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = _pk()
    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="RESTRICT"), nullable=False)
    method: Mapped[str] = mapped_column(String(16), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="pending", server_default=text("'pending'"), nullable=False)
    amount_minor: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="USD", server_default=text("'USD'"), nullable=False)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"), nullable=False)
    provider_reference: Mapped[str | None] = mapped_column(String(200), unique=True)
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class Shipment(Base):
    __tablename__ = "shipments"
    __table_args__ = (
        CheckConstraint("status IN ('pending','shipped','in_transit','delivered','returned')", name="ck_shipments_status"),
    )

    id: Mapped[uuid.UUID] = _pk()
    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="RESTRICT"), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(16), default="pending", server_default=text("'pending'"), nullable=False)
    carrier: Mapped[str | None] = mapped_column(String(120))
    tracking_number: Mapped[str | None] = mapped_column(String(120))
    shipped_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class CouponRedemption(Base):
    __tablename__ = "coupon_redemptions"
    __table_args__ = (UniqueConstraint("coupon_id", "order_id", name="uq_coupon_redemption_order"),)

    id: Mapped[uuid.UUID] = _pk()
    coupon_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("coupons.id", ondelete="RESTRICT"), nullable=False, index=True)
    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    discount_minor: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = _created()


class CheckoutIdempotencyKey(Base):
    """Owner-scoped idempotency: same key+payload returns same order (Phase 3)."""

    __tablename__ = "checkout_idempotency_keys"
    __table_args__ = (UniqueConstraint("owner_scope", "idempotency_key", name="uq_idempotency_owner_key"),)

    id: Mapped[uuid.UUID] = _pk()
    owner_scope: Mapped[str] = mapped_column(String(200), nullable=False)  # user:<uuid> | guest:<cart-id>
    idempotency_key: Mapped[str] = mapped_column(String(200), nullable=False)
    request_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    order_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("orders.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = _created()
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# -------------------------------------------------------------- engagement
class Review(Base):
    __tablename__ = "reviews"
    __table_args__ = (
        CheckConstraint("rating >= 1 AND rating <= 5", name="ck_reviews_rating"),
        CheckConstraint("status IN ('pending','approved','rejected')", name="ck_reviews_status"),
        Index("ix_reviews_product_status", "product_id", "status"),
        # One review per signed-in user per product (guest/demo reviews exempt).
        Index(
            "uq_reviews_user_product",
            "user_id",
            "product_id",
            unique=True,
            postgresql_where=text("user_id IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = _pk()
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    author_name: Mapped[str] = mapped_column(String(200), nullable=False)
    rating: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(300), default="", server_default=text("''"), nullable=False)
    body: Mapped[str] = mapped_column(Text, default="", server_default=text("''"), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="pending", server_default=text("'pending'"), nullable=False)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"), nullable=False)
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (Index("ix_notifications_user_unread", "user_id", "read_at", "created_at"),)

    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    kind: Mapped[str] = mapped_column(String(64), nullable=False)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    body: Mapped[str] = mapped_column(Text, default="", server_default=text("''"), nullable=False)
    payload: Mapped[dict | None] = mapped_column(JSONB)  # no credentials/tokens/personal detail beyond need
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created()


class EmailOutbox(Base):
    """Transactional email outbox (Phase 6.3).

    One row per notification event, committed in the same transaction as
    the order/status change that caused it. ``event_key`` is unique, so a
    repeated checkout/transition can never create a second confirmation.
    ``payload`` holds identifiers only (user/order ids, status) — never
    plaintext auth tokens: security links are issued fresh at dispatch
    time from the hashed-token store. Delivery state is separate from
    payment/shipment status.
    """

    __tablename__ = "email_outbox"
    __table_args__ = (
        CheckConstraint(
            "kind IN ('email_verification','password_reset',"
            "'order_confirmation','shipping_status')",
            name="ck_email_outbox_kind"),
        CheckConstraint(
            "status IN ('pending','sent','failed','skipped')",
            name="ck_email_outbox_status"),
        CheckConstraint("attempts >= 0", name="ck_email_outbox_attempts"),
        Index("ix_email_outbox_due", "status", "next_attempt_at"),
    )

    id: Mapped[uuid.UUID] = _pk()
    event_key: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    recipient: Mapped[str] = mapped_column(String(320), nullable=False)
    payload: Mapped[dict] = mapped_column(JSONB, default=dict, server_default=text("'{}'::jsonb"), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="pending", server_default=text("'pending'"), nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"), nullable=False)
    next_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Stable provider idempotency key == event_key; provider id recorded
    # for webhook ownership checks. last_error is a safe class name only.
    provider: Mapped[str | None] = mapped_column(String(32))
    provider_message_id: Mapped[str | None] = mapped_column(String(200), index=True)
    delivery_status: Mapped[str | None] = mapped_column(String(32))
    last_error: Mapped[str | None] = mapped_column(String(100))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class EmailWebhookEvent(Base):
    """Verified provider webhook deliveries, deduplicated by event id."""

    __tablename__ = "email_webhook_events"

    id: Mapped[uuid.UUID] = _pk()
    provider: Mapped[str] = mapped_column(String(32), nullable=False)
    provider_event_id: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    event_type: Mapped[str] = mapped_column(String(100), nullable=False)
    provider_message_id: Mapped[str | None] = mapped_column(String(200), index=True)
    created_at: Mapped[datetime] = _created()


class AdminAuditEvent(Base):
    __tablename__ = "admin_audit_events"
    __table_args__ = (Index("ix_audit_entity", "entity_type", "entity_id", "created_at"),)

    id: Mapped[uuid.UUID] = _pk()
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    action: Mapped[str] = mapped_column(String(100), nullable=False)
    entity_type: Mapped[str] = mapped_column(String(64), nullable=False)
    entity_id: Mapped[str | None] = mapped_column(String(200))
    metadata_: Mapped[dict | None] = mapped_column("metadata", JSONB)  # never secrets/tokens
    created_at: Mapped[datetime] = _created()


class StoreSetting(Base):
    """Admin store settings (frontend StoreSettings) as typed key/value rows."""

    __tablename__ = "store_settings"

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[dict] = mapped_column(JSONB, nullable=False)
    updated_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    updated_at: Mapped[datetime] = _updated()


# ---------------------------------------------------------------- future AI
class ProductEmbedding(Base):
    """One embedding per source per model revision (Phase 5.2).

    Text rows: one per product (product_image_id NULL), vector in
    text_embedding vector(384). Image rows: one per product image,
    vector in image_embedding vector(768), variant_id set when the
    image colour matches a variant. The two spaces are never compared.
    Exactly one model revision per kind may be is_active (enforced by
    the indexer, which stales other revisions); searchable =
    status='ready' AND is_active.
    """

    __tablename__ = "product_embeddings"
    __table_args__ = (
        CheckConstraint("kind IN ('text','image')", name="ck_embeddings_kind"),
        CheckConstraint("status IN ('pending','ready','failed','stale')", name="ck_embeddings_status"),
        CheckConstraint(
            "(kind = 'image' AND (product_image_id IS NOT NULL OR status = 'stale') AND text_embedding IS NULL)"
            " OR (kind = 'text' AND product_image_id IS NULL AND image_embedding IS NULL)",
            name="ck_embeddings_space_column",
        ),
        CheckConstraint(
            "(status = 'ready' AND is_active AND dimension IS NOT NULL AND ("
            " (kind = 'image' AND dimension = 768 AND image_embedding IS NOT NULL)"
            " OR (kind = 'text' AND dimension = 384 AND text_embedding IS NOT NULL)))"
            " OR (status <> 'ready' AND NOT is_active)",
            name="ck_embeddings_ready_has_vector",
        ),
        Index("ix_embeddings_kind_status", "kind", "status"),
        Index("ix_embeddings_active", "kind", "is_active", "status"),
        Index("ix_embeddings_image", "product_image_id"),
        Index(
            "uq_embedding_source_revision", "kind", "product_id",
            text("COALESCE(product_image_id, '00000000-0000-0000-0000-000000000000'::uuid)"),
            "model_id", "model_version", unique=True,
        ),
    )

    id: Mapped[uuid.UUID] = _pk()
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True)
    product_image_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("product_images.id", ondelete="SET NULL"))
    variant_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("product_variants.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    model_id: Mapped[str] = mapped_column(String(200), nullable=False)
    model_version: Mapped[str] = mapped_column(String(100), nullable=False)  # pinned revision
    preprocessing_version: Mapped[str] = mapped_column(String(64), default="", server_default=text("''"), nullable=False)
    source_fingerprint: Mapped[str] = mapped_column(String(128), nullable=False)  # sha256 of source
    searchable_text: Mapped[str | None] = mapped_column(Text)  # text rows: exact encoded text
    dimension: Mapped[int | None] = mapped_column(Integer)
    image_embedding = mapped_column(Vector(768))
    text_embedding = mapped_column(Vector(384))
    status: Mapped[str] = mapped_column(String(16), default="pending", server_default=text("'pending'"), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"), nullable=False)
    error: Mapped[str | None] = mapped_column(Text)
    indexed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class Interaction(Base):
    """Behavioural events for recommendations (views, wishlist, bag, purchase).
    Customer photos are never persisted here."""

    __tablename__ = "interactions"
    __table_args__ = (
        Index("ix_interactions_user_created", "user_id", "created_at"),
        Index("ix_interactions_product_created", "product_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    guest_session_hash: Mapped[str | None] = mapped_column(String(128))
    product_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"))
    event_type: Mapped[str] = mapped_column(String(64), nullable=False)
    # Client-generated idempotency id: duplicate events are recorded once
    # (unique per user / per guest session, migration 0005).
    client_event_id: Mapped[str | None] = mapped_column(String(128))
    metadata_: Mapped[dict | None] = mapped_column("metadata", JSONB)
    created_at: Mapped[datetime] = _created()


class SavedRecommendation(Base):
    __tablename__ = "saved_recommendations"
    __table_args__ = (
        UniqueConstraint("user_id", "product_id", "model_id", name="uq_recommendation_user_product_model"),
        Index("ix_recommendations_user_score", "user_id", "score"),
    )

    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    model_id: Mapped[str] = mapped_column(String(200), nullable=False)
    score: Mapped[float] = mapped_column(Numeric(8, 6), nullable=False)
    reason: Mapped[str | None] = mapped_column(String(400))
    created_at: Mapped[datetime] = _created()
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ProductColor(Base):
    """Representative garment colours (Phase 5.4), <=3 per product/variant.

    source: 'swatch' (approved variant color_hex, preferred), 'extracted'
    (deterministic K-Means from photo), 'admin_override' (always wins).
    Effective palette = override rows if any, else swatch, else extracted.
    """

    __tablename__ = "product_colors"
    __table_args__ = (
        CheckConstraint("source IN ('swatch','extracted','admin_override')",
                        name="ck_product_colors_source"),
        CheckConstraint("hex ~ '^#[0-9a-fA-F]{6}$'", name="ck_product_colors_hex"),
        CheckConstraint("proportion > 0 AND proportion <= 1",
                        name="ck_product_colors_proportion"),
        CheckConstraint("rank >= 0 AND rank < 3", name="ck_product_colors_rank"),
        Index("ix_product_colors_product", "product_id", "source"),
        Index(
            "uq_product_color_slot", "product_id",
            text("COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid)"),
            "source", "rank", unique=True),
    )

    id: Mapped[uuid.UUID] = _pk()
    product_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    variant_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("product_variants.id", ondelete="CASCADE"))
    product_image_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("product_images.id", ondelete="SET NULL"))
    hex: Mapped[str] = mapped_column(String(7), nullable=False)
    name: Mapped[str | None] = mapped_column(String(80))
    proportion: Mapped[float] = mapped_column(Numeric(6, 4), nullable=False)
    rank: Mapped[int] = mapped_column(Integer, nullable=False)
    source: Mapped[str] = mapped_column(String(16), nullable=False)
    extraction_version: Mapped[str] = mapped_column(
        String(64), default="", server_default=text("''"), nullable=False)
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


class AdminProductDraft(Base):
    """Reviewable admin-assistant draft (Phase 5.6).

    Persisted so unfinished review is resumable after restart. Suggestions
    carry per-field source (model/catalog/rules/manual) and review status;
    nothing reaches the catalog until explicit approval. The source
    fingerprint blocks stale approval after the product changes.
    """

    __tablename__ = "admin_product_drafts"
    __table_args__ = (
        CheckConstraint(
            "status IN ('generating','ready','partial_failed','approved',"
            "'rejected','stale','failed')",
            name="ck_admin_drafts_status"),
        CheckConstraint(
            "reindex_status IN ('not_required','pending','running',"
            "'ready','failed')",
            name="ck_admin_drafts_reindex_status"),
        Index("ix_admin_drafts_product_status", "product_id", "status"),
        Index("ix_admin_drafts_created_by", "created_by", "created_at"),
    )

    id: Mapped[uuid.UUID] = _pk()
    product_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"))
    status: Mapped[str] = mapped_column(
        String(24), default="generating", server_default=text("'generating'"),
        nullable=False)
    source_fingerprint: Mapped[str] = mapped_column(String(128), nullable=False)
    source_snapshot: Mapped[dict | None] = mapped_column(JSONB)
    suggestions: Mapped[list | None] = mapped_column(JSONB)
    progress: Mapped[dict | None] = mapped_column(JSONB)
    applied: Mapped[dict | None] = mapped_column(JSONB)
    assistant_version: Mapped[str] = mapped_column(
        String(64), default="", server_default=text("''"), nullable=False)
    reindex_status: Mapped[str] = mapped_column(
        String(24), default="not_required",
        server_default=text("'not_required'"), nullable=False)
    reindex_error: Mapped[str | None] = mapped_column(Text)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _created()
    updated_at: Mapped[datetime] = _updated()


# Chat history is intentionally NOT modelled yet: the frontend stylist keeps
# history locally and Phase 2 does not require persistent chat storage.
# Revisit in the AI phase if product decides history must persist.
