"""security hardening: lock alembic_version, do not block deletes on duplicate_of

Revision ID: 0007
"""
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # alembic_version sits in the public schema, so the publishable key could read and change it.
    op.execute("alter table alembic_version enable row level security")
    op.execute("alter table reports drop constraint if exists reports_duplicate_of_fkey")
    op.execute("alter table reports add constraint reports_duplicate_of_fkey foreign key (duplicate_of) references reports(id) on delete set null")


def downgrade() -> None:
    op.execute("alter table reports drop constraint if exists reports_duplicate_of_fkey")
    op.execute("alter table reports add constraint reports_duplicate_of_fkey foreign key (duplicate_of) references reports(id)")
    op.execute("alter table alembic_version disable row level security")
