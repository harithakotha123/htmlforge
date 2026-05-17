# Operations

Environment variables, limits, security mitigations, and scalability assessment for HTMLForge.

## Environment

`backend/.env` (template in [`backend/.env.example`](../../backend/.env.example)). All vars are loaded via `dotenv` at boot.

| Variable | Default | Purpose |
| -------- | ------- | ------- |
| `PORT` | `3000` | HTTP port |
| `DB_PATH` | `./data/htmlforge.db` | SQLite file. Relative to `backend/`; absolute paths also work. |
| `SESSION_SECRET` | *(required for prod)* | Cookie signing key. Generate via `openssl rand -hex 32`. |
| `SESSION_TTL_DAYS` | `7` | Session lifetime |
| `COOKIE_SECURE` | `false` | Set `true` only when serving over HTTPS |
| `HTMLFORGE_DEFAULT_WIDTH` | `1280` | Render fallback dim |
| `HTMLFORGE_DEFAULT_HEIGHT` | `720` | Render fallback dim |
| `HTMLFORGE_DEFAULT_FPS` | `30` | MP4 fallback fps |

## Limits

| Limit | Value | Enforced |
| ----- | ----- | -------- |
| Multipart upload size | 10 MB | `multer({ limits: { fileSize: 10*1024*1024 } })` → `413` |
| JSON body | 5 MB | `express.json({ limit: "5mb" })` → `413` |
| MP4 duration | 1–30 s | Clamped server-side |
| Viewport | 64–3840 px each axis | Clamped server-side, rounded to even |
| FPS | 10–60 | Clamped server-side |
| Username length | 3–30 chars | Validator → `400` |
| Password length | 8–128 chars | Validator → `400` |
| History list page size | 100 newest | Hard limit in query |
| Session TTL | 7 days (default) | DB `expires_at` + cookie `maxAge` |

## Security mitigations

| Concern | Mitigation |
| ------- | ---------- |
| Password storage | bcrypt cost 10 |
| Session hijack | httpOnly + signed + sameSite=lax cookies; `secure` when `COOKIE_SECURE=true` |
| XSS in preview page | All user-supplied strings in `/preview/:id` are escaped |
| HTML injection in inlined `<script>` | `htmlBuilder.escapeForScript` rewrites `</script` sequences |
| File traversal | File paths derived purely from `(user_id, uuid)` — no client-controlled segments |
| Cross-user file access | Every history query filters by `req.user.id` |
| Upload abuse | 10 MB cap; `.html`/`.htm` accept hint; multer in-memory storage |
| SQL injection | All queries use prepared statements |
| FFmpeg flag injection | FFmpeg args hard-coded; user input never reaches the CLI |
| Sandbox escape | Puppeteer with `--no-sandbox` (Docker-friendly) — **not safe to expose unsandboxed to arbitrary internet users** |

**Out of scope today:** CSRF tokens (cookie is `SameSite=Lax`), rate limiting, brute-force lockout, email verification, password reset, audit logging.

## Deployment

- Local: `cd backend && npm install && npm start` → http://localhost:3000
- Free-tier cloud: Docker → Render → see [DEPLOY.md](../../DEPLOY.md)
- Tunnel: `cloudflared tunnel --url http://localhost:3000` for a public HTTPS URL while your laptop is on

## Scalability assessment

### Capacity profile (8 GB / 4-core box)

The dominant cost is **a fresh Puppeteer Chromium per conversion**:

| Resource | Per JPG | Per MP4 (5 s @ 720p) |
| -------- | ------- | -------------------- |
| Chromium RSS | ~180–260 MB | ~180–260 MB |
| FFmpeg RSS | — | ~50–120 MB |
| CPU | spike for ~0.5–2 s on one core | 1–2 cores for ~5–15 s |
| Wall time | 0.5–2 s | 5–15 s for 5 s @ 720p 30fps |

### Verdict by user load

| Scenario | Verdict |
| -------- | ------- |
| 100 registered, light/occasional use | ✅ Easy on a 4 GB / 2-core box |
| 100 DAU, sequential | ✅ With a reverse proxy + per-IP rate limit |
| 5–10 concurrent conversions | ⚠ Borderline; needs 8 GB RAM and a Puppeteer concurrency cap |
| 30+ concurrent | ❌ Will OOM |

### Known bottlenecks

1. **No concurrency cap on Puppeteer** — N requests = N browsers.
2. **No job queue** — every convert is synchronous in the HTTP request.
3. **`better-sqlite3` is synchronous** — blocks the event loop on every query.
4. **bcrypt in main thread** — 10 simultaneous logins ≈ 1 s of event-loop stall.
5. **Single Node process** — one core for non-Puppeteer work.
6. **Local-disk file storage** — can't scale horizontally.
7. **No rate limiting** — DoS surface on the convert endpoint.
8. **No structured logging or metrics** — debugging at scale would be hard.

### Cheap wins to scale to 100 users on one VM

1. Counting semaphore on `/api/convert/*` (5 lines): only N=2–4 in flight at once.
2. `express-rate-limit` on `/api/convert/*` and `/api/auth/login` (30/min and 5/min per IP).
3. Reuse a pool of long-lived browsers for short jobs.
4. Move bcrypt to a worker thread (or argon2id).

Items 5+ (job queue, Postgres, S3, Cloudflare, separate Puppeteer tier) are only needed for hundreds of concurrent users or multi-instance deployment.
