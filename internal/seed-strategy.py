#!/usr/bin/env python3
"""Seed the strategy tables into D1.

Sources (repo is the source of truth):
  internal/december-plan.json   -> strategy_days   (31 daily rows)
  internal/2027-strategy.json   -> strategy_months (12 monthly rows)

Upserts by natural key (day_date / month): content fields refresh from the
JSON while status is preserved — re-seeding never un-ticks completed days or
un-approves months.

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


def seed_days() -> tuple[list[str], dict[str, float]]:
    plan = json.loads((ROOT / "internal" / "december-plan.json").read_text(encoding="utf-8"))
    if len(plan) != 31:
        raise SystemExit(f"ERROR: december-plan.json must have 31 days, got {len(plan)}")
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
    totals = {
        "budget": sum(float(d["budget"]) for d in plan),
        "revenue": sum(float(d["revenue"]) for d in plan),
    }
    return statements, totals


def seed_months() -> tuple[list[str], dict[str, float]]:
    plan = json.loads((ROOT / "internal" / "2027-strategy.json").read_text(encoding="utf-8"))
    if len(plan) != 12:
        raise SystemExit(f"ERROR: 2027-strategy.json must have 12 months, got {len(plan)}")
    statements = []
    for month in plan:
        activities = "\n".join(month.get("activities", []))
        statements.append(
            "INSERT INTO strategy_months\n"
            "  (month, theme, summary, budget_ghs, revenue_target_ghs,\n"
            "   cashflow_start, cashflow_end, key_activities)\n"
            f"VALUES ({q(month['month'])}, {q(month['theme'])}, {q(month['summary'])}, "
            f"{float(month['budget'])}, {float(month['revenue'])}, "
            f"{q(month.get('cashflow_start'))}, {q(month.get('cashflow_end'))}, "
            f"{q(activities)})\n"
            "ON CONFLICT(month) DO UPDATE SET\n"
            "  theme = excluded.theme, summary = excluded.summary,\n"
            "  budget_ghs = excluded.budget_ghs, revenue_target_ghs = excluded.revenue_target_ghs,\n"
            "  cashflow_start = excluded.cashflow_start, cashflow_end = excluded.cashflow_end,\n"
            "  key_activities = excluded.key_activities;"
        )
    totals = {
        "budget": sum(float(m["budget"]) for m in plan),
        "revenue": sum(float(m["revenue"]) for m in plan),
    }
    return statements, totals


def main() -> int:
    day_sql, day_totals = seed_days()
    month_sql, month_totals = seed_months()

    out = ROOT / "internal" / "seed-strategy.sql"
    out.write_text("\n".join(day_sql + month_sql) + "\n", encoding="utf-8")

    print(f"{len(day_sql)} days + {len(month_sql)} months -> {out}")
    print(f"  December 2026   budget GHS {day_totals['budget']:>9,.0f}   revenue GHS {day_totals['revenue']:>10,.0f}")
    print(f"  Year 2027       budget GHS {month_totals['budget']:>9,.0f}   revenue GHS {month_totals['revenue']:>10,.0f}")
    print()
    print("Run:")
    print("  wrangler d1 execute dscons-db --remote --file internal/seed-strategy.sql")
    return 0


if __name__ == "__main__":
    sys.exit(main())
