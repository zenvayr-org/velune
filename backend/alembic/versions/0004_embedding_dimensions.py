"""Split embedding vectors into dimension-locked spaces (Phase 5.2).

Revision ID: 0004_embedding_dimensions
Revises: 0003_order_reservations

Phase 5.1 verified SigLIP 2 image dim 768 and MiniLM text dim 384.
The single un-dimensioned `embedding` column becomes
image_embedding vector(768) + text_embedding vector(384) so the two
spaces can never be compared or mixed. Existing ready rows are copied
to their kind's column (dimension must match, else the row is marked
stale/inactive rather than silently kept). Adds product_image_id /
variant_id linkage, preprocessing_version, is_active, error,
indexed_at, searchable_text. Searchable = status='ready' AND is_active;
exactly one model revision per kind is active (indexer-enforced).

Idempotent: 0001 builds from current metadata, so a fresh database
already has the new shape; this migration then no-ops. On the Neon
dev database (at 0003) it transforms in place, preserving rows.
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0004_embedding_dimensions"
down_revision = "0003_order_reservations"
branch_labels = None
depends_on = None

NEW_COLUMNS = [
    ("product_image_id", lambda: sa.Column(
        "product_image_id", postgresql.UUID(as_uuid=True),
        sa.ForeignKey("product_images.id", ondelete="SET NULL"), nullable=True)),
    ("variant_id", lambda: sa.Column(
        "variant_id", postgresql.UUID(as_uuid=True),
        sa.ForeignKey("product_variants.id", ondelete="SET NULL"), nullable=True)),
    ("preprocessing_version", lambda: sa.Column(
        "preprocessing_version", sa.String(64), nullable=False, server_default="")),
    ("searchable_text", lambda: sa.Column("searchable_text", sa.Text, nullable=True)),
    ("image_embedding", lambda: sa.Column("image_embedding", sa.Text, nullable=True)),
    ("text_embedding", lambda: sa.Column("text_embedding", sa.Text, nullable=True)),
    ("is_active", lambda: sa.Column(
        "is_active", sa.Boolean, nullable=False, server_default=sa.false())),
    ("error", lambda: sa.Column("error", sa.Text, nullable=True)),
    ("indexed_at", lambda: sa.Column(
        "indexed_at", sa.DateTime(timezone=True), nullable=True)),
]

CHECKS = {
    "ck_embeddings_space_column": (
        "(kind = 'image' AND (product_image_id IS NOT NULL OR status = 'stale') AND text_embedding IS NULL)"
        " OR (kind = 'text' AND product_image_id IS NULL AND image_embedding IS NULL)"),
    "ck_embeddings_ready_has_vector": (
        "(status = 'ready' AND is_active AND dimension IS NOT NULL AND ("
        " (kind = 'image' AND dimension = 768 AND image_embedding IS NOT NULL)"
        " OR (kind = 'text' AND dimension = 384 AND text_embedding IS NOT NULL)))"
        " OR (status <> 'ready' AND NOT is_active)"),
}


def _state():
    inspector = sa.inspect(op.get_bind())
    cols = {c["name"] for c in inspector.get_columns("product_embeddings")}
    checks = {c["name"] for c in inspector.get_check_constraints("product_embeddings")}
    indexes = {i["name"] for i in inspector.get_indexes("product_embeddings")}
    uniques = {u["name"] for u in inspector.get_unique_constraints("product_embeddings")}
    return cols, checks, indexes, uniques


def upgrade() -> None:
    cols, checks, indexes, uniques = _state()
    # Old check references the legacy column; drop before reshaping.
    if "ck_embeddings_ready_has_vector" in checks and "embedding" in cols:
        op.drop_constraint("ck_embeddings_ready_has_vector", "product_embeddings", type_="check")
        checks.discard("ck_embeddings_ready_has_vector")
    if "uq_embedding_product_kind_model_source" in uniques:
        op.drop_constraint("uq_embedding_product_kind_model_source",
                           "product_embeddings", type_="unique")
    for name, make in NEW_COLUMNS:
        if name not in cols:
            op.add_column("product_embeddings", make())
    if "embedding" in cols:
        # Copy legacy vectors into their dimension-locked space; rows whose
        # dimension does not match the verified dim become stale, not ready.
        op.execute(
            "UPDATE product_embeddings SET image_embedding = embedding::text,"
            " is_active = (status = 'ready'), indexed_at = updated_at"
            " WHERE kind = 'image' AND embedding IS NOT NULL AND dimension = 768")
        op.execute(
            "UPDATE product_embeddings SET text_embedding = embedding::text,"
            " is_active = (status = 'ready'), indexed_at = updated_at"
            " WHERE kind = 'text' AND embedding IS NOT NULL AND dimension = 384")
        op.execute(
            "UPDATE product_embeddings SET status = 'stale', is_active = false,"
            " error = 'legacy vector dimension mismatch (0004)'"
            " WHERE embedding IS NOT NULL AND image_embedding IS NULL"
            " AND text_embedding IS NULL")
        # Legacy image rows have no image linkage; they cannot satisfy the
        # space check, so stale them (indexer recreates per-image rows).
        op.execute(
            "UPDATE product_embeddings SET status = 'stale', is_active = false,"
            " image_embedding = NULL,"
            " error = 'legacy image row without product_image_id (0004)'"
            " WHERE kind = 'image' AND product_image_id IS NULL")
        op.drop_column("product_embeddings", "embedding")
    # Lock the column types (added as TEXT above for the copy; on a fresh
    # metadata-built DB they already are vector(N) and this is a no-op cast).
    op.execute("ALTER TABLE product_embeddings"
               " ALTER COLUMN image_embedding TYPE vector(768)"
               " USING image_embedding::vector(768)")
    op.execute("ALTER TABLE product_embeddings"
               " ALTER COLUMN text_embedding TYPE vector(384)"
               " USING text_embedding::vector(384)")
    cols, checks, indexes, _ = _state()
    for name, expr in CHECKS.items():
        if name not in checks:
            op.create_check_constraint(name, "product_embeddings", expr)
    if "ix_embeddings_active" not in indexes:
        op.create_index("ix_embeddings_active", "product_embeddings",
                        ["kind", "is_active", "status"])
    if "ix_embeddings_image" not in indexes:
        op.create_index("ix_embeddings_image", "product_embeddings", ["product_image_id"])
    if "uq_embedding_source_revision" not in indexes:
        op.execute(
            "CREATE UNIQUE INDEX uq_embedding_source_revision"
            " ON product_embeddings (kind, product_id,"
            " COALESCE(product_image_id,"
            " '00000000-0000-0000-0000-000000000000'::uuid),"
            " model_id, model_version)")


def downgrade() -> None:
    cols, checks, indexes, _ = _state()
    for name in ("uq_embedding_source_revision", "ix_embeddings_image", "ix_embeddings_active"):
        if name in indexes:
            op.drop_index(name, table_name="product_embeddings")
    for name in CHECKS:
        if name in checks:
            op.drop_constraint(name, "product_embeddings", type_="check")
    if "embedding" not in cols:
        op.execute("ALTER TABLE product_embeddings ADD COLUMN embedding vector")
        op.execute("UPDATE product_embeddings SET embedding ="
                   " COALESCE(image_embedding::vector, text_embedding::vector)")
    for name, _ in reversed(NEW_COLUMNS):
        if name in cols:
            op.drop_column("product_embeddings", name)
    op.create_check_constraint(
        "ck_embeddings_ready_has_vector", "product_embeddings",
        "(status = 'ready' AND embedding IS NOT NULL AND dimension IS NOT NULL"
        " AND dimension > 0) OR (status <> 'ready' AND embedding IS NULL)")
    op.create_unique_constraint(
        "uq_embedding_product_kind_model_source", "product_embeddings",
        ["product_id", "kind", "model_id", "model_version", "source_fingerprint"])
