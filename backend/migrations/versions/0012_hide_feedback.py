"""owner can hide a report; nearby-problem feedback (still there / solved)

Revision ID: 0012
"""
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    alter table reports add column if not exists hidden_by_owner boolean not null default false;

    create table if not exists report_feedback (
        report_id uuid not null references reports(id) on delete cascade,
        user_id uuid not null references profiles(id) on delete cascade,
        value text not null check (value in ('still_there', 'solved')),
        created_at timestamptz not null default now(),
        primary key (report_id, user_id)
    );
    create index if not exists report_feedback_user_idx on report_feedback (user_id);

    -- No policies: only the backend's own database connection can read or write it.
    alter table report_feedback enable row level security;
    """)


def downgrade() -> None:
    op.execute("drop table if exists report_feedback; alter table reports drop column if exists hidden_by_owner;")
