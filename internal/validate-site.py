#!/usr/bin/env python3
"""Check that every internal href/src in site/ resolves to a deployed file."""
import re
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent / "site"
# Routes served by the Pages worker (_worker.js), not by a file on disk.
ROUTES = {"logout", "login", "dashboard", "admin", "api/me", "api/password", "api/users"}
files = {str(p.relative_to(SITE)).replace("\\", "/") for p in SITE.rglob("*") if p.is_file()}
checked = 0
broken = []
for page in SITE.rglob("*.html"):
    text = page.read_text(encoding="utf-8", errors="replace")
    for raw in re.findall(r'(?:href|src)=["\']([^"\']+)', text):
        url = raw.split("#", 1)[0].split("?", 1)[0]
        if not url or url.startswith(("http:", "https:", "data:", "mailto:", "tel:", "//", "{{")):
            continue
        if url.startswith("/"):
            key = url.lstrip("/")
        else:
            key = str((page.parent / url).relative_to(SITE)).replace("\\", "/")
        if not key or key.endswith("/"):
            key += "index.html"
        checked += 1
        if key not in files and key not in ROUTES:
            broken.append((str(page.relative_to(SITE)), raw, key))
print(f"[check] {checked} internal references across {len(list(SITE.rglob('*.html')))} pages")
print(f"[check] {len(broken)} broken")
for item in broken[:60]:
    print("  ", item)
