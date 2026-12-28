"""Admin product assistant drafts (Phase 5.6).

Revision ID: 0006_admin_product_drafts
Revises: 0005_colors_recommendations

Persisted reviewable drafts (suggestions JSONB with per-field source and
review status, source fingerprint for stale detection, progress/retry
and reindex state) so unfinished admin review is resumable after
restart. Idempotent: 0001 builds from current metadata, so a fresh
database already has this shape and the migration no-ops.
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0006_admin_product_drafts"
down_revision = "0005_colors_recommendations"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if "admin_product_drafts" in set(sa.inspect(bind).get_table_names()):
        return
    op.create_table(
        "admin_product_drafts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("product_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("products.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("status", sa.String(24), nullable=False,
                  server_default="generating"),
        sa.Column("source_fingerprint", sa.String(128), nullable=False),
        sa.Column("source_snapshot", postgresql.JSONB),
        sa.Column("suggestions", postgresql.JSONB),
        sa.Column("progress", postgresql.JSONB),
        sa.Column("applied", postgresql.JSONB),
        sa.Column("assistant_version", sa.String(64), nullable=False,
                  server_default=""),
        sa.Column("reindex_status", sa.String(24), nullable=False,
                  server_default="not_required"),
        sa.Column("reindex_error", sa.Text),
        sa.Column("reviewed_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text("now()")),
        sa.CheckConstraint(
            "status IN ('generating','ready','partial_failed','approved',"
            "'rejected','stale','failed')", name="ck_admin_drafts_status"),
        sa.CheckConstraint(
            "reindex_status IN ('not_required','pending','running',"
            "'ready','failed')", name="ck_admin_drafts_reindex_status"),
    )
    op.create_index("ix_admin_drafts_product_status", "admin_product_drafts",
                    ["product_id", "status"])
    op.create_index("ix_admin_drafts_created_by", "admin_product_drafts",
                    ["created_by", "created_at"])


def downgrade() -> None:
    bind = op.get_bind()
    if "admin_product_drafts" in set(sa.inspect(bind).get_table_names()):
        op.drop_table("admin_product_drafts")
