#!/usr/bin/env python3
"""One-time seeding of the super-admin account into D1.

Usage:
  python internal/seed-super-admin.py --email admin@gabochie.com --name "Gideon Abochie"

Generates a strong temporary password, computes the same PBKDF2-SHA256
(100k iterations, 16-byte salt, 32-byte key, hex output) that the worker
verifies, and prints a ready-to-run `wrangler d1 execute` command.
must_change=1 so the account must pick its own password at first login.
"""
from __future__ import annotations

import argparse
import hashlib
import secrets
import string
import sys
from pathlib import Path

ITERATIONS = 100_000
ROOT = Path(__file__).resolve().parent.parent


def gen_password() -> str:
    words = [
        "amber", "cobalt", "harbor", "lantern", "meadow", "quartz",
        "summit", "timber", "vellum", "zephyr", "granite", "indigo",
    ]
    return (
        f"{secrets.choice(words)}-{secrets.choice(words)}"
        f"-{secrets.randbelow(9000) + 1000}-DS"
    )


def hash_password(password: str, salt_hex: str) -> str:
    return hashlib.pbkdf2_hmac(
        "sha256", password.encode(), bytes.fromhex(salt_hex), ITERATIONS
    ).hex()


def sql_quote(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--email", required=True)
    ap.add_argument("--name", required=True)
    ap.add_argument("--role", default="super_admin", choices=["super_admin", "staff_admin", "user"])
    args = ap.parse_args()

    password = gen_password()
    salt = secrets.token_hex(16)
    digest = hash_password(password, salt)

    sql = (
        "INSERT INTO users (email, display_name, role, password_hash, password_salt, must_change)\n"
        f"VALUES ({sql_quote(args.email.lower())}, {sql_quote(args.name)}, {sql_quote(args.role)},\n"
        f"        {sql_quote(digest)}, {sql_quote(salt)}, 1)\n"
        "ON CONFLICT(email) DO NOTHING;"
    )
    sql_path = ROOT / "internal" / "seed-super-admin.sql"
    sql_path.write_text(sql + "\n", encoding="utf-8")

    print(f"email:    {args.email.lower()}")
    print(f"password: {password}")
    print(f"role:     {args.role}  (must_change=1 -> forced to set own password at first login)")
    print()
    print(f"SQL written to {sql_path}")
    print("Run:")
    print("  wrangler d1 execute dscons-db --remote --file internal/seed-super-admin.sql")
    print()
    print("IMPORTANT: this password is shown once. Deliver it over a safe channel.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
