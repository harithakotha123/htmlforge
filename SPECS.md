# HTMLForge — Technical Specification
**Version:** 0.4.x (2026-05-17)
**Purpose:** Convert HTML / CSS / JS into downloadable JPG screenshots or animated MP4 videos.
**Deployment posture:** Local-first, single-tenant, single-process Node.js server. Not currently designed for multi-instance horizontal scale-out — see § 12.
---
## 1. Overview
HTMLForge is a self-hosted web application that takes user-supplied HTML/CSS/JavaScript, renders it in a headless Chrome instance, and returns either a JPG screenshot or an MP4 video that captures the page's animations frame-by-frame. Every conversion is persisted per-user; users sign in with an email or mobile number plus password.

End-to-end flow:
```
┌────────────┐    ┌────────────┐    ┌─────────────────────┐    ┌──────────────┐    ┌────────────┐
│  Sign up / │ ─► │  Paste or  │ ─► │  Headless Chrome    │ ─► │  SQLite +    │ ─► │  Preview   │
│  Sign in   │    │  upload    │    │  + Virtual clock    │    │  disk file   │    │  in new    │
│            │    │  HTML      │    │  + FFmpeg encode    │    │              │    │  tab + DL  │
└────────────┘    └────────────┘    └─────────────────────┘    └──────────────┘    └────────────┘
```
---
## 2. Architecture
```
┌────────────────────────────────────────────────────────────────────────────┐
│  Browser (vanilla HTML/CSS/JS, no build step)                              │
│   ── /                        index.html  (auth-gated home)                │
│   ── /login.html              animated SVG background, form                │
│   ── /register.html           animated SVG background, form                │
│   ── /preview/:id             server-rendered fullscreen viewer            │
└────────────────────────────────────────────────────────────────────────────┘
                                  │  HTTPS (in prod) / HTTP (local)
                                  ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  Node.js / Express (backend/server.js, single process, port 3000)          │
│  ─────────────────────────────────────────────────────────────────────────  │
│  Middleware:  json body, cookie-parser, attachUser, requireAuth*           │
│  Routes:      /api/auth/*  /api/convert/*  /api/history/*  /preview/:id    │
│  Static:      ../frontend (served via express.static)                      │
└────────────────────────────────────────────────────────────────────────────┘
        │                       │                       │
        ▼                       ▼                       ▼
┌──────────────────┐  ┌─────────────────────┐  ┌──────────────────────────┐
│ better-sqlite3   │  │ Puppeteer (Chromium)│  │ ffmpeg-static            │
│ data/htmlforge.db│  │  per-request browser│  │  libx264, yuv420p        │
│ WAL mode, FK on  │  │  virtual clock      │  │  invoked via spawn       │
└──────────────────┘  └─────────────────────┘  └──────────────────────────┘
        │
        ▼
┌──────────────────┐
│ Local filesystem │
│ data/files/{uid} │
└──────────────────┘
```
---
## 3. Tech stack

| Layer | Choice | Version | Notes |
| ----- | ------ | ------- | ----- |
| Runtime | Node.js | ≥ 18 | Tested on 22.17.0 |
| Server | Express | ^4.19 | Single-process, no cluster |
| DB | better-sqlite3 | ^11.3 | Synchronous, native, WAL mode |
| Auth hash | bcryptjs | ^2.4 | Pure JS (no native build) |
| Cookies | cookie-parser | ^1.4 | Signed httpOnly cookies |
| Env | dotenv | ^16.4 | Loaded from `backend/.env` |
| Browser | puppeteer | ^24.15 | Headless Chrome, bundled Chromium |
| Encoding | ffmpeg-static | ^5.2 | Static FFmpeg binary, spawned per MP4 |
| Uploads | multer | ^2.0 | In-memory, 10 MB limit |
| Frontend | Vanilla HTML/CSS/JS | — | No build, no framework, no bundler |

---
## 4. Data model

