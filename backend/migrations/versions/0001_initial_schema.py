"""initial schema

Revision ID: 0001
"""
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

SQL = """
create extension if not exists postgis;

create table profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    public_id uuid unique not null default gen_random_uuid(),
    display_name text,
    avatar_url text,
    role text not null default 'citizen' check (role in ('citizen','reviewer','admin')),
    created_at timestamptz not null default now()
);

create sequence report_number_seq;

create table reports (
    id uuid primary key default gen_random_uuid(),
    report_number text unique not null
        default ('CV-' || extract(year from now())::int || '-' || lpad(nextval('report_number_seq')::text, 6, '0')),
    user_id uuid not null references profiles(id) on delete cascade,
    category text,
    description text,
    ai_caption text,
    edited_caption text,
    identity_mode text not null check (identity_mode in ('anonymous','public')),
    location geography(Point, 4326) not null,
    gps_accuracy_m real,
    captured_at timestamptz not null,
    server_received_at timestamptz not null default now(),
    status text not null default 'submitted',
    idempotency_key text unique,
    created_at timestamptz not null default now()
);
create index reports_location_gix on reports using gist (location);
create index reports_user_idx on reports (user_id);
create index reports_created_idx on reports (created_at desc);

create table report_media (
    id uuid primary key default gen_random_uuid(),
    report_id uuid not null references reports(id) on delete cascade,
    media_url text not null,
    media_type text not null,
    created_at timestamptz not null default now()
);

create table ai_verification_results (
    id uuid primary key default gen_random_uuid(),
    report_id uuid not null references reports(id) on delete cascade,
    civic_relevance text,
    evidence_quality text,
    severity text,
    duplicate_flag boolean not null default false,
    review_required boolean not null default false,
    analysis jsonb,
    created_at timestamptz not null default now()
);

create table publishing_preferences (
    id uuid primary key default gen_random_uuid(),
    report_id uuid unique not null references reports(id) on delete cascade,
    civic_feed boolean not null default true,
    personal_x boolean not null default false,
    official_x_requested boolean not null default false
);

create table official_publish_requests (
    id uuid primary key default gen_random_uuid(),
    report_id uuid not null references reports(id) on delete cascade,
    status text not null default 'requested',
    priority text not null default 'normal',
    review_reason text,
    created_at timestamptz not null default now()
);

create table official_review_history (
    id uuid primary key default gen_random_uuid(),
    request_id uuid not null references official_publish_requests(id) on delete cascade,
    reviewer_id uuid references profiles(id),
    action text not null,
    note text,
    created_at timestamptz not null default now()
);

create table outbox_events (
    id uuid primary key default gen_random_uuid(),
    event_type text not null,
    aggregate_id uuid not null,
    payload jsonb not null,
    status text not null default 'pending',
    attempts int not null default 0,
    created_at timestamptz not null default now()
);
create index outbox_pending_idx on outbox_events (created_at) where status = 'pending';

-- RLS on: the backend uses a privileged role; the mobile app (anon/authenticated) gets no direct table access.
alter table profiles enable row level security;
alter table reports enable row level security;
alter table report_media enable row level security;
alter table ai_verification_results enable row level security;
alter table publishing_preferences enable row level security;
alter table official_publish_requests enable row level security;
alter table official_review_history enable row level security;
alter table outbox_events enable row level security;

create policy "own profile" on profiles for select to authenticated using (id = auth.uid());
create policy "own reports" on reports for select to authenticated using (user_id = auth.uid());
"""


def upgrade() -> None:
    op.execute(SQL)


def downgrade() -> None:
    op.execute("""
    drop table if exists outbox_events, official_review_history, official_publish_requests,
      publishing_preferences, ai_verification_results, report_media, reports, profiles cascade;
    drop sequence if exists report_number_seq;
    """)
