"""mcp servers: online MCP servers people connect for Agent mode's tools

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-15 10:00:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = '0014'
down_revision: str | None = '0013'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

JSONType = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def upgrade() -> None:
    op.create_table(
        'mcp_servers',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('name', sa.String(length=60), nullable=False),
        sa.Column('slug', sa.String(length=40), nullable=False),
        sa.Column('url', sa.Text(), nullable=False),
        sa.Column('ciphertext', sa.Text(), server_default='', nullable=False),
        sa.Column('last4', sa.String(length=4), server_default='', nullable=False),
        sa.Column('enabled', sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column('tools', JSONType, nullable=False),
        sa.Column('allowed', JSONType, nullable=False),
        sa.Column('checked_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_mcp_servers_user_id', 'mcp_servers', ['user_id'])


def downgrade() -> None:
    op.drop_index('ix_mcp_servers_user_id', table_name='mcp_servers')
    op.drop_table('mcp_servers')
