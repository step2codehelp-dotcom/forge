"""team limits: a daily Forge Cloud cost limit for each team's shared work, set in the admin console

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-11 12:00:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0011'
down_revision: str | None = '0010'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('teams', sa.Column('limit_cost_day', sa.Float(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('teams') as batch:
        batch.drop_column('limit_cost_day')
