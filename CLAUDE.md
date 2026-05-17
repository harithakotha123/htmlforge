# HTMLForge

A local-first SaaS-style tool that converts HTML/CSS/JS into downloadable **MP4** or **JPG** files. Includes email-or-mobile registration, login, and session-based auth backed by SQLite.

## What this project does

User signs up (email **or** mobile + password), signs in, then pastes/uploads HTML/CSS/JS. The backend:
1. Inlines CSS + JS into the HTML.
2. Loads it in headless Chrome via Puppeteer.
3. Either screenshots (JPG) or records the rendered output for N seconds (MP4 via `puppeteer-screen-recorder` + `ffmpeg-static`).
4. Streams the binary back as a download.

Everything runs locally. Users + sessions live in `backend/data/htmlforge.db`.

## Tech stack

- **Runtime:** Node.js (>= 18)
- **Server:** Express 4
- **DB:** `better-sqlite3` (sync, native, prebuilt binaries)
- **Auth:** `bcryptjs` + signed httpOnly cookie sessions (custom `sessions` table — no express-session, no JWT)
- **Config:** `dotenv` ([backend/.env](backend/.env), [backend/.env.example](backend/.env.example))
- **Browser:** Puppeteer 24+
- **Video:** deterministic frame-by-frame capture (custom, in `backend/src/converter.js`) piped into `ffmpeg-static` (libx264, yuv420p, faststart). No third-party recorder library — the recorder approach was replaced because it couldn't synchronise animation start with recording start.
- **Uploads:** `multer@2` (in-memory)
- **Frontend:** Vanilla HTML/CSS/JS — no framework, no build step. Served as static files by the backend.

## Project layout

```
htmlforge/
├── CLAUDE.md
├── README.md
├── .gitignore
├── .claude/                        ← Claude Code config (skills/hooks/memory/plugins)
├── backend/
│   ├── package.json
│   ├── .env / .env.example
│   ├── server.js                   ← Express entrypoint (port 3000)
│   ├── data/                       ← SQLite file (auto-created, gitignored)
│   └── src/
│       ├── converter.js            ← Puppeteer + screen recorder
│       ├── htmlBuilder.js          ← Combines HTML+CSS+JS into one doc
│       ├── db.js                   ← better-sqlite3 schema + helpers
│       ├── validators.js           ← email / mobile / password rules
│       ├── routes/
│       │   ├── auth.js             ← /api/auth/{register,login,logout,me}
│       │   └── convert.js          ← /api/convert/* (auth-protected)
│       └── middleware/
│           └── requireAuth.js      ← cookie → session → req.user
└── frontend/
    ├── index.html                  ← Home: New conversion + History tabs, preview, modal
    ├── login.html
    ├── register.html
    ├── css/styles.css              ← Includes inlined SVG icons (no icon font dep)
    └── js/
        ├── api.js                  ← fetch helpers (handles FormData vs JSON)
        ├── validators.js           ← client-side input checks
        ├── app.js                  ← Tabs, paste/upload mutual exclusion, preview, history, modal
        ├── login.js
        └── register.js
```

## Flow on the home page

1. **Tabs at top**: "New conversion" / "History".
2. **New conversion**: a segmented control toggles between **Paste code** and **Upload .html file**. Only one block is enabled at a time — the inactive `<fieldset disabled>` greys out and disables its inputs.
3. **Format toggle**: another segmented control picks JPG or MP4. MP4-only fields (duration, fps) appear only when MP4 is selected.
4. **Auto-detect**: width, height, and duration default to `auto` (placeholder text). The "Detect from code" button calls `/api/convert/analyze` and fills detected values into the field hints. On Generate, any blank field is filled by the server's analysis pass before rendering.
5. **Generate**: POSTs to `/api/convert/*`. The server saves the file + returns JSON metadata. The frontend shows a summary card (key-value tiles for format/dimensions/duration/size/date) with **Open preview** (opens `/preview/:id` in a new tab) and **Download** buttons. No inline `<img>`/`<video>` — preview is always full-page.
6. **History tab**: grid of past conversions. Each tile is a `<a target="_blank">` link to its `/preview/:id` page. A trash icon appears on hover for direct deletion (with confirm). No modal — preview is the new-tab page.

## Color theme

Indigo `#6366f1` → violet `#818cf8`, accent-soft `rgba(99, 102, 241, 0.14)`. The orange palette (`#ff6b3d`/`#ffb267`) is fully removed. Format tags: JPG = info-blue, MP4 = indigo (matches the accent).

## Auth model

