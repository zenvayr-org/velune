"""Colours + personalized ranking support (Phase 5.4).

Revision ID: 0005_colors_recommendations
Revises: 0004_embedding_dimensions

Adds product_colors (<=3 representative colours, source swatch /
extracted / admin_override, extraction version), user_preferences.
personalization_enabled (tracking preference, default true), and
interactions.client_event_id with per-owner unique indexes so duplicate
behavioural events are recorded once. Idempotent: 0001 builds from
current metadata, so a fresh database already has this shape and the
migration no-ops; Neon dev (at 0004) gains it in place.
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0005_colors_recommendations"
down_revision = "0004_embedding_dimensions"
branch_labels = None
depends_on = None

ZERO = "'00000000-0000-0000-0000-000000000000'::uuid"


def _tables(bind):
    return set(sa.inspect(bind).get_table_names())


def _columns(bind, table):
    return {c["name"] for c in sa.inspect(bind).get_columns(table)}


def _indexes(bind, table):
    return {i["name"] for i in sa.inspect(bind).get_indexes(table)}


def upgrade() -> None:
    bind = op.get_bind()
    if "product_colors" not in _tables(bind):
        op.create_table(
            "product_colors",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("product_id", postgresql.UUID(as_uuid=True),
                      sa.ForeignKey("products.id", ondelete="CASCADE"),
                      nullable=False),
            sa.Column("variant_id", postgresql.UUID(as_uuid=True),
                      sa.ForeignKey("product_variants.id", ondelete="CASCADE")),
            sa.Column("product_image_id", postgresql.UUID(as_uuid=True),
                      sa.ForeignKey("product_images.id", ondelete="SET NULL")),
            sa.Column("hex", sa.String(7), nullable=False),
            sa.Column("name", sa.String(80)),
            sa.Column("proportion", sa.Numeric(6, 4), nullable=False),
            sa.Column("rank", sa.Integer, nullable=False),
            sa.Column("source", sa.String(16), nullable=False),
            sa.Column("extraction_version", sa.String(64), nullable=False,
                      server_default=""),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False,
                      server_default=sa.text("now()")),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False,
                      server_default=sa.text("now()")),
            sa.CheckConstraint(
                "source IN ('swatch','extracted','admin_override')",
                name="ck_product_colors_source"),
            sa.CheckConstraint("hex ~ '^#[0-9a-fA-F]{6}$'",
                               name="ck_product_colors_hex"),
            sa.CheckConstraint("proportion > 0 AND proportion <= 1",
                               name="ck_product_colors_proportion"),
            sa.CheckConstraint("rank >= 0 AND rank < 3",
                               name="ck_product_colors_rank"),
        )
    idx = _indexes(bind, "product_colors")
    if "ix_product_colors_product" not in idx:
        op.create_index("ix_product_colors_product", "product_colors",
                        ["product_id", "source"])
    if "uq_product_color_slot" not in idx:
        op.execute(
            "CREATE UNIQUE INDEX uq_product_color_slot ON product_colors"
            f" (product_id, COALESCE(variant_id, {ZERO}), source, rank)")
    if "personalization_enabled" not in _columns(bind, "user_preferences"):
        op.add_column("user_preferences", sa.Column(
            "personalization_enabled", sa.Boolean, nullable=False,
            server_default=sa.text("true")))
    if "client_event_id" not in _columns(bind, "interactions"):
        op.add_column("interactions", sa.Column(
            "client_event_id", sa.String(128), nullable=True))
    idx = _indexes(bind, "interactions")
    if "uq_interaction_user_event" not in idx:
        op.execute(
            "CREATE UNIQUE INDEX uq_interaction_user_event ON interactions"
            " (user_id, client_event_id)"
            " WHERE user_id IS NOT NULL AND client_event_id IS NOT NULL")
    if "uq_interaction_guest_event" not in idx:
        op.execute(
            "CREATE UNIQUE INDEX uq_interaction_guest_event ON interactions"
            " (guest_session_hash, client_event_id)"
            " WHERE guest_session_hash IS NOT NULL"
            " AND client_event_id IS NOT NULL")


def downgrade() -> None:
    bind = op.get_bind()
    for name in ("uq_interaction_user_event", "uq_interaction_guest_event"):
        op.execute(f"DROP INDEX IF EXISTS {name}")
    if "client_event_id" in _columns(bind, "interactions"):
        op.drop_column("interactions", "client_event_id")
    if "personalization_enabled" in _columns(bind, "user_preferences"):
        op.drop_column("user_preferences", "personalization_enabled")
    if "product_colors" in _tables(bind):
        op.drop_table("product_colors")
