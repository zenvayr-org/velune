"""Initial VÉLUNE schema + pgvector extension.

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-28

Tables are created from the SQLAlchemy metadata in app/models.py so the
migration and models cannot drift for the initial schema; later migrations
must be explicit op.* operations.
"""
from alembic import op

from app.models import Base

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind, checkfirst=False)


def downgrade() -> None:
    bind = op.get_bind()
    # checkfirst: later migrations (0005) may already have dropped tables
    Base.metadata.drop_all(bind=bind, checkfirst=True)
    op.execute("DROP EXTENSION IF EXISTS vector")
