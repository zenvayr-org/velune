"""Product media provider metadata + upload intents (Phase 6.2).

Revision ID: 0007_media_uploads
Revises: 0006_admin_product_drafts

Additive only: verified provider metadata columns on product_images
(NULL for seeded rows) and the media_upload_intents table. Idempotent:
0001 builds from current metadata, so a fresh database already has this
shape and the migration no-ops.
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0007_media_uploads"
down_revision = "0006_admin_product_drafts"
branch_labels = None
depends_on = None

_IMAGE_COLUMNS = [
    ("provider", sa.String(32)),
    ("public_id", sa.String(300)),
    ("version", sa.Integer()),
    ("width", sa.Integer()),
    ("height", sa.Integer()),
    ("format", sa.String(16)),
    ("bytes", sa.Integer()),
    ("updated_at", sa.DateTime(timezone=True)),
]


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing = {c["name"] for c in inspector.get_columns("product_images")}
    for name, type_ in _IMAGE_COLUMNS:
        if name not in existing:
            op.add_column("product_images", sa.Column(name, type_))
    op.execute("UPDATE product_images SET updated_at = created_at "
               "WHERE updated_at IS NULL")
    op.alter_column("product_images", "updated_at", nullable=False,
                    server_default=sa.text("now()"))
    op.execute("CREATE INDEX IF NOT EXISTS ix_product_images_public_id "
               "ON product_images (public_id)")
    if "media_upload_intents" in set(inspector.get_table_names()):
        return
    op.create_table(
        "media_upload_intents",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("product_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("products.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("admin_user_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("provider", sa.String(32), nullable=False),
        sa.Column("public_id", sa.String(300), nullable=False, unique=True),
        sa.Column("mode", sa.String(16), nullable=False, server_default="add"),
        sa.Column("replace_image_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("product_images.id", ondelete="SET NULL")),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("alt", sa.String(400), nullable=False, server_default=""),
        sa.Column("allowed_formats", postgresql.JSONB, nullable=False),
        sa.Column("max_bytes", sa.Integer(), nullable=False),
        sa.Column("max_pixels", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False,
                  server_default="pending"),
        sa.Column("finalized_image_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("product_images.id", ondelete="SET NULL")),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text("now()")),
        sa.CheckConstraint(
            "status IN ('pending','finalized','expired','rejected')",
            name="ck_media_intents_status"),
        sa.CheckConstraint("max_bytes > 0", name="ck_media_intents_max_bytes"),
    )
    op.create_index("ix_media_intents_product_status", "media_upload_intents",
                    ["product_id", "status"])
    op.create_index("ix_media_upload_intents_product_id",
                    "media_upload_intents", ["product_id"])
    op.create_index("ix_media_upload_intents_admin_user_id",
                    "media_upload_intents", ["admin_user_id"])


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "media_upload_intents" in set(inspector.get_table_names()):
        op.drop_table("media_upload_intents")
    existing = {c["name"] for c in inspector.get_columns("product_images")}
    for name, _ in reversed(_IMAGE_COLUMNS):
        if name in existing:
            op.drop_column("product_images", name)
