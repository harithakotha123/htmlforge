# Overview

HTMLForge is a self-hosted web application that takes user-supplied HTML/CSS/JavaScript, renders it in headless Chrome, and returns either a JPG screenshot or an MP4 video that captures the page's animations frame-by-frame. Conversions are persisted per-user; users sign in with a username + email-or-mobile + password.

## End-to-end flow

```
┌────────────┐    ┌────────────┐    ┌─────────────────────┐    ┌──────────────┐    ┌────────────┐
│  Sign up / │ ─► │  Paste or  │ ─► │  Headless Chrome    │ ─► │  SQLite +    │ ─► │  Preview   │
│  Sign in   │    │  upload    │    │  + Virtual clock    │    │  disk file   │    │  in new    │
│            │    │  HTML      │    │  + FFmpeg encode    │    │              │    │  tab + DL  │
└────────────┘    └────────────┘    └─────────────────────┘    └──────────────┘    └────────────┘
```

## Architecture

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

## Tech stack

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
| Tests | `node:test` (built-in) | — | No new deps |

## Project layout

```
htmlforge/
├── backend/
│   ├── server.js                  ← Tiny entry: loads dotenv + listens
│   ├── src/
│   │   ├── app.js                 ← Builds the Express app (used by tests too)
│   │   ├── converter.js           ← Puppeteer + FFmpeg pipeline
│   │   ├── htmlBuilder.js         ← Inlines CSS+JS into HTML
│   │   ├── db.js                  ← SQLite schema + helpers
│   │   ├── validators.js          ← Server-side validation
│   │   ├── middleware/requireAuth.js
│   │   └── routes/{auth,convert,history,preview}.js
│   └── tests/                     ← node:test unit + integration tests
├── frontend/                      ← Vanilla HTML/CSS/JS pages
├── docs/specs/                    ← Per-module specs (this dir)
├── Dockerfile, render.yaml        ← Free-tier Render deploy
├── DEPLOY.md
└── SPECS.md → docs/specs/README.md
```

## Glossary

- **Conversion** — one JPG or MP4 rendered from user-supplied HTML/CSS/JS.
- **Source** — `paste` (textareas) or `upload` (uploaded `.html` file).
- **Virtual clock** — the injected JS shim that makes `Date.now`, `performance.now`, and `requestAnimationFrame` deterministic per frame.
- **Auto-detect** — running `analyzePage` to measure dimensions and animation duration from the rendered page when the user didn't specify them.
- **Abort context** — the per-request `{ aborted, abort }` object that lets the convert routes kill an in-flight Puppeteer + FFmpeg pair when the client disconnects.
