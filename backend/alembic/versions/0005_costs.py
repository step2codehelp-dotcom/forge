"""estimated Forge Cloud cost: a price per model and a daily cost limit per person

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-11 18:00:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0005'
down_revision: str | None = '0004'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # US dollars per million tokens; empty = the default price in the admin's settings.
    with op.batch_alter_table('platform_models') as t:
        t.add_column(sa.Column('price_in', sa.Float(), nullable=True))
        t.add_column(sa.Column('price_out', sa.Float(), nullable=True))
    # US dollars a day; empty = the default for everyone.
    with op.batch_alter_table('users') as t:
        t.add_column(sa.Column('limit_cost_day', sa.Float(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('users') as t:
        t.drop_column('limit_cost_day')
    with op.batch_alter_table('platform_models') as t:
        t.drop_column('price_out')
        t.drop_column('price_in')
