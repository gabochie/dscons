# DS Construction Limited — Phase 1 Build Spec: Cash Sprint Board

**Confidential · Internal consultant document**
**Date:** 27 November 2026
**Owner:** Gideon B. Abochie — Founder, Gabochie Design · Gabochie Marketing
**Context:** `16-app-concept.md` · `15-findings-solution-cost-and-timeline.md` · `13-emergency-sales-strategy.html` · `Client Acquisition Yardstick.md`

---

## 1. Objective

Build **Phase 1 of The Command Center** — the **Cash & Sprint Board** — as the lightweight execution tool for DS Construction, aimed at the **most urgent problem** (cash-flow + sales-engine emergency ahead of the December freeze).

## 2. Scope

**In scope (Module 1 only):**
- Scoreboard
- Debtors
- Milestone billing
- Open quotes revival
- Deposit / policy compliance

**Out of scope:** outreach list management UI, pipeline stages, proof/content module, full CRM.

## 3. Entities & fields

### 3.1 Scoreboard (weekly)
- Week ending / period
- Conversations had
- Quotes sent
- Follow-ups due → done
- Cash collected
- Orders won
- Targets (set at first Monday review; floors: 100 conversations/wk, 10 quotes/wk, 3 orders/wk)

### 3.2 Debtors
- Debtor name
- Contact / phone / WhatsApp
- Amount owed
- Promise-to-pay date
- Status (open / promised / paid / written off)
- Last contact date + notes

### 3.3 Milestone billing
- Project / client
- Milestone description
- Amount
- Status: reached / invoiced / awaiting payment
- Invoice date

### 3.4 Open quotes revival
- Quote ref
- Client
- Date issued
- Value
- Follow-up date / status

### 3.5 Deposit / policy compliance
- Order type (repair/cash, standard, site/milestone)
- Deposit required (%)
- Status (compliant / pending / breached)

## 4. Workflows

### Daily rhythm
- Morning: sales block — Daniel (outreach/quotes), Gifty (debtors/invoicing); no mornings lost to yard.
- 5 min: log every call on scoreboard (name, list, offer, next step, date).
- Midday: quotes for fast-cash items back within 48h; standard sizes from stock → possible.
- 3×/week: WhatsApp status (one real project photo, one line of offer).
- Friday: close — cash collected this week, quotes outstanding, next week's calls pre-loaded.

### Weekly
- Monday, 30 min: run plan, measure five numbers, ask three questions, amend one experiment, kill-or-double.

### Sprint (Days 1–7)
- Debtor harvest; milestone billing; retention/final balances; open-quote revival; deposit policy live; cash baseline page.

## 5. Acceptance criteria (Phase 1)
- Scoreboard live and weekly-maintained.
- Debtors list harvested and called.
- Milestone billing: reached → invoiced same day.
- Open quotes revival cadence running.
- Deposit policy live for new orders.

## 6. Tooling decision (Phase 1)
- **Recommended:** lightweight — spreadsheet (scoreboard, debtors, quotes) + simple dashboard / shared sheet; execution via phone + WhatsApp.
- **Alternative:** lightweight web app (forms + tables) — deferred.

## 7. Next steps
- Build Phase 1 artifact (spreadsheet + dashboard, or web app).
- Execute Week 1 collection sprint actions.
