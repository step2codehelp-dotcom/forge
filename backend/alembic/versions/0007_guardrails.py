"""guardrails: the log of what the guardrails stopped or hid (never what people wrote)

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-11 22:00:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0007'
down_revision: str | None = '0006'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        'guardrail_events',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=True),
        sa.Column('purpose', sa.String(length=8), nullable=False),
        sa.Column('rule', sa.String(length=24), nullable=False),
        sa.Column('action', sa.String(length=8), nullable=False),
        sa.Column('detail', sa.String(length=64), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_guardrail_events_created_at', 'guardrail_events', ['created_at'])


def downgrade() -> None:
    op.drop_index('ix_guardrail_events_created_at', table_name='guardrail_events')
    op.drop_table('guardrail_events')