SQLite schema (defined in `backend/src/db.js`):
### `users`
| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT | — |
| `email` | TEXT UNIQUE | nullable; lowercased |
| `mobile` | TEXT UNIQUE | nullable; digits-only with optional `+` |
| `username` | TEXT UNIQUE | required on new registrations; nullable for legacy rows; lowercased; `^[a-z][a-z0-9._-]{2,29}$` |
| `password_hash` | TEXT NOT NULL | bcrypt, cost 10 |
| `created_at` | TEXT NOT NULL DEFAULT (`datetime('now')`) | UTC |

Invariants:
- Each row has exactly one of `email`/`mobile` set (enforced at the validator level, not DB-level).
- `username` is required for any row created via the current register flow (validator enforces). Legacy rows from before the username migration may have `username = NULL`; they can still authenticate via email/mobile and the home page falls back to email/mobile for display.

Migration: an idempotent `ALTER TABLE users ADD COLUMN username TEXT` runs at boot if the column is missing, followed by `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username)`.

### `sessions`
| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | TEXT PRIMARY KEY | 64-hex-char random token |
| `user_id` | INTEGER NOT NULL REFERENCES `users(id)` ON DELETE CASCADE | — |
| `expires_at` | TEXT NOT NULL | UTC, ISO-like `YYYY-MM-DD HH:MM:SS` |
| `created_at` | TEXT NOT NULL DEFAULT (`datetime('now')`) | — |

Indexes: `idx_sessions_user(user_id)`, `idx_sessions_exp(expires_at)`. Expired sessions purged hourly via `setInterval`.

### `conversions`
| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT | — |
| `user_id` | INTEGER NOT NULL REFERENCES `users(id)` ON DELETE CASCADE | — |
| `format` | TEXT NOT NULL CHECK (`format IN ('jpg','mp4')`) | — |
| `width` / `height` | INTEGER | resolved (post-auto-detect) dims |
| `duration_sec` | REAL | NULL for JPG |
| `fps` | INTEGER | NULL for JPG |
| `source` | TEXT NOT NULL CHECK (`source IN ('paste','upload')`) | — |
| `file_name` | TEXT NOT NULL | UUID + extension |
| `file_size` | INTEGER NOT NULL | bytes |
| `created_at` | TEXT NOT NULL DEFAULT (`datetime('now')`) | — |

Index: `idx_conv_user(user_id, created_at DESC)`.

---

## 5. API specification

All endpoints return JSON unless noted. Authentication is via the signed httpOnly cookie `hf_sid`. Endpoints requiring auth return **401** without it.

### Auth — `/api/auth`
| Method | Path | Body | Auth | Response |
| ------ | ---- | ---- | ---- | -------- |
| POST | `/register` | `{ identifier, password }` | no | `201 { user: { id, email, mobile } }` + sets cookie |
| POST | `/login` | `{ identifier, password }` | no | `200 { user }` + sets cookie |
| POST | `/logout` | — | optional | `200 { ok: true }` + clears cookie |
| GET | `/me` | — | yes | `200 { user }` or `401` |

Validation rules:
- `username` (register only): required, 3–30 chars, lowercased server-side, `^[a-z][a-z0-9._-]*$`, unique across users.
- `identifier`: email (must contain `@`, basic regex) **or** mobile (`^\+?[0-9]{10,15}$` after stripping spaces/dashes/parens). Login still uses email/mobile, not username.
- `password`: 8–128 chars, must contain at least one letter AND one digit.
- Duplicate username → `409 { error: "Username already taken" }`.
- Duplicate identifier → `409 { error }`.
- Bad password / unknown identifier on login → `401 { error: "Invalid credentials" }` (does not distinguish, to avoid enumeration).

User responses (from `register`, `login`, `me`) always include the four fields: `{ id, email, mobile, username }`. `email` or `mobile` will be `null` depending on which the user chose; `username` will be `null` only for legacy users.

