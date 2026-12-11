"""long documents count as one prompt: usage rows carry the document id, and later parts are marked

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-11 20:00:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0006'
down_revision: str | None = '0005'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # A later part of one long document: its tokens and cost count, but not as a prompt.
    with op.batch_alter_table('usage') as t:
        t.add_column(sa.Column('doc_id', sa.Uuid(), nullable=True))
        t.add_column(sa.Column('extra_part', sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    with op.batch_alter_table('usage') as t:
        t.drop_column('extra_part')
        t.drop_column('doc_id')
