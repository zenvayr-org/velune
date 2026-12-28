"""Order stock-reservation lifecycle + guest order ownership (Phase 3).

Revision ID: 0003_order_reservations
Revises: 0002_server_defaults

Stock policy: reserve on order creation (inventory.stock_reserved += qty),
consume on simulated payment success / COD confirmation (on_hand and
reserved both -= qty), release exactly once on expiry / failed payment /
eligible cancellation (reserved -= qty). reservation_status guards the
exactly-once transition. guest_token_hash lets a guest read/cancel their
own order with the same unguessable token that owned the cart.

Idempotent: 0001 builds tables from current metadata, so on a fresh
database these columns may already exist; on the Phase 2 Neon database
(at 0002) they are added here.
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0003_order_reservations"
down_revision = "0002_server_defaults"
branch_labels = None
depends_on = None

COLUMNS = [
    ("reservation_status", lambda: sa.Column(
        "reservation_status", sa.String(16), nullable=False, server_default="none")),
    ("reservation_expires_at", lambda: sa.Column(
        "reservation_expires_at", sa.DateTime(timezone=True), nullable=True)),
    ("cart_id", lambda: sa.Column(
        "cart_id", postgresql.UUID(as_uuid=True),
        sa.ForeignKey("carts.id", ondelete="SET NULL"), nullable=True)),
    ("guest_token_hash", lambda: sa.Column(
        "guest_token_hash", sa.String(128), nullable=True)),
]


def _existing() -> tuple[set, set, set]:
    inspector = sa.inspect(op.get_bind())
    columns = {c["name"] for c in inspector.get_columns("orders")}
    checks = {c["name"] for c in inspector.get_check_constraints("orders")}
    indexes = {i["name"] for i in inspector.get_indexes("orders")}
    return columns, checks, indexes


def upgrade() -> None:
    columns, checks, indexes = _existing()
    for name, make in COLUMNS:
        if name not in columns:
            op.add_column("orders", make())
    if "ck_orders_reservation_status" not in checks:
        op.create_check_constraint(
            "ck_orders_reservation_status", "orders",
            "reservation_status IN ('none','reserved','consumed','released','restocked')")
    if "ix_orders_reservation_expiry" not in indexes:
        op.create_index("ix_orders_reservation_expiry", "orders",
                        ["reservation_status", "reservation_expires_at"])


def downgrade() -> None:
    columns, checks, indexes = _existing()
    if "ix_orders_reservation_expiry" in indexes:
        op.drop_index("ix_orders_reservation_expiry", table_name="orders")
    if "ck_orders_reservation_status" in checks:
        op.drop_constraint("ck_orders_reservation_status", "orders", type_="check")
    for name, _ in reversed(COLUMNS):
        if name in columns:
            op.drop_column("orders", name)