### Conversion — `/api/convert` (all require auth)
| Method | Path | Body / Form | Notes |
| ------ | ---- | ----------- | ----- |
| POST | `/analyze` | `{ html, css?, js? }` | Returns suggested `{ width, height, durationSec, detectedAnimation }`. No file is created. |
| POST | `/jpg` | `{ html, css?, js?, width?, height?, fullPage? }` | Width/height optional — auto-detected from rendered page when absent. |
| POST | `/mp4` | `{ html, css?, js?, durationSec?, width?, height?, fps? }` | All three of width/height/durationSec optional → server analyzes once and substitutes detected values before rendering. |
| POST | `/upload-jpg` | multipart: `file=<html>`, `width?`, `height?` | File ≤ 10 MB; same auto-detect behaviour. |
| POST | `/upload-mp4` | multipart: `file=<html>`, `durationSec?`, `width?`, `height?`, `fps?` | Same as above. |

Success response (201):

```json
{
  "id": 7,
  "format": "mp4",
  "width": 480,
  "height": 270,
  "durationSec": 3,
  "fps": 30,
  "source": "paste",
  "fileSize": 74692,
  "createdAt": "2026-05-17 16:51:43",
  "fileUrl":     "/api/history/7/file",
  "downloadUrl": "/api/history/7/file?download=1",
  "previewUrl":  "/preview/7"
}
```

Server-side clamps:
- width, height: 64–3840 px, rounded to nearest even (required for `yuv420p`)
- durationSec: 1–30
- fps: 10–60

### History — `/api/history` (all require auth)
| Method | Path | Notes |
| ------ | ---- | ----- |
| GET | `/` | `{ conversions: [...] }`, newest first, hard limit 100 |
| GET | `/:id/file` | Streams file. `Content-Disposition: inline` by default; `?download=1` → `attachment`. Cache-Control `private, max-age=300`. |
| DELETE | `/:id` | Removes DB row and file on disk. `204 No Content` on success. |

Ownership: every history query is `WHERE user_id = req.user.id` — there is no cross-user file access.

### Preview page — `/preview/:id` (requires auth)
Server-rendered HTML page (not JSON) that loads `/api/history/:id/file` in a fullscreen viewer with a back link to `/` and a Download button. Unauthenticated visitors are redirected to `/login.html`.

### Health
| Method | Path | Notes |
| ------ | ---- | ----- |
| GET | `/health` | `{ ok: true, name: "htmlforge" }`, no auth |

---

## 6. Authentication & sessions

- **Hashing:** bcrypt at cost 10 (≈ 100 ms per hash on a 2020-era laptop). Performed in the main event loop — see § 12.
- **Sessions:** 32-byte random hex token, stored in `sessions` table, mirrored to a signed httpOnly cookie named `hf_sid`. `SameSite=Lax`. `Secure` controlled by `COOKIE_SECURE` env (default `false` for local HTTP).
- **TTL:** 7 days, configurable via `SESSION_TTL_DAYS`. Sessions are purged hourly.
- **Logout:** deletes the session row and clears the cookie.
- **Identifier enumeration:** login returns the same error for "no such user" and "wrong password".
- **No password reset, no email/SMS verification, no 2FA, no OAuth.** Out of scope for the current product.

---

## 7. Conversion pipeline

### JPG (`renderJpg`)
1. Launch a fresh headless Chrome instance with `--no-sandbox --disable-dev-shm-usage`.
2. Set viewport to the resolved width/height.
3. `page.setContent(fullHtml, { waitUntil: 'networkidle0', timeout: 30s })`.
4. `page.screenshot({ type: 'jpeg', quality: 90, fullPage? })` → Buffer.
5. Close browser.

### MP4 (`renderMp4`) — deterministic frame-by-frame
This does **not** use any third-party screen recorder. Animations sync to recording frame 0 because time is virtualised:

