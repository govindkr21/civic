"""create profile automatically for every new auth user

Revision ID: 0003
"""
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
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
    """)


def downgrade() -> None:
    op.execute("drop trigger if exists on_auth_user_created on auth.users; drop function if exists public.handle_new_user();")