- **Identifier**: email (must contain `@`) or mobile (10–15 digits, optional `+`). Stored in its own column (`users.email` or `users.mobile`); the other is NULL. Both columns are UNIQUE.
- **Password**: bcrypt-hashed (10 rounds). Min 8 chars, must include a letter and a digit.
- **Session**: 32-byte random hex token in `sessions` table mirrored to a signed httpOnly cookie `hf_sid`. TTL via `SESSION_TTL_DAYS` (default 7).
- **Gate**: `GET /` and `/index.html` redirect unauthenticated visitors to `/login.html`. All `/api/convert/*` reject with 401 if no session.

## API

### Auth
- `POST /api/auth/register` — `{ identifier, password }` → `201 { user }` + cookie
- `POST /api/auth/login` — `{ identifier, password }` → `200 { user }` + cookie
- `POST /api/auth/logout` — clears cookie
- `GET  /api/auth/me` — `{ user }` or 401

### Conversion (auth required) — returns JSON metadata, not the binary
Each call saves the output under `backend/data/files/{user_id}/<uuid>.<ext>` and inserts a row into the `conversions` table. **Width, height, and durationSec are all optional** — if omitted the server analyzes the rendered page (body bounding rect for dimensions, scan of CSS `animation-*` + transitions + Web Animations API for duration) and uses the detected values. The response is the metadata + URLs for preview/download/full-page view:

- `POST /api/convert/analyze` — `{ html, css?, js? }` → `{ width, height, durationSec, detectedAnimation }` (no conversion, just measurement — used by the frontend "Detect from code" button)
- `POST /api/convert/jpg` — `{ html, css?, js?, width?, height?, fullPage? }` → `201 { id, format, width, height, fileSize, createdAt, fileUrl, downloadUrl, previewUrl, ... }`
- `POST /api/convert/mp4` — `{ html, css?, js?, durationSec?, width?, height?, fps? }` → same shape
- `POST /api/convert/upload-jpg` — multipart `file=<html>` (+ optional dims) → same shape (`source: "upload"`)
- `POST /api/convert/upload-mp4` — multipart `file=<html>` (+ optional duration/dims/fps) → same shape

### History (auth required)
- `GET /api/history` — `{ conversions: [...] }`, newest first, limit 100
- `GET /api/history/:id/file` — streams the file inline (preview); with `?download=1` forces a download
- `DELETE /api/history/:id` — removes both the row and the on-disk file

### Preview page (auth required)
- `GET /preview/:id` — server-rendered HTML page that shows the user's saved file fullscreen with a title bar (back-to-app link, metadata, Download button). Opened in a new tab from the main app and from history cards. Implemented as a small string template in `backend/src/routes/preview.js` — no inline binary, the page just loads `/api/history/:id/file`.

## Running locally

```bash
cd backend
npm install
copy .env.example .env       # Windows  (or: cp .env.example .env)
npm start                    # → http://localhost:3000
```

Browser → redirected to `/login.html` → "Create an account" → home page.

## Conventions for Claude

- **Confirm before reshuffling the layout.** This project has flipped between single-file (`app.js`) and split (`backend/`+`frontend/`) twice already. Before refactoring the folder structure, ask. See [.claude/memory/layout_history.md](.claude/memory/layout_history.md).
- **Auth lives in `backend/src/routes/auth.js`** — keep it cohesive; don't sprinkle auth checks across modules. Route-level guards are `requireAuthJson` (API) and `requireAuthHtml` (pages).
- **Never commit `backend/.env`** or the SQLite file in `backend/data/`. Both are gitignored.
- **Validation is duplicated client + server.** Client (`frontend/js/validators.js`) is for UX; server (`backend/src/validators.js`) is the source of truth. Keep them in sync but trust only the server.
- **Don't store passwords plaintext, ever.** Only bcrypt hashes go in `users.password_hash`. Don't log passwords or hashes.
- **Keep `backend/src/converter.js` pure.** No Express imports, no auth coupling.
- **MP4 capture is deterministic, not real-time.** `renderMp4` virtualises `Date.now` / `performance.now` / `requestAnimationFrame`, pauses CSS animations, and seeks each frame via negative `animation-delay` + `getAnimations()` + `setCurrentTime()` before screenshotting and piping to FFmpeg. Don't reintroduce `puppeteer-screen-recorder` — see [.claude/memory/mp4_recording.md](.claude/memory/mp4_recording.md).
- **Frontend has no build step.** Plain HTML/CSS/JS only. Don't introduce React, Vue, or bundlers.
- **Test on Windows.** Use cross-platform paths (`path.join`/`path.resolve`).
- **Don't add comments explaining WHAT.** Only WHY when non-obvious.
