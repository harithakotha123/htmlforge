---
name: project-scope
description: HTMLForge is local-first, single-deployment, single-tenant. Now has auth + SQLite. Don't add billing, cloud storage, or multi-tenant features without explicit ask.
metadata:
  type: project
---

HTMLForge converts HTML/CSS/JS to JPG or MP4. It runs locally on the user's Windows 11 machine on port 3000.

**Current scope (as of 2026-05-17, fourth iteration):**
- Auth: email-or-mobile + password registration and login, sessions in SQLite, signed httpOnly cookie.
- **Split layout**: `backend/` (Node/Express server, SQLite, routes, middleware) + `frontend/` (vanilla HTML/CSS/JS pages). Layout has flipped twice in one session — see [[layout-history]] before refactoring it again.
- Env config via `dotenv` in `backend/.env`.
- Home page is gated — unauthenticated visitors are redirected to `/login.html`.

**Why this scope:** User initially asked for "local-first MVP" (no auth/db) on 2026-05-17, then immediately followed up the same day asking for register/login/SQLite/env files. Scope expanded but is still *single-machine, single-tenant*.

**How to apply:**
- Don't proactively add: billing/Stripe, OAuth providers, password reset via email/SMS, multi-tenant orgs, S3/cloud storage, rate limiting beyond local needs, admin dashboards.
- Do treat the SQLite DB and bcrypt hashes as security-sensitive — never log them, never include them in API responses.
- If a feature request would push this toward a real cloud SaaS (deploys, payments, multi-user collaboration), surface that and confirm before designing for it.
- Related: [[tech-stack]], [[user-role]], [[auth-design]].
