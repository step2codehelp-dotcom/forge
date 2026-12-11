"""shares: view-only access to a chat or project for an email address

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-12 01:00:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0009'
down_revision: str | None = '0008'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        'shares',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('chat_id', sa.Uuid(), nullable=False),
        sa.Column('owner_id', sa.Uuid(), nullable=False),
        sa.Column('email', sa.String(length=320), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['chat_id'], ['chats.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['owner_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('chat_id', 'email', name='uq_shares_chat_email'),
    )
    op.create_index('ix_shares_chat_id', 'shares', ['chat_id'])
    op.create_index('ix_shares_email', 'shares', ['email'])


def downgrade() -> None:
    op.drop_index('ix_shares_email', table_name='shares')
    op.drop_index('ix_shares_chat_id', table_name='shares')
    op.drop_table('shares')