1. Spawn `ffmpeg-static` with stdin set to `image2pipe` and configured for `libx264 ultrafast CRF 18 yuv420p +faststart`.
2. Launch headless Chrome.
3. `page.evaluateOnNewDocument(...)` installs a shim that:
   - Overrides `Date.now` and `performance.now` to return a virtual ms counter.
   - Overrides `requestAnimationFrame` to enqueue callbacks for synchronous flushing.
   - Exposes `window.__hfTick(newMs)` which advances the virtual clock and flushes the rAF queue.
4. `page.setContent(...)` (networkidle0).
5. Inject `*, *::before, *::after { animation-play-state: paused !important }` so CSS animations don't advance on their own.
6. For each frame index `f ∈ [0, fps*durationSec)`:
   - `__hfTick(f / fps * 1000)`.
   - For every element with a CSS `animation-name`, set `animationDelay = "-{tSec}s"` — pauses + seeks.
   - For every entry in `document.getAnimations()`, set `currentTime = tMs` and pause.
   - For every `<svg>`, call `setCurrentTime(tSec)` (SMIL).
   - `page.screenshot({ type: 'jpeg', quality: 92, clip })` → write to ffmpeg stdin (with backpressure via `drain`).
7. Close ffmpeg stdin, await close → read MP4 file → close browser → cleanup temp dir.

### Analyze (`analyzePage`)
Same load procedure, then:
- **Dimensions:** `body.getBoundingClientRect()` first, falling back to `documentElement.scrollWidth/Height` if body has no natural size. Clamped to 64–3840, rounded to even.
- **Duration:** scans every element's computed `animation-name/-duration/-delay/-iteration-count` and `transition-duration/-delay`, plus `document.getAnimations()` timing. `infinite` iteration counts as 1. Default 5 s if none detected. Clamped to 1–30.

### File output
Files are written to `backend/data/files/{user_id}/<uuid>.<ext>`. The directory is auto-created per user. A DB row is inserted after the write succeeds; if either step fails the route returns `500` and any partial state is left on disk (no transactional rollback today — § 12).

---

## 8. Frontend

Vanilla HTML/CSS/JS. No bundler, no framework. Browser support: any evergreen browser supporting `fetch`, `backdrop-filter`, signed cookies, and CSS `animation-delay`. Tested on Chrome/Edge.

| File | Purpose |
| ---- | ------- |
| `frontend/index.html` | Home: top tabs (**New conversion** / **History**) → New uses a two-pane **workspace** (Source card on the left with paste/upload toggle and HTML/CSS/JS editor sub-tabs; Output card on the right with format toggle, dimension/duration/fps inputs, Detect-from-code, Generate); History uses a filter row (All / JPG / MP4 with live counts) over a grid of tiles. |
| `frontend/login.html` | Sign-in form (username **or** email/mobile + password) with animated SVG pattern background |
| `frontend/register.html` | Sign-up form (`username`, email-or-mobile identifier, password, confirm) with same background |
| `frontend/css/styles.css` | Single stylesheet (≈ 30 KB), indigo/violet palette, inlined SVG icons via CSS masks, animated SVG-pattern background, glassmorphic auth card, two-pane workspace, editor sub-tabs, history toolbar |
| `frontend/js/api.js` | Two helpers: `apiJson` (JSON or FormData aware), `apiBinary` (raw `Response`) |
| `frontend/js/validators.js` | Client-side mirror of server validators (for UX only): `classifyIdentifier`, `checkPassword`, `checkUsername` |
| `frontend/js/app.js` | Home-page state machine: primary tabs, paste/upload exclusion, **editor sub-tabs (HTML/CSS/JS) backed by `state.code = { html, css, js }`**, auto-detect, generate, summary card, history grid + filter, per-card delete, `loadMe()` displaying `@username` (falls back to email/mobile) |
| `frontend/js/login.js`, `register.js` | Form submission |

Brand mark: an inline SVG rounded-square gradient with a play triangle and two spark dots. Used on auth header, home topbar, and preview-page back link.

---

## 9. Configuration

`backend/.env` (template in `backend/.env.example`):

