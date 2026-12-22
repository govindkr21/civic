"""allow deleting staff accounts: keep audit rows, null the actor

Revision ID: 0004
"""
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

FKS = [("moderation_actions", "actor_id"), ("official_review_history", "reviewer_id"), ("authority_registry", "verified_by")]


def upgrade() -> None:
    for t, col in FKS:
        op.execute(f"alter table {t} drop constraint if exists {t}_{col}_fkey;")
        op.execute(f"alter table {t} add constraint {t}_{col}_fkey foreign key ({col}) references profiles(id) on delete set null;")


def downgrade() -> None:
    for t, col in FKS:
        op.execute(f"alter table {t} drop constraint if exists {t}_{col}_fkey;")
        op.execute(f"alter table {t} add constraint {t}_{col}_fkey foreign key ({col}) references profiles(id);")
