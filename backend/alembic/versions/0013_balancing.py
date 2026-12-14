"""balancing: more keys per Forge Cloud provider, per-key limits, and limits shared by every server copy

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-14 12:00:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0013'
down_revision: str | None = '0012'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('platform_models', sa.Column('rpm', sa.Integer(), nullable=True))
    op.add_column('platform_models', sa.Column('rpd', sa.Integer(), nullable=True))
    op.create_table(
        'platform_extra_keys',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('provider', sa.String(length=64), nullable=False),
        sa.Column('ciphertext', sa.Text(), nullable=False),
        sa.Column('last4', sa.String(length=4), server_default='', nullable=False),
        sa.Column('status', sa.String(length=16), server_default='untested', nullable=False),
        sa.Column('status_detail', sa.String(length=300), server_default='', nullable=False),
        sa.Column('checked_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_platform_extra_keys_provider', 'platform_extra_keys', ['provider'])
    op.create_table(
        'ai_starts',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('kind', sa.String(length=300), nullable=False),
        sa.Column('at', sa.Float(), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_ai_starts_kind_at', 'ai_starts', ['kind', 'at'])
    op.create_table(
        'ai_line',
        sa.Column('ticket', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.Float(), nullable=False),
        sa.Column('seen_at', sa.Float(), nullable=False),
        sa.PrimaryKeyConstraint('ticket'),
    )
    op.create_index('ix_ai_line_created_at', 'ai_line', ['created_at'])
    op.create_table(
        'ai_streams',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('instance', sa.String(length=80), nullable=False),
        sa.Column('started_at', sa.Float(), nullable=False),
        sa.Column('seen_at', sa.Float(), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_ai_streams_user_id', 'ai_streams', ['user_id'])
    op.create_index('ix_ai_streams_instance', 'ai_streams', ['instance'])
    op.create_table(
        'ai_rests',
        sa.Column('key', sa.String(length=300), nullable=False),
        sa.Column('until', sa.Float(), nullable=False, server_default='0'),
        sa.Column('code', sa.String(length=32), nullable=False, server_default=''),
        sa.Column('strikes', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('last_at', sa.Float(), nullable=False, server_default='0'),
        sa.PrimaryKeyConstraint('key'),
    )
    op.create_table(
        'rate_hits',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('key', sa.String(length=400), nullable=False),
        sa.Column('at', sa.Float(), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_rate_hits_key_at', 'rate_hits', ['key', 'at'])


def downgrade() -> None:
    op.drop_index('ix_rate_hits_key_at', table_name='rate_hits')
    op.drop_table('rate_hits')
    op.drop_table('ai_rests')
    op.drop_index('ix_ai_streams_instance', table_name='ai_streams')
    op.drop_index('ix_ai_streams_user_id', table_name='ai_streams')
    op.drop_table('ai_streams')
    op.drop_index('ix_ai_line_created_at', table_name='ai_line')
    op.drop_table('ai_line')
    op.drop_index('ix_ai_starts_kind_at', table_name='ai_starts')
    op.drop_table('ai_starts')
    op.drop_index('ix_platform_extra_keys_provider', table_name='platform_extra_keys')
    op.drop_table('platform_extra_keys')
    op.drop_column('platform_models', 'rpd')
    op.drop_column('platform_models', 'rpm')
