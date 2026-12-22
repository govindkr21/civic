"""usernames

Revision ID: 0006
"""
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    alter table profiles add column if not exists username text;
    alter table profiles drop constraint if exists profiles_username_format;
    alter table profiles add constraint profiles_username_format check (username is null or username ~ '^[a-z0-9_.]{3,20}$');
    create unique index if not exists profiles_username_uq on profiles (lower(username));

    create or replace function public.handle_new_user() returns trigger
    language plpgsql security definer set search_path = public as $$
    begin
      insert into public.profiles (id, display_name, username)
      values (new.id,
              coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), nullif(split_part(coalesce(new.email, ''), '@', 1), '')),
              nullif(lower(new.raw_user_meta_data->>'username'), ''))
      on conflict (id) do nothing;
      return new;
    end $$;
    """)


def downgrade() -> None:
    op.execute("drop index if exists profiles_username_uq; alter table profiles drop constraint if exists profiles_username_format; alter table profiles drop column if exists username;")
