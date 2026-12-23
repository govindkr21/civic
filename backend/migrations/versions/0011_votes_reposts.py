"""upvotes/downvotes and reposts on reports (they raise or lower a report's priority)

Revision ID: 0011
"""
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    create table if not exists report_votes (
        report_id uuid not null references reports(id) on delete cascade,
        user_id uuid not null references profiles(id) on delete cascade,
        value smallint not null check (value in (-1, 1)),
        created_at timestamptz not null default now(),
        primary key (report_id, user_id)
    );
    create index if not exists report_votes_user_idx on report_votes (user_id);

    create table if not exists report_reposts (
        report_id uuid not null references reports(id) on delete cascade,
        user_id uuid not null references profiles(id) on delete cascade,
        created_at timestamptz not null default now(),
        primary key (report_id, user_id)
    );
    create index if not exists report_reposts_user_idx on report_reposts (user_id, created_at desc);

    -- No policies: only the backend's own database connection can read or write them.
    alter table report_votes enable row level security;
    alter table report_reposts enable row level security;
    """)


def downgrade() -> None:
    op.execute("drop table if exists report_reposts; drop table if exists report_votes;")
