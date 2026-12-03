#!/usr/bin/env python3
"""Seed the December daily plan into D1 from internal/december-plan.json.

Upserts by day_date: content fields (task, owner, category, budget, revenue,
cashflow, sort) refresh from the JSON, while status (planned/done/skipped) is
preserved — re-seeding never un-ticks days people have completed.

Usage:
  python internal/seed-strategy.py                 # writes internal/seed-strategy.sql
  wrangler d1 execute dscons-db --remote --file internal/seed-strategy.sql
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def q(value: object) -> str:
    if value is None:
        return "NULL"
    return "'" + str(value).replace("'", "''") + "'"


def main() -> int:
    plan = json.loads((ROOT / "internal" / "december-plan.json").read_text(encoding="utf-8"))
    if len(plan) != 31:
        print(f"ERROR: expected 31 days, got {len(plan)}", file=sys.stderr)
        return 1

    statements = []
    for i, day in enumerate(plan):
        cash = q(day["cashflow_date"]) if day.get("cashflow_date") else "NULL"
        statements.append(
            "INSERT INTO strategy_days\n"
            "  (day_date, task, owner, category, budget_ghs, revenue_ghs, cashflow_date, sort_order)\n"
            f"VALUES ({q(day['date'])}, {q(day['task'])}, {q(day.get('owner', ''))}, "
            f"{q(day['category'])}, {float(day['budget'])}, {float(day['revenue'])}, "
            f"{cash}, {i})\n"
            "ON CONFLICT(day_date) DO UPDATE SET\n"
            "  task = excluded.task, owner = excluded.owner, category = excluded.category,\n"
            "  budget_ghs = excluded.budget_ghs, revenue_ghs = excluded.revenue_ghs,\n"
            "  cashflow_date = excluded.cashflow_date, sort_order = excluded.sort_order;"
        )

    out = ROOT / "internal" / "seed-strategy.sql"
    out.write_text("\n".join(statements) + "\n", encoding="utf-8")

    budget = sum(float(d["budget"]) for d in plan)
    revenue = sum(float(d["revenue"]) for d in plan)
    print(f"{len(plan)} days -> {out}")
    print(f"  budget total   GHS {budget:,.0f}")
    print(f"  revenue total  GHS {revenue:,.0f}")
    print(f"  net            GHS {revenue - budget:,.0f}")
    print()
    print("Run:")
    print("  wrangler d1 execute dscons-db --remote --file internal/seed-strategy.sql")
    return 0


if __name__ == "__main__":
    sys.exit(main())
