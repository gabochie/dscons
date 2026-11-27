# DS Construction Workspace — Deployment & Access Handoff

**Status (27 November 2026):** the complete gated workspace is live on Cloudflare Pages and on the custom hostname `ds.gabochie.com`. The Pages password gate is active. DNS was completed in the Cloudflare dashboard; the Wrangler token still lacks DNS and Access write scopes.

## Live addresses

| Purpose | URL | State |
|---|---|---|
| Onboarding landing page | `/` | Behind the password gate; first screen after login |
| Gated workspace portal | `/workspace/` | Behind the password gate; opened from the landing page |
| Custom domain | `https://ds.gabochie.com/` | Active; same gated workspace |
| Login screen | `https://ds-gabochie.pages.dev/login/` | Live |
| Client presentation | `/presentation/` | Live behind the gate |
| Cash Sprint Board | `/tools/cash-sprint/` | Live behind the gate |

Use either the project URL or `https://ds.gabochie.com/`; both serve the same gated workspace. Do not circulate the retired legacy domain in client-facing material; Gabochie's client-facing reference remains `mkt.gabochie.com`.

## Branding verification

All deployed HTML pages and print PDFs use the canonical identity: **Gideon B. Abochie — Founder, Gabochie Design · Gabochie Marketing · mkt.gabochie.com**. The retired legacy marketing domain is not used as an active reference. `dscons-gh.com` appears only where it is DS's own domain or contact detail in DS-source material. `internal/build-site.py` enforces these replacements on every rebuild.

## What is deployed

The generated deploy root is `site/`. It is built from `client/`, `internal/`, `assets/`, `internal/fonts/`, `dsconspdf/` and the gate files in `internal/gate/`. Everything under `site/` is disposable — rebuild it with:

```bash
python internal/build-site.py
python internal/validate-site.py
wrangler pages deploy site --project-name ds-gabochie --branch main --commit-dirty=true
```

After the onboarding page was added, `validate-site.py` reports 87 internal references across 30 pages with 0 broken links.

Included in the deploy root:

- Public onboarding landing page: `site/index.html`
- Gated workspace portal: `site/workspace/index.html`
- 14-slide client deck: `site/presentation/index.html`
- Client documents and print PDFs: `site/documents/client/`
- Internal strategy and working documents: `site/documents/internal/`
- Phase 1 Cash Sprint Board: `site/tools/cash-sprint/index.html`
- Original DS brief and source PDFs: `site/source/`
- Shared fonts and images: `site/assets/`
- Gate: `site/_worker.js`, `site/login/index.html`, `site/favicon.svg`

## How the gate works

`site/_worker.js` is a Cloudflare Pages advanced-mode Worker. It checks every request before static assets are served:

- `/login` and `/login/` render the password screen.
- `POST /login` compares the submitted password with the Pages secret `GATE_PASSWORD` using SHA-256 and a constant-time comparison.
- A successful login sets a 12-hour, HMAC-signed, `HttpOnly`, `Secure`, `SameSite=Lax` cookie named `ds_gate` and opens the onboarding landing page at `/`.
- The landing page then has a single clear action: **Open the workspace** → `/workspace/`.
- `/logout` clears the cookie and returns to `/login`.
- Every other path — `/`, `/workspace/`, HTML, PDFs, fonts, images, source files — redirects to `/login` unless the signed cookie is present.
- `/.well-known/acme-challenge/*` is deliberately allowed through unauthenticated so Cloudflare can validate the custom-domain certificate. Keep this exception in place while Cloudflare manages the certificate.
- `/favicon.svg` is public because it contains no workspace data.

The password itself is **not stored in the repository**. It is held only as the Cloudflare Pages secret `GATE_PASSWORD`. To rotate it, run the interactive command below from the project root and enter the new value at the prompt:

```bash
wrangler pages secret put GATE_PASSWORD --project-name ds-gabochie
```

Rotating the secret immediately invalidates existing 12-hour sessions because their signatures no longer match; users simply reload and log in again with the new password.

## Custom domain `ds.gabochie.com` — completed

The custom domain was attached to the Pages project and the DNS record was added in the Cloudflare dashboard:

| Type | Name | Target | Proxy |
|---|---|---|---|
| `CNAME` | `ds` | `ds-gabochie.pages.dev` | Proxied (orange cloud) |

`https://ds.gabochie.com/` now redirects to the login screen; entering the password opens the onboarding page at `/`. Certificate validation used `/.well-known/acme-challenge/*`, which the gate allows.

The Wrangler token returned `403 auth.forbidden` for DNS writes, so the record had to be added in the dashboard or with a token that includes `Zone:DNS Edit` for `gabochie.com`.

## Optional Cloudflare Access upgrade

The current password gate satisfies the "whole workspace is gated" requirement. If email/OTP access is preferred later, add Cloudflare Access **after** the custom domain is active — Cloudflare does not allow a custom domain to be added to a project that already has Access enabled on that hostname.

Recommended Access settings:

- App type: **Self-hosted**
- App name: `DS Construction Engagement Workspace`
- Domain: `ds.gabochie.com`
- Session duration: `8h`
- Authentication method: **Email one-time passcode**
- Allow policy emails:
  - `gabochie@gmail.com`
  - `admin@gabochie.com`
  - `gabochiemarketing@gmail.com`
  - `info@dscons-gh.com`

Keep the Pages password gate in place unless a deliberate decision is made to remove it; two layers are acceptable for confidential strategy material. If Access is enabled, also decide whether `*.pages.dev` previews should stay password-gated, be put behind Access, or be redirected to the custom domain.

## Verification checklist

Before presenting, confirm:

- [ ] Unauthenticated `/` redirects to `/login`.
- [ ] Unauthenticated `/workspace/`, `/presentation/`, `/tools/cash-sprint/`, `/documents/...`, `/source/...` and `/assets/...` all redirect to `/login`.
- [ ] Wrong password returns to `/login?error=1`.
- [ ] Correct password opens the onboarding landing page at `/`.
- [ ] The landing page CTA opens `/workspace/`.
- [ ] All portal cards open after login with no 404s.
- [ ] The "Back to workspace" pill returns from every document to `/workspace/`.
- [ ] The 14-slide deck advances with arrow keys and prints cleanly.
- [ ] The Cash Sprint Board tabs work and data persists in browser local storage.
- [x] `ds.gabochie.com` redirects to the same login screen.

## Data and confidentiality notes

- The Cash Sprint Board stores entries in the device browser's local storage. It does not sync and does not send DS customer data to any server.
- Internal documents are in the workspace by design; they should not be sent outside the authorised group.
- Source files from DS are preserved under `site/source/` and in the repository's `dsconspdf/` folder.
