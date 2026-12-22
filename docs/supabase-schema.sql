-- Civic Vigilance: complete schema. Paste into Supabase > SQL Editor > Run.
-- ONLY for a fresh project: your current project already has all of this.

-- ===== Part 1: core tables =====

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

-- ===== Part 2: publishing, review, notifications =====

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

-- ===== Part 3: auto-create profile for new users =====

    create or replace function public.handle_new_user() returns trigger
    language plpgsql security definer set search_path = public as $$
    begin
      insert into public.profiles (id, display_name)
      values (new.id, nullif(split_part(coalesce(new.email, ''), '@', 1), ''))
      on conflict (id) do nothing;
      return new;
    end $$;
    drop trigger if exists on_auth_user_created on auth.users;
    create trigger on_auth_user_created after insert on auth.users
      for each row execute function public.handle_new_user();
    insert into public.profiles (id, display_name)
      select id, nullif(split_part(coalesce(email, ''), '@', 1), '') from auth.users on conflict (id) do nothing;
    


-- ===== Part 3b: allow deleting staff accounts (keep audit rows, null the actor) =====
alter table moderation_actions drop constraint if exists moderation_actions_actor_id_fkey;
alter table moderation_actions add constraint moderation_actions_actor_id_fkey foreign key (actor_id) references profiles(id) on delete set null;
alter table official_review_history drop constraint if exists official_review_history_reviewer_id_fkey;
alter table official_review_history add constraint official_review_history_reviewer_id_fkey foreign key (reviewer_id) references profiles(id) on delete set null;
alter table authority_registry drop constraint if exists authority_registry_verified_by_fkey;
alter table authority_registry add constraint authority_registry_verified_by_fkey foreign key (verified_by) references profiles(id) on delete set null;

-- ===== Part 4: make yourself admin (register in the app FIRST, then run this) =====
-- update profiles set role = 'admin' where id = (select id from auth.users where email = 'you@example.com');
