"""user-generated content reporting and blocking, suspension, notification preferences

Revision ID: 0008
"""
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    alter table profiles add column if not exists suspended boolean not null default false;
    alter table profiles add column if not exists notify_status boolean not null default true;
    alter table profiles add column if not exists notify_official boolean not null default true;
    alter table comments add column if not exists hidden boolean not null default false;

    create table content_flags (
        id uuid primary key default gen_random_uuid(),
        reporter_id uuid not null references profiles(id) on delete cascade,
        report_id uuid not null references reports(id) on delete cascade,
        comment_id uuid references comments(id) on delete cascade,
        reason text not null,
        details text,
        status text not null default 'open' check (status in ('open','removed','dismissed')),
        created_at timestamptz not null default now(),
        unique nulls not distinct (reporter_id, report_id, comment_id)
    );
    create index content_flags_open_idx on content_flags (created_at) where status = 'open';

    create table blocked_users (
        blocker_id uuid not null references profiles(id) on delete cascade,
        blocked_id uuid not null references profiles(id) on delete cascade,
        created_at timestamptz not null default now(),
        primary key (blocker_id, blocked_id)
    );

    alter table content_flags enable row level security;
    alter table blocked_users enable row level security;
    """)


def downgrade() -> None:
    op.execute("""
    drop table if exists content_flags, blocked_users;
    alter table comments drop column if exists hidden;
    alter table profiles drop column if exists suspended, drop column if exists notify_status, drop column if exists notify_official;
    """)
