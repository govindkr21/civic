"""publishing, review, notifications, social tables

Revision ID: 0002
"""
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

SQL = """
alter table reports add column if not exists ai_status text not null default 'queued';
alter table reports add column if not exists duplicate_of uuid references reports(id);
alter table ai_verification_results add column if not exists provider text;
alter table ai_verification_results add column if not exists suggested_tags text[];

create table social_accounts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references profiles(id) on delete cascade,
    provider text not null default 'x',
    external_user_id text,
    handle text,
    access_token_enc text not null,
    refresh_token_enc text,
    expires_at timestamptz,
    created_at timestamptz not null default now(),
    unique (user_id, provider)
);

create table oauth_states (
    state text primary key,
    user_id uuid not null references profiles(id) on delete cascade,
    code_verifier text not null,
    created_at timestamptz not null default now()
);

create table social_publish_jobs (
    id uuid primary key default gen_random_uuid(),
    report_id uuid not null references reports(id) on delete cascade,
    channel text not null check (channel in ('personal_x','official_x')),
    user_id uuid references profiles(id) on delete set null,
    request_id uuid references official_publish_requests(id) on delete set null,
    text text not null,
    status text not null default 'pending'
        check (status in ('pending','processing','published','failed','uncertain','cancelled')),
    attempts int not null default 0,
    last_error text,
    external_post_id text,
    external_url text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (report_id, channel)
);

create table social_posts (
    id uuid primary key default gen_random_uuid(),
    job_id uuid references social_publish_jobs(id) on delete cascade,
    report_id uuid not null references reports(id) on delete cascade,
    provider text not null default 'x',
    external_post_id text not null,
    url text,
    created_at timestamptz not null default now()
);

create table authority_registry (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    department text,
    categories text[] not null default '{}',
    center geography(Point, 4326),
    radius_km real not null default 25,
    x_handle text,
    source_url text,
    verified boolean not null default false,
    verified_by uuid references profiles(id),
    verified_at timestamptz,
    created_at timestamptz not null default now()
);
create index authority_center_gix on authority_registry using gist (center);

create table authority_sources (
    id uuid primary key default gen_random_uuid(),
    authority_id uuid not null references authority_registry(id) on delete cascade,
    url text not null,
    note text,
    created_at timestamptz not null default now()
);

create table report_locations (
    report_id uuid primary key references reports(id) on delete cascade,
    city text, district text, ward text, state text
);

create table report_updates (
    id uuid primary key default gen_random_uuid(),
    report_id uuid not null references reports(id) on delete cascade,
    kind text not null,
    message text not null,
    is_official boolean not null default false,
    created_at timestamptz not null default now()
);
create index report_updates_report_idx on report_updates (report_id, created_at);

create table comments (
    id uuid primary key default gen_random_uuid(),
    report_id uuid not null references reports(id) on delete cascade,
    user_id uuid not null references profiles(id) on delete cascade,
    body text not null check (char_length(body) between 1 and 1000),
    created_at timestamptz not null default now()
);
create index comments_report_idx on comments (report_id, created_at);

create table saved_reports (
    user_id uuid not null references profiles(id) on delete cascade,
    report_id uuid not null references reports(id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (user_id, report_id)
);

create table device_tokens (
    token text primary key,
    user_id uuid not null references profiles(id) on delete cascade,
    platform text not null default 'android',
    created_at timestamptz not null default now()
);

create table notifications (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references profiles(id) on delete cascade,
    kind text not null,
    title text not null,
    body text,
    report_id uuid references reports(id) on delete cascade,
    read boolean not null default false,
    created_at timestamptz not null default now()
);
create index notifications_user_idx on notifications (user_id, created_at desc);

create table moderation_actions (
    id uuid primary key default gen_random_uuid(),
    actor_id uuid references profiles(id),
    action text not null,
    target_type text not null,
    target_id uuid,
    detail jsonb,
    created_at timestamptz not null default now()
);

create table idempotency_keys (
    key text primary key,
    created_at timestamptz not null default now()
);

alter table social_accounts enable row level security;
alter table oauth_states enable row level security;
alter table social_publish_jobs enable row level security;
alter table social_posts enable row level security;
alter table authority_registry enable row level security;
alter table authority_sources enable row level security;
alter table report_locations enable row level security;
alter table report_updates enable row level security;
alter table comments enable row level security;
alter table saved_reports enable row level security;
alter table device_tokens enable row level security;
alter table notifications enable row level security;
alter table moderation_actions enable row level security;
alter table idempotency_keys enable row level security;

create policy "own notifications" on notifications for select to authenticated using (user_id = auth.uid());
"""


def upgrade() -> None:
    op.execute(SQL)


def downgrade() -> None:
    op.execute("""drop table if exists idempotency_keys, moderation_actions, notifications, device_tokens,
      saved_reports, comments, report_updates, report_locations, authority_sources, authority_registry,
      social_posts, social_publish_jobs, oauth_states, social_accounts cascade;""")
