"""outbox retry backoff

Revision ID: 0005
"""
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("alter table outbox_events add column if not exists available_at timestamptz not null default now();")
    op.execute("drop index if exists outbox_pending_idx; create index outbox_pending_idx on outbox_events (available_at) where status = 'pending';")


def downgrade() -> None:
    op.execute("drop index if exists outbox_pending_idx; alter table outbox_events drop column if exists available_at;")
    op.execute("create index outbox_pending_idx on outbox_events (created_at) where status = 'pending';")