| Variable | Default | Purpose |
| -------- | ------- | ------- |
| `PORT` | `3000` | HTTP port |
| `DB_PATH` | `./data/htmlforge.db` | Relative to `backend/` |
| `SESSION_SECRET` | *(required for prod)* | Cookie signing key (`openssl rand -hex 32`) |
| `SESSION_TTL_DAYS` | `7` | Session lifetime |
| `COOKIE_SECURE` | `false` | Set `true` only when behind HTTPS |
| `HTMLFORGE_DEFAULT_WIDTH` | `1280` | Render fallback when neither user nor analyze provides dims |
| `HTMLFORGE_DEFAULT_HEIGHT` | `720` | Same |
| `HTMLFORGE_DEFAULT_FPS` | `30` | MP4 fallback |

---

## 10. Security

| Concern | Mitigation today |
| ------- | ---------------- |
| Password storage | bcrypt cost 10 |
| Session hijack | httpOnly + signed + sameSite=Lax cookies; `Secure` flag when `COOKIE_SECURE=true` |
| XSS in preview page | All user-supplied strings in `/preview/:id` are `escapeHtml()`'d |
| HTML injection in inlined `<script>` | `htmlBuilder.escapeForScript` rewrites `</script` sequences inside user JS |
| File traversal | File paths derived purely from `(user_id, uuid)` — no client-controlled path segments |
| Cross-user file access | Every history query filters by `req.user.id` |
| Upload abuse | Multer limit: 10 MB per file; only `.html`/`.htm` accepted (client-side hint, server still trusts content as HTML) |
| Sandbox | Puppeteer launched with `--no-sandbox` (required for many container environments) — **not safe to expose to arbitrary internet users** without an OS-level sandbox |
| SQL injection | All queries use prepared statements (`better-sqlite3` parameterised) |
| FFmpeg flags | FFmpeg args are hard-coded; user input never reaches the CLI |

**Out of scope today:** CSRF tokens (cookie is `SameSite=Lax`), rate limiting, brute-force lockout, email verification, password reset, audit logging, account deletion endpoint.

---

## 11. Limits & defaults

| Limit | Value |
| ----- | ----- |
| Max upload size | 10 MB |
| MP4 duration | 1–30 s |
| Viewport | 64–3840 px (each axis) |
| FPS | 10–60 |
| History list limit | 100 newest |
| Session TTL | 7 days |
| Password length | 8–128 chars |
| Identifier length | mobile 10–15 digits; email basic regex |

---

## 12. Scalability assessment

**See the companion analysis in the chat reply — this section is the formal version.**

### 12.1 Capacity profile (single 8 GB / 4-core server)

The dominant resource cost is **a fresh Puppeteer Chromium per conversion**:

| Resource | Per JPG | Per MP4 (5 s @ 1280×720) |
| -------- | ------- | ------------------------ |
| Chromium RSS | ~ 180–260 MB | ~ 180–260 MB |
| FFmpeg RSS | — | ~ 50–120 MB |
| CPU | spike for ~ 0.5–2 s on one core | sustained on 1–2 cores for ~ 5–15 s (≈ 2–3× real-time) |
| Wall time | 0.5–2 s | 5–15 s for 5 s @ 1280×720 30fps; longer at higher res/fps |

For 100 users:

| Scenario | Verdict | Why |
| -------- | ------- | --- |
| **100 registered accounts, light/occasional use (a few conversions/day each)** | ✅ Easy | Conversions are spread out; SQLite handles 100s of users for auth + history; total disk usage modest (a few GB) |
| **100 daily active, sequential or low-concurrency use** | ✅ OK with caveats | Need a reverse proxy + reasonable per-IP rate limiting; otherwise fine on one server |
| **5–10 concurrent conversions** | ⚠ Borderline | Each MP4 ~ 250 MB RAM + 1+ core; 10 in flight ≈ 2.5 GB RAM and 100 % CPU. Latency degrades but won't crash on an 8 GB server |
| **30+ concurrent conversions** | ❌ Will fail | RAM exhaustion → OOM kill; or Chromium launches start to fail; or the event loop chokes on screenshot round-trips |

