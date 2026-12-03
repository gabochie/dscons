#!/usr/bin/env python3
"""
Build the deploy-ready workspace at ./site from the working folders.

Run:  python internal/build-site.py

Rules:
  - Source work stays in client/, internal/, assets/, dsconspdf/.
  - Everything under site/ is generated and safe to delete/rebuild.
  - Font paths are normalized to /assets/fonts/ so every document renders
    identically on Cloudflare Pages.
"""
from __future__ import annotations

import datetime as dt
import re
import shutil
from pathlib import Path

import markdown

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
FONT_FILES = [
    "PlayfairDisplay.ttf",
    "PlayfairDisplay-Italic.ttf",
    "Marcellus-Regular.ttf",
]

FONT_RX = re.compile(
    r"url\(\s*(?:\"|')?[^)\"']*?"
    r"(PlayfairDisplay(?:-Italic)?|Marcellus-Regular)\.ttf"
    r"(?:\"|')?\s*\)",
    re.IGNORECASE,
)

BRAND_RX = [
    # Canonical identity rules applied to every deployed page. Source files are
    # corrected too; these are a safety net for future regenerations.
    ("Gideon B. Abochie, Gabochie Marketing / Gabochie Corp",
     "Gideon B. Abochie, Founder, Gabochie Design · Gabochie Marketing"),
    ("Gideon B. Abochie, Gabochie Design",
     "Gideon B. Abochie, Founder, Gabochie Design · Gabochie Marketing"),
    ("BArch (KNUST) Architect · Founder, Gabochie Marketing · Principal, Gabochie Design / Gabochie Corp (Built-Environment Intelligence)",
     "Founder, Gabochie Design · Gabochie Marketing · mkt.gabochie.com"),
    ("A KNUST-trained architect who understands", "A built-environment professional who understands"),
    ("As a building-sector professional (BArch, Architecture, KNUST),",
     "Having worked alongside architects, quantity surveyors and corporate clients,"),
    ("As Principal of Gabochie Design / Gabochie Corp", "As Founder of Gabochie Design"),
    ("Gideon B. Abochie — Gabochie Marketing / Gabochie Corp",
     "Gideon B. Abochie — Founder, Gabochie Design · Gabochie Marketing · mkt.gabochie.com"),
    ("Gideon B. Abochie (Gabochie Marketing / Gabochie Corp)",
     "Gideon B. Abochie (Founder, Gabochie Design · Gabochie Marketing)"),
    ("Prepared by Gideon B. Abochie  ·  Gabochie Marketing",
     "Prepared by Gideon B. Abochie  ·  Founder, Gabochie Design · Gabochie Marketing  ·  mkt.gabochie.com"),
    ("Prepared by Gideon B. Abochie · Gabochie Marketing ·",
     "Prepared by Gideon B. Abochie · Founder, Gabochie Design · Gabochie Marketing ·"),
    ("Prepared by Gideon B. Abochie, Founder, Gabochie Design ·",
     "Prepared by Gideon B. Abochie, Founder, Gabochie Design · Gabochie Marketing ·"),
    ("Gideon B. Abochie — Founder, Gabochie Design · design.gabochie.com",
     "Gideon B. Abochie — Founder, Gabochie Design · Gabochie Marketing · mkt.gabochie.com"),
    ("Gideon B. Abochie — Gabochie Marketing",
     "Gideon B. Abochie — Founder, Gabochie Design · Gabochie Marketing"),
    ("Principal, Gabochie Design", "Founder, Gabochie Design"),
    ("Title: Principal, Gabochie Marketing", "Title: Founder, Gabochie Design · Gabochie Marketing"),
    ("Principal, Gabochie Marketing", "Founder, Gabochie Design · Gabochie Marketing"),
    ("Founder · Gabochie Design", "Founder, Gabochie Design · Gabochie Marketing"),
    ("Gabochie Marketing / Gabochie Corp", "Gabochie Marketing"),
    ("Gabochie Corp platform", "Gabochie Marketing platform"),
    ("Gabochie Corp", "Gabochie Marketing"),
    ("design.gabochie.com", "mkt.gabochie.com"),
    (r"\u00b7", "·"),
    (r"\u2014", "—"),
]

