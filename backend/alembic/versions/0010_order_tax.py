"""Order tax snapshot (Phase 7.4).

Revision ID: 0010_order_tax
Revises: 0009_cart_merged_into

Additive: orders.tax_minor (default 0 = no tax configured) and the
total-math check updated to include it. Idempotent: 0001 builds from
current metadata, so a fresh database already has the column.
"""
import sqlalchemy as sa
from alembic import op

revision = "0010_order_tax"
down_revision = "0009_cart_merged_into"
branch_labels = None
depends_on = None


def _columns(bind, table):
    return {c["name"] for c in sa.inspect(bind).get_columns(table)}


def upgrade() -> None:
    bind = op.get_bind()
    if "tax_minor" not in _columns(bind, "orders"):
        op.add_column("orders", sa.Column(
            "tax_minor", sa.Integer(), nullable=False, server_default="0"))
        op.drop_constraint("ck_orders_total_math", "orders", type_="check")
        op.drop_constraint("ck_orders_amounts_nonneg", "orders", type_="check")
        op.create_check_constraint(
            "ck_orders_amounts_nonneg", "orders",
            "subtotal_minor >= 0 AND discount_minor >= 0 AND "
            "shipping_minor >= 0 AND tax_minor >= 0 AND total_minor >= 0")
        op.create_check_constraint(
            "ck_orders_total_math", "orders",
            "total_minor = subtotal_minor - discount_minor + "
            "shipping_minor + tax_minor")


def downgrade() -> None:
    bind = op.get_bind()
    if "tax_minor" in _columns(bind, "orders"):
        op.drop_constraint("ck_orders_total_math", "orders", type_="check")
        op.drop_constraint("ck_orders_amounts_nonneg", "orders", type_="check")
        op.drop_column("orders", "tax_minor")
        op.create_check_constraint(
            "ck_orders_amounts_nonneg", "orders",
            "subtotal_minor >= 0 AND discount_minor >= 0 AND "
            "shipping_minor >= 0 AND total_minor >= 0")
        op.create_check_constraint(
            "ck_orders_total_math", "orders",
            "total_minor = subtotal_minor - discount_minor + shipping_minor")
