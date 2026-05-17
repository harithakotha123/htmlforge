# HTMLForge

Turn HTML / CSS / JS into a downloadable **JPG screenshot** or **MP4 video** — locally, with accounts, sessions, and a SQLite-backed user store.

```
┌────────────────┐    ┌────────────────┐    ┌────────────────┐    ┌────────────────┐
│  Sign up /     │ ─► │  Paste or      │ ─► │  Headless      │ ─► │  Download .jpg │
│  Sign in       │    │  upload HTML   │    │  Chrome + FFmpeg│   │  or .mp4       │
└────────────────┘    └────────────────┘    └────────────────┘    └────────────────┘
```

## Quick start

```bash
cd backend
npm install
copy .env.example .env       # Windows
# cp .env.example .env       # macOS / Linux
npm start
```

Then open **http://localhost:3000** → you'll land on the **sign-in page**. Create an account (email *or* mobile + password) and you're in.

> First `npm install` pulls Chromium (~170 MB) and a static FFmpeg binary (~70 MB). Subsequent runs are instant.

## Project layout

```
htmlforge/
├── backend/        ← Node + Express + SQLite + Puppeteer (the server)
│   ├── .env / .env.example
│   ├── server.js
│   ├── data/       ← SQLite database (gitignored)
│   └── src/
└── frontend/       ← Vanilla HTML/CSS/JS pages and assets
    ├── index.html        (auth-gated home)
    ├── login.html
    └── register.html
```

See [CLAUDE.md](CLAUDE.md) for the full architecture.

## Auth & validation

- **Identifier**: email (must contain `@`, basic format check) **or** mobile (10–15 digits, optional `+`).
- **Password**: 8–128 chars, must contain at least one letter and one digit.
- **Sessions**: signed, httpOnly cookie (`hf_sid`). Default TTL **7 days**, configurable via `SESSION_TTL_DAYS`.

Validation runs on both sides: the frontend (`frontend/js/validators.js`) gives instant feedback; the backend (`backend/src/validators.js`) is the source of truth.

## Environment variables

All live in `backend/.env` (see `backend/.env.example` for the full list):

| Var | Default | What it does |
| --- | ------- | ------------ |
| `PORT` | `3000` | HTTP port |
| `DB_PATH` | `./data/htmlforge.db` | SQLite file (relative to `backend/`) |
| `SESSION_SECRET` | *(required)* | Cookie signing secret. Generate with `openssl rand -hex 32`. |
| `SESSION_TTL_DAYS` | `7` | Session lifetime |
| `COOKIE_SECURE` | `false` | Set `true` only when serving over HTTPS |
| `HTMLFORGE_DEFAULT_WIDTH` / `_HEIGHT` / `_FPS` | `1280` / `720` / `30` | Render defaults |

## API

All conversion endpoints **require an authenticated session** (401 otherwise).

### Auth
| Method | Path | Body | Returns |
| ------ | ---- | ---- | ------- |
| POST | `/api/auth/register` | `{ identifier, password }` | `201 { user }` + sets cookie |
| POST | `/api/auth/login` | `{ identifier, password }` | `200 { user }` + sets cookie |
| POST | `/api/auth/logout` | — | `{ ok: true }` + clears cookie |
| GET  | `/api/auth/me` | — | `{ user }` or `401` |

### Conversion
| Method | Path | Body | Returns |
| ------ | ---- | ---- | ------- |
| POST | `/api/convert/jpg` | `{ html, css?, js?, width?, height?, fullPage? }` | `image/jpeg` |
| POST | `/api/convert/mp4` | `{ html, css?, js?, durationSec, width?, height?, fps? }` | `video/mp4` |
| POST | `/api/convert/upload-jpg` | multipart: `file=<html>`, `width?`, `height?` | `image/jpeg` |
| POST | `/api/convert/upload-mp4` | multipart: `file=<html>`, `durationSec`, `width?`, `height?`, `fps?` | `video/mp4` |
| GET  | `/health` | — | `{ ok: true }` |

Example with `curl` (logs in, stores cookie, then converts):

```bash
curl -c cookies.txt -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d "{\"identifier\":\"me@example.com\",\"password\":\"hunter2A\"}"

curl -b cookies.txt -X POST http://localhost:3000/api/convert/jpg \
  -H "Content-Type: application/json" \
  -d "{\"html\":\"<h1 style=color:red>Hello</h1>\"}" \
  --output hello.jpg
```

## Limits & defaults

- Upload size: **10 MB**
- MP4 duration: **1–30 sec** (clamped server-side)
- Viewport: **64–3840 px** on each axis
- FPS: **10–60**
- Render defaults: `1280×720 @ 30fps`

## Troubleshooting

- **"Could not find Chromium"** → `cd backend && npx puppeteer browsers install chrome`.
- **`better-sqlite3` build error on Windows** → make sure you're on Node ≥ 18; the package usually ships prebuilt binaries.
- **Cookie not being set in browser** → check `COOKIE_SECURE` is `false` on plain `http://localhost`.
- **Port 3000 already in use** → set `PORT=4000` in `.env`.

## License

MIT.