WRAPPER = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} · DS Construction Workspace</title>
<style>
  @font-face {{ font-family:"Playfair"; src:url(/assets/fonts/PlayfairDisplay.ttf); }}
  @font-face {{ font-family:"Playfair"; font-style:italic; src:url(/assets/fonts/PlayfairDisplay-Italic.ttf); }}
  @font-face {{ font-family:"Marcellus"; src:url(/assets/fonts/Marcellus-Regular.ttf); }}
  :root {{ --ink:#11161c; --paper:#faf8f2; --ivory:#f4efe2; --gold:#dca62c; --gold2:#b78b2a; --sand:#6a6354; --line:#e5dfd1; }}
  * {{ box-sizing:border-box; }}
  body {{ margin:0; background:#eeeadf; color:#2b3138; font-family:"Segoe UI",Arial,sans-serif; font-size:15px; line-height:1.7; }}
  .topbar {{ background:var(--ink); color:var(--ivory); padding:14px 5vw; display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap; }}
  .topbar a {{ color:var(--gold); text-decoration:none; font-size:12px; letter-spacing:.08em; }}
  .topbar b {{ font-family:"Playfair",serif; letter-spacing:.14em; font-size:14px; }}
  .topbar small {{ display:block; color:#8b9299; font-size:9px; letter-spacing:.2em; text-transform:uppercase; }}
  .sheet {{ max-width:960px; margin:32px auto 64px; background:#fff; border:1px solid var(--line); box-shadow:0 10px 40px rgba(17,22,28,.06); padding:clamp(28px,6vw,72px); }}
  .eyebrow {{ font-size:10px; letter-spacing:.3em; text-transform:uppercase; color:var(--gold2); margin-bottom:12px; }}
  h1 {{ font-family:"Playfair",serif; font-size:clamp(28px,4vw,46px); line-height:1.12; margin:0 0 10px; color:var(--ink); }}
  h2 {{ font-family:"Marcellus",serif; font-size:25px; font-weight:400; margin:34px 0 10px; color:var(--ink); border-bottom:1px solid var(--line); padding-bottom:8px; }}
  h3 {{ font-family:"Marcellus",serif; font-size:19px; font-weight:400; margin:24px 0 8px; color:var(--ink); }}
  h4 {{ font-size:15px; margin:18px 0 6px; color:var(--ink); }}
  p, li {{ color:#3e464e; }}
  a {{ color:var(--gold2); }}
  ul, ol {{ padding-left:22px; margin:10px 0 16px; }}
  li {{ margin:5px 0; }}
  table {{ width:100%; border-collapse:collapse; margin:18px 0; font-size:14px; }}
  th {{ background:var(--ink); color:var(--ivory); font-family:"Marcellus",serif; font-weight:400; text-align:left; padding:9px 11px; border:1px solid var(--ink); }}
  td {{ padding:9px 11px; border:1px solid var(--line); vertical-align:top; }}
  tr:nth-child(even) td {{ background:#faf8f2; }}
  blockquote {{ margin:18px 0; padding:12px 18px; border-left:3px solid var(--gold); background:#f7f0dc; color:#6a5a34; }}
  code {{ background:#f3eee2; padding:2px 5px; font-size:.92em; }}
  pre {{ background:var(--ink); color:var(--ivory); padding:16px; overflow:auto; }}
  pre code {{ background:none; color:inherit; padding:0; }}
  hr {{ border:0; border-top:1px solid var(--line); margin:28px 0; }}
  .meta {{ color:var(--sand); font-size:13px; margin-bottom:26px; }}
  .back {{ position:fixed; left:14px; bottom:14px; z-index:50; background:var(--ink); color:var(--gold); border:1px solid var(--gold2); border-radius:999px; padding:7px 13px; font-size:11px; letter-spacing:.1em; text-decoration:none; box-shadow:0 4px 14px rgba(0,0,0,.18); }}
  .back:hover {{ background:#2a3440; }}
  footer {{ text-align:center; color:#8b9299; font-size:11px; margin-top:40px; padding-top:18px; border-top:1px solid var(--line); }}
  @media print {{
    body {{ background:#fff; }}
    .topbar,.back {{ display:none; }}
    .sheet {{ margin:0; border:0; box-shadow:none; padding:0; max-width:none; }}
    * {{ -webkit-print-color-adjust:exact; print-color-adjust:exact; }}
  }}
</style>
</head>
<body>
<div class="topbar"><span><b>DS CONSTRUCTION</b><small>Engagement workspace · {eyebrow}</small></span><a href="/">← Workspace home</a></div>
<article class="sheet">
  <div class="eyebrow">{eyebrow}</div>
  {body}
  <footer>DS Construction · Confidential · Prepared by Gideon B. Abochie, Founder, Gabochie Design · Gabochie Marketing · mkt.gabochie.com · {stamp}</footer>
</article>
<a class="back" href="/">← Workspace</a>
</body>
</html>
"""

NAV_PILL = ('<a class="ds-back" href="/dashboard/" title="Back to your dashboard" '
            'style="position:fixed;left:12px;bottom:12px;z-index:9999;background:#11161c;'
            'color:#dca62c;border:1px solid #b78b2a;border-radius:999px;padding:7px 13px;'
            'font:600 11px/1.2 Segoe UI,Arial,sans-serif;letter-spacing:.08em;'
            'text-decoration:none;box-shadow:0 4px 14px rgba(0,0,0,.2)">← Dashboard</a>')


def log(msg: str) -> None:
    print(f"[site] {msg}")


def reset() -> None:
    if SITE.exists():
        shutil.rmtree(SITE)
    for p in [
        SITE / "assets/fonts",
        SITE / "assets/images",
        SITE / "presentation",
        SITE / "documents/client",
        SITE / "documents/internal",
        SITE / "documents/heritage-photos",
        SITE / "tools/cash-sprint",
        SITE / "source/dsconspdf",
        SITE / "workspace",
        SITE / "login",
        SITE / "dashboard",
        SITE / "admin/users",
    ]:
        p.mkdir(parents=True, exist_ok=True)
    log("created clean site/ tree")


def normalize_fonts(text: str) -> str:
    return FONT_RX.sub(lambda m: f'url(/assets/fonts/{m.group(1)}.ttf)', text)


def sanitize_brand(text: str) -> str:
    for old, new in BRAND_RX:
        text = text.replace(old, new)
    return text


def add_nav(text: str) -> str:
    if "</body>" in text.lower() and "ds-back" not in text:
        return re.sub(r"</body>", NAV_PILL + "\n</body>", text, flags=re.IGNORECASE)
    return text


def copy_fonts() -> None:
    src = ROOT / "internal/fonts"
    for name in FONT_FILES:
        shutil.copy2(src / name, SITE / "assets/fonts" / name)
    log("fonts -> assets/fonts")


def copy_assets() -> None:
    src = ROOT / "assets"
    dst = SITE / "assets/images"
    for p in src.iterdir():
        if p.is_file():
            shutil.copy2(p, dst / p.name)
    for sub in ["new vision illustrations", "organisations logos"]:
        target = dst / sub
        target.mkdir(parents=True, exist_ok=True)
        for p in (src / sub).iterdir():
            if p.is_file():
                shutil.copy2(p, target / p.name)
    log("logos + illustrations -> assets/images")


def html_doc(src: Path, dst: Path, *, client: bool = False) -> None:
    text = src.read_text(encoding="utf-8", errors="replace")
    text = normalize_fonts(text)
    text = sanitize_brand(text)
    text = add_nav(text)
    dst.write_text(text, encoding="utf-8")


def copy_html() -> None:
    mapping = {
        "client/00-simple-decision-guide-elite.html": "documents/client/00-simple-decision-guide-elite.html",
        "client/01-winning-offer-proposal.html": "documents/client/01-winning-offer-proposal.html",
        "client/02-audit-summary-giveaway.html": "documents/client/02-audit-summary-giveaway.html",
        "client/03-30-day-non-negotiable-foundations.html": "documents/client/03-30-day-non-negotiable-foundations.html",
        "client/04-option-d-private-pipeline-agreement.html": "documents/client/04-option-d-private-pipeline-agreement.html",
        "client/05-heritage-portfolio-sample-elite.html": "documents/client/05-heritage-portfolio-sample-elite.html",
        "client/05-heritage-portfolio-sample.html": "documents/client/05-heritage-portfolio-sample.html",
        "client/06-client-presentation.html": "presentation/index.html",
        "internal/10-strategic-diagnosis-and-transformation-roadmap.html": "documents/internal/10-strategic-diagnosis-and-transformation-roadmap.html",
        "internal/12-business-continuity-key-person-protection.html": "documents/internal/12-business-continuity-key-person-protection.html",
        "internal/13-emergency-sales-strategy.html": "documents/internal/13-emergency-sales-strategy.html",
        "internal/14-lead-engine-site-intelligence.html": "documents/internal/14-lead-engine-site-intelligence.html",
        "internal/15-findings-solution-cost-and-timeline.html": "documents/internal/15-findings-solution-cost-and-timeline.html",
        "internal/phase1/cash-sprint/index.html": "tools/cash-sprint/index.html",
    }
    # dict above intentionally keeps one entry per destination; add deck copy after.
    for rel, dest in mapping.items():
        html_doc(ROOT / rel, SITE / dest, client=rel.startswith("client/"))
    html_doc(ROOT / "client/06-client-presentation.html",
             SITE / "documents/client/06-client-presentation.html", client=True)
    log(f"normalized {len(mapping) + 1} HTML pages")


def copy_files() -> None:
    copies = {
        "client/00-simple-decision-guide-elite.pdf": "documents/client/00-simple-decision-guide-elite.pdf",
        "client/05-heritage-portfolio-sample-elite.pdf": "documents/client/05-heritage-portfolio-sample-elite.pdf",
        "client/05-heritage-portfolio-sample.pdf": "documents/client/05-heritage-portfolio-sample.pdf",
        "internal/10-strategic-diagnosis-and-transformation-roadmap.pdf": "documents/internal/10-strategic-diagnosis-and-transformation-roadmap.pdf",
        "internal/12-business-continuity-key-person-protection.pdf": "documents/internal/12-business-continuity-key-person-protection.pdf",
        "internal/13-emergency-sales-strategy.pdf": "documents/internal/13-emergency-sales-strategy.pdf",
        "internal/14-lead-engine-site-intelligence.pdf": "documents/internal/14-lead-engine-site-intelligence.pdf",
        "client/Client Aquisit.txt": "source/client-aquisit.txt",
        "dsconspdf/DS_Construction_Company_Profile.pdf": "source/dsconspdf/DS_Construction_Company_Profile.pdf",
        "dsconspdf/Ds Catalogue.pdf": "source/dsconspdf/Ds Catalogue.pdf",
    }
    for rel, dest in copies.items():
        shutil.copy2(ROOT / rel, SITE / dest)
    for p in (ROOT / "client/heritage-photos").iterdir():
        if p.is_file():
            shutil.copy2(p, SITE / "documents/heritage-photos" / p.name)
    log("PDFs, source brief and heritage photos copied")


def render_md() -> None:
    md_files = sorted((ROOT / "internal").glob("*.md"))
    stamp = dt.date.today().strftime("%d %B %Y")
    for src in md_files:
        if src.name.startswith("build-") or src.name.startswith("site-"):
            continue
        raw = src.read_text(encoding="utf-8", errors="replace")
        body = markdown.markdown(raw, extensions=["tables", "fenced_code", "toc", "sane_lists"])
        title = re.sub(r"^#\s+", "", raw.splitlines()[0] if raw.splitlines() else src.stem).strip()
        eyebrow = "Internal / Confidential"
        if "Yardstick" in src.name:
            eyebrow = "Scorecard / Tool"
        out = WRAPPER.format(title=title, eyebrow=eyebrow, body=body, stamp=stamp)
        slug = re.sub(r"[^a-z0-9]+", "-", src.stem.lower()).strip("-")
        dest = SITE / "documents/internal" / (slug + ".html")
        dest.write_text(out, encoding="utf-8")
    log(f"rendered {len(md_files)} markdown documents as HTML")


def gate() -> None:
    gate_src = ROOT / "internal/gate"
    shutil.copy2(gate_src / "_worker.js", SITE / "_worker.js")
    shutil.copy2(gate_src / "login.html", SITE / "login/index.html")
    shutil.copy2(gate_src / "dashboard.html", SITE / "dashboard/index.html")
    shutil.copy2(gate_src / "admin-users.html", SITE / "admin/users/index.html")
    shutil.copy2(gate_src / "favicon.svg", SITE / "favicon.svg")
    log("access gate -> _worker.js + login/dashboard/admin pages + favicon.svg")


def landing() -> None:
    text = (ROOT / "internal/onboarding-landing.html").read_text(encoding="utf-8", errors="replace")
    text = normalize_fonts(text)
    (SITE / "index.html").write_text(text, encoding="utf-8")
    log("onboarding landing -> index.html")


def portal() -> None:
    text = (ROOT / "internal/site-portal-template.html").read_text(encoding="utf-8")
    stamp = dt.datetime.now().strftime("%d %B %Y · %H:%M UTC")
    text = text.replace("{{BUILD_STAMP}}", "Built " + stamp).replace(" UTC", " UTC")
    (SITE / "workspace/index.html").write_text(text, encoding="utf-8")
    log("portal -> workspace/index.html")


def report() -> None:
    files = [p for p in SITE.rglob("*") if p.is_file()]
    total = sum(p.stat().st_size for p in files) / (1024 * 1024)
    log(f"DONE · {len(files)} files · {total:.1f} MB · {SITE}")


if __name__ == "__main__":
    reset()
    copy_fonts()
    copy_assets()
    copy_html()
    copy_files()
    render_md()
    gate()
    landing()
    portal()
    report()
