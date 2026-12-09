"""Run the whole pipeline locally against docker-compose Postgres.

    uv run python scripts/local_run.py            # migrate + seed/catch-up + summary
    uv run python scripts/local_run.py --force    # regenerate today's summary

Set ANTHROPIC_API_KEY to use Claude; otherwise the rules-based summary is written.
"""

import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.setdefault("DATABASE_URL", "postgresql://pws:pws@localhost:5433/pws")

from app.handlers.lambdas import ingest  # noqa: E402
from app.migrate import migrate  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument("--force", action="store_true", help="regenerate the summary")
args = parser.parse_args()

print("migrations applied:", migrate() or "none")
result = ingest({"trigger": "manual", "force_summary": args.force}, None)
print(json.dumps(result, indent=2, default=str))
