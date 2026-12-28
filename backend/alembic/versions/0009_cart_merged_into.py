"""Guest cart merge idempotency marker (Phase 7.2).

Revision ID: 0009_cart_merged_into
Revises: 0008_email_outbox

Additive only: nullable carts.merged_into_user_id FK to users.
Idempotent: 0001 builds from current metadata, so a fresh database
already has the column and the migration no-ops.
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0009_cart_merged_into"
down_revision = "0008_email_outbox"
branch_labels = None
depends_on = None


def _columns(bind, table: str) -> set:
    return {c["name"] for c in sa.inspect(bind).get_columns(table)}


def upgrade() -> None:
    bind = op.get_bind()
    if "merged_into_user_id" not in _columns(bind, "carts"):
        op.add_column(
            "carts",
            sa.Column("merged_into_user_id", postgresql.UUID(as_uuid=True),
                      sa.ForeignKey("users.id", ondelete="SET NULL"),
                      nullable=True),
        )


def downgrade() -> None:
    bind = op.get_bind()
    if "merged_into_user_id" in _columns(bind, "carts"):
        op.drop_column("carts", "merged_into_user_id")
