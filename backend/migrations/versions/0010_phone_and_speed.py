"""profile phone number and indexes for the feed, map and nearby queries

Revision ID: 0010
"""
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    alter table profiles add column if not exists phone text;
    create index if not exists reports_location_gix on reports using gist (location);
    create index if not exists reports_status_created_idx on reports (status, created_at desc);
    create index if not exists reports_user_created_idx on reports (user_id, created_at desc);
    create index if not exists ai_results_report_idx on ai_verification_results (report_id, created_at desc);
    create index if not exists report_media_report_idx on report_media (report_id, created_at);
    create index if not exists comments_report_idx on comments (report_id);
    """)


def downgrade() -> None:
    op.execute("alter table profiles drop column if exists phone")
