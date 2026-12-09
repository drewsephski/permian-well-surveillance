"""Forward-only SQL migrations.

Each file in backend/migrations is applied once, in name order, inside a transaction, and
recorded in schema_migrations. Same idea as `prisma migrate deploy` or drizzle-kit, in ~30 lines.
"""

from __future__ import annotations

from pathlib import Path

from . import db

MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "migrations"


def pending(applied: set[str]) -> list[Path]:
    return [p for p in sorted(MIGRATIONS_DIR.glob("*.sql")) if p.name not in applied]


def migrate() -> list[str]:
    db.execute(
        """CREATE TABLE IF NOT EXISTS schema_migrations (
               name TEXT PRIMARY KEY,
               applied_at TIMESTAMPTZ NOT NULL DEFAULT now())"""
    )
    # Only one migrator at a time, even if two deploys overlap.
    db.execute("SELECT pg_advisory_lock(727001)")
    try:
        applied = {r["name"] for r in db.query("SELECT name FROM schema_migrations")}
        done = []
        for path in pending(applied):
            with db.transaction() as conn:
                conn.run(path.read_text())
                conn.run("INSERT INTO schema_migrations (name) VALUES (:n)", n=path.name)
            done.append(path.name)
        return done
    finally:
        db.execute("SELECT pg_advisory_unlock(727001)")


if __name__ == "__main__":
    print("applied:", migrate() or "nothing (up to date)")
