"""keep registration details for 180 days after account deletion (IT Rules 2021, rule 3(1)(h))

Revision ID: 0009
"""
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    create table retained_registrations (
        user_id uuid primary key,
        email text,
        display_name text,
        username text,
        registered_at timestamptz,
        deleted_at timestamptz not null default now()
    );
    -- No policies: only the backend's own database connection can read it.
    alter table retained_registrations enable row level security;
    """)


def downgrade() -> None:
    op.execute("drop table if exists retained_registrations")
