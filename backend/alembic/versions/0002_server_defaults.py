"""Server-side defaults so raw SQL inserts behave like ORM inserts.

Revision ID: 0002_server_defaults
Revises: 0001_initial
"""
from alembic import op

revision = "0002_server_defaults"
down_revision = "0001_initial"
branch_labels = None
depends_on = None

DEFAULTS = [
    ("categories", "sort_order", "0"),
    ("collections", "sort_order", "0"),
    ("coupons", "is_active", "true"),
    ("coupons", "min_subtotal_minor", "0"),
    ("users", "status", "'pending_verification'"),
    ("addresses", "label", "'Home'"),
    ("addresses", "is_default", "false"),
    ("carts", "currency", "'USD'"),
    ("carts", "status", "'active'"),
    ("notifications", "body", "''"),
    ("orders", "status", "'placed'"),
    ("orders", "currency", "'USD'"),
    ("orders", "discount_minor", "0"),
    ("orders", "shipping_minor", "0"),
    ("orders", "shipping_method", "'standard'"),
    ("products", "description", "''"),
    ("products", "currency", "'USD'"),
    ("products", "status", "'published'"),
    ("products", "is_new", "false"),
    ("products", "is_trending", "false"),
    ("products", "rating_avg", "0"),
    ("products", "review_count", "0"),
    ("saved_outfits", "source", "'atelier'"),
    ("saved_outfits", "currency", "'USD'"),
    ("user_preferences", "sizes", "'[]'::jsonb"),
    ("user_preferences", "colours", "'[]'::jsonb"),
    ("user_preferences", "occasions", "'[]'::jsonb"),
    ("user_preferences", "newsletter", "true"),
    ("user_preferences", "order_updates", "true"),
    ("collection_products", "position", "0"),
    ("payments", "status", "'pending'"),
    ("payments", "currency", "'USD'"),
    ("payments", "is_simulated", "true"),
    ("product_embeddings", "status", "'pending'"),
    ("product_images", "alt", "''"),
    ("product_variants", "is_active", "true"),
    ("reviews", "title", "''"),
    ("reviews", "body", "''"),
    ("reviews", "status", "'pending'"),
    ("reviews", "is_demo", "false"),
    ("shipments", "status", "'pending'"),
    ("inventory", "stock_on_hand", "0"),
    ("inventory", "stock_reserved", "0"),
    ("saved_outfit_items", "quantity", "1"),
    ("saved_outfit_items", "position", "0"),
]


def upgrade() -> None:
    for table, column, default in DEFAULTS:
        op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} SET DEFAULT {default}")


def downgrade() -> None:
    for table, column, _ in DEFAULTS:
        op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} DROP DEFAULT")
