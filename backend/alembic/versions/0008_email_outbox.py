"""Transactional email outbox + webhook dedupe (Phase 6.3).

Revision ID: 0008_email_outbox
Revises: 0007_media_uploads

Additive only. Idempotent: 0001 builds from current metadata, so a fresh
database already has these tables and the migration no-ops.
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0008_email_outbox"
down_revision = "0007_media_uploads"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    tables = set(sa.inspect(bind).get_table_names())
    if "email_outbox" not in tables:
        op.create_table(
            "email_outbox",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("event_key", sa.String(200), nullable=False, unique=True),
            sa.Column("kind", sa.String(32), nullable=False),
            sa.Column("recipient", sa.String(320), nullable=False),
            sa.Column("payload", postgresql.JSONB, nullable=False,
                      server_default=sa.text("'{}'::jsonb")),
            sa.Column("status", sa.String(16), nullable=False,
                      server_default="pending"),
            sa.Column("attempts", sa.Integer(), nullable=False,
                      server_default="0"),
            sa.Column("next_attempt_at", sa.DateTime(timezone=True)),
            sa.Column("provider", sa.String(32)),
            sa.Column("provider_message_id", sa.String(200)),
            sa.Column("delivery_status", sa.String(32)),
            sa.Column("last_error", sa.String(100)),
            sa.Column("sent_at", sa.DateTime(timezone=True)),
            sa.Column("created_at", sa.DateTime(timezone=True),
                      nullable=False, server_default=sa.text("now()")),
            sa.Column("updated_at", sa.DateTime(timezone=True),
                      nullable=False, server_default=sa.text("now()")),
            sa.CheckConstraint(
                "kind IN ('email_verification','password_reset',"
                "'order_confirmation','shipping_status')",
                name="ck_email_outbox_kind"),
            sa.CheckConstraint(
                "status IN ('pending','sent','failed','skipped')",
                name="ck_email_outbox_status"),
            sa.CheckConstraint("attempts >= 0",
                               name="ck_email_outbox_attempts"),
        )
        op.create_index("ix_email_outbox_due", "email_outbox",
                        ["status", "next_attempt_at"])
        op.create_index("ix_email_outbox_provider_message_id",
                        "email_outbox", ["provider_message_id"])
    if "email_webhook_events" not in tables:
        op.create_table(
            "email_webhook_events",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("provider", sa.String(32), nullable=False),
            sa.Column("provider_event_id", sa.String(200), nullable=False,
                      unique=True),
            sa.Column("event_type", sa.String(100), nullable=False),
            sa.Column("provider_message_id", sa.String(200)),
            sa.Column("created_at", sa.DateTime(timezone=True),
                      nullable=False, server_default=sa.text("now()")),
        )
        op.create_index("ix_email_webhook_events_provider_message_id",
                        "email_webhook_events", ["provider_message_id"])


def downgrade() -> None:
    bind = op.get_bind()
    tables = set(sa.inspect(bind).get_table_names())
    if "email_webhook_events" in tables:
        op.drop_table("email_webhook_events")
    if "email_outbox" in tables:
        op.drop_table("email_outbox")