### 12.2 Bottlenecks today

| # | Bottleneck | Impact |
| - | ---------- | ------ |
| 1 | **No concurrency limit on Puppeteer** | A burst of N convert requests launches N browsers; only OS limits stop it |
| 2 | **No job queue** | Every convert is synchronous in the HTTP request; long MP4s hold the connection |
| 3 | **`better-sqlite3` is synchronous** | Each query blocks the event loop. Fine at low scale, hostile at hundreds of QPS |
| 4 | **bcrypt runs in the main thread** | 10 simultaneous logins = ~ 1 s of event-loop stall |
| 5 | **Single Node process, no cluster** | One CPU core for all non-Puppeteer work |
| 6 | **Files on local disk only** | Cannot scale beyond one server without a shared volume / object store |
| 7 | **No rate limiting** | Convert endpoint is a denial-of-service vector |
| 8 | **No observability** | No structured logs, metrics, traces — debugging at scale would be hard |

### 12.3 Verdict for "100 users"

The honest answer depends on how those 100 users behave:

- **100 users, ~ 0–2 active concurrently** → ✅ **yes, this app scales to 100 users today**. Run it on a 4 GB / 2-core box behind a reverse proxy and it will hum.
- **100 users with bursts of 10–20 concurrent MP4 conversions** → 🟡 **borderline**. You'll see queueing, occasional timeouts, possibly browser-launch failures. Need an 8–16 GB host and a Puppeteer concurrency cap (a simple semaphore would do).
- **100 users all hammering Convert at once** → ❌ **no, it will not scale**. The architecture has no admission control; concurrent conversions multiply RAM × N.

### 12.4 What to change to comfortably handle 100 users

In order of effort vs. payoff:

1. **Cap concurrent conversions** (5 lines of code). A counting semaphore: only N=2–4 conversions in flight at once on a small box. Excess requests wait.
2. **Add a basic rate limit** to `/api/convert/*` and `/api/auth/login` (e.g., `express-rate-limit` — 30 req/min per IP for convert, 5 req/min for login). Prevents accidental DoS.
3. **Reuse browser instances** for short jobs. Launching Chrome takes 300–700 ms; pooling 2–3 long-lived browsers and opening fresh contexts cuts JPG latency by ~ 50 %.
4. **Move bcrypt to a worker thread** (or switch to `argon2id`). Removes the auth hot path from the event loop.
5. **Add a job queue** (BullMQ + Redis, or a simple in-process queue). Decouples the HTTP request from the conversion — the API returns a job id immediately and the frontend polls for completion. Crucial for any future deployment that exposes this to the public internet.
6. **Add structured logging** (pino) + a `/metrics` endpoint (prom-client) for at-a-glance health.
7. **Move file storage to S3-compatible object storage** before you ever want a second server.
8. **Switch SQLite → Postgres** at the moment you need a second app server (or even before — for nightly backups).
9. **Put the app behind a reverse proxy** (nginx / Caddy / Cloudflare). Get TLS, static asset caching, IP-level rate limit, and gzip "for free".
10. **Run Puppeteer in a separate worker tier** at the point where conversion CPU/RAM dominate. The web tier (Node + Express + SQLite/PG) stays small; converters scale horizontally.

None of steps 1–4 require new infrastructure and together would comfortably take this from "single user demo" to "100 reasonable users on one cheap VM".

---

## 13. Glossary

- **Conversion** — one JPG or MP4 rendered from user-supplied HTML/CSS/JS.
- **Source** — `paste` (textareas) or `upload` (uploaded `.html` file).
- **Virtual clock** — the injected JS shim that makes `Date.now`, `performance.now`, and `requestAnimationFrame` deterministic per frame.
- **Auto-detect** — running `analyzePage` to measure dimensions and animation duration from the rendered page when the user didn't specify them.

---

*Owner: Hari (`harithakotha@virtusa.com`). Last reviewed: 2026-05-17.*
