from sqlalchemy import text
from sqlalchemy.orm import Session


def discover(db: Session, report_id: str) -> list[dict]:
    """Registry-only lookup of VERIFIED authorities. No scraping, no unverified handles."""
    rows = db.execute(text("""
        select a.id, a.name, a.department, a.x_handle, a.source_url,
               ST_Distance(a.center, r.location) / 1000.0 as km
        from reports r join authority_registry a on a.verified
        where r.id = :r and a.x_handle is not null and a.center is not null
          and ST_DWithin(a.center, r.location, a.radius_km * 1000)
          and (cardinality(a.categories) = 0 or r.category = any(a.categories))
        order by km limit 3"""), {"r": report_id}).mappings().all()
    return [dict(x) for x in rows]


def tags_for(authorities: list[dict]) -> list[str]:
    return [f"@{a['x_handle'].lstrip('@')}" for a in authorities]
