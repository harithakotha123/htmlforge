# Testing

**Test code:** [`backend/tests/`](../../backend/tests/)
**Runner:** Node.js built-in `node:test` — **zero external dependencies**.

## Summary

```
126 tests · 25 suites · 0 failures · ~5.7 s wall time
```

| Suite | Tests | Coverage |
| ----- | ----- | -------- |
| Unit — [validators.test.js](../../backend/tests/validators.test.js) | 38 | `validateUsername`, `normalizeIdentifier`, `validatePassword`, `validateRegister`, `validateLogin` |
| Unit — [html-builder.test.js](../../backend/tests/html-builder.test.js) | 14 | Fragment wrapping, full-doc passthrough, `</script>` escape, edge inputs |
| Unit — [db.test.js](../../backend/tests/db.test.js) | 21 | Users (CRUD + UNIQUE constraints), sessions (TTL), conversions (cross-user ownership, file IO, CHECK constraints) |
| Integration — [auth-routes.test.js](../../backend/tests/auth-routes.test.js) | 22 | Register (validation + duplicates), login (incl. mobile + enumeration safety), `/me`, logout, session swap |
| Integration — [history-routes.test.js](../../backend/tests/history-routes.test.js) | 19 | List ordering, file fetch (inline/attachment), cross-user isolation, delete idempotence, preview page 302/200/404/400 |
| Integration — [convert-routes.test.js](../../backend/tests/convert-routes.test.js) | 11 | Auth-required on every endpoint, 400 on missing body, 413 on > 10 MB upload, dim-clamping surface |
| Smoke — [convert-smoke.test.js](../../backend/tests/convert-smoke.test.js) | 1 | Real Puppeteer JPG round-trip: register → POST `/api/convert/jpg` → fetch file → verify JPEG magic bytes |

## Running

```bash
cd backend
npm test           # everything (~6 s)
npm run test:unit  # validators + htmlBuilder + db (~0.3 s, no I/O)
npm run test:routes # auth + history + convert (~5 s, no Puppeteer)
npm run test:smoke # one real JPG render through HTTP (~2 s, Puppeteer)
```

Each test file owns its own SQLite DB and Express port — they run in parallel without interfering.

## Helpers

- [`tests/helpers/app.js`](../../backend/tests/helpers/app.js): `startApp()` sets a per-file `DB_PATH` to a temp file, requires `createApp()`, and listens on port `0`. Returns `{ app, server, url, dbPath }`. `stopApp(env)` closes the listener and wipes the DB + sidecar files + `data/files/` dir.
- [`tests/helpers/client.js`](../../backend/tests/helpers/client.js): a tiny cookie-jar HTTP client built on Node's global `fetch`. Tracks `Set-Cookie` across requests so `register → /me` flows just work. Supports `json`, `form` (FormData), `raw` (returns the `Response` object).

## Edge cases explicitly tested

### Validation
- Empty / whitespace-only inputs
- Unicode in username (rejected) and password (accepted)
- Length boundaries (3-char and 30-char usernames, 8-char passwords)
- Mobile with spaces, dashes, parens — normalised before validation
- Email without TLD — rejected

### Auth
- Duplicate username (case-insensitive via lowercase normalisation), duplicate email, duplicate mobile → 409
- Login: same `Invalid credentials` message for wrong password vs unknown identifier (no enumeration)
- Tampered cookie signatures rejected by `cookie-parser`
- Logout idempotent without a session
- Same client can register a different user after logout (no session bleed)

### History
- 401 on every endpoint when unauthenticated
- Cross-user file fetch → 404 (not 200, not 403 — same as "doesn't exist")
- Cross-user delete → 404, original row remains
- Malformed id (`abc`) → 400
- Unknown id → 404
- Delete-then-fetch → 404 (idempotent error on already-gone)
- Newest-first ordering preserved
- `?download=1` flips `Content-Disposition` from `inline` to `attachment`

### Conversion
- Auth required on JPG, MP4, analyze, upload-jpg, upload-mp4
- Empty/whitespace HTML → 400
- Missing file on upload → 400
- > 10 MB upload → 413
- Out-of-range dims (99999) are clamped, not 400

### DB
- UNIQUE on `email`, `mobile`, `username` enforced
- Multiple NULL emails are allowed (SQLite convention)
- Session past `expires_at` is excluded from `findActiveSession`
- Conversion `format` CHECK constraint rejects anything outside `('jpg','mp4')`
- Conversion `source` CHECK constraint rejects anything outside `('paste','upload')`
- `deleteConversionForUser` is a no-op when the row belongs to a different user

### Smoke
- Real headless Chrome launches, renders the inline HTML, returns JPEG bytes
- First two bytes of the returned file are `0xFF 0xD8` (JPEG SOI marker)
- History returns the new row after the convert call

## Test isolation guarantees

- Per-file DB: each `*.test.js` calls `startApp()` once, which sets `process.env.DB_PATH` to a unique temp file *before* requiring `db.js`. The module cache ensures only one DB connection per file (so prepared statements work), but across files DBs are independent.
- Random port: `app.listen(0, "127.0.0.1", ...)` gets an ephemeral port — no conflict with port 3000 in dev, no conflict between test files run sequentially.
- Cleanup: `stopApp(env)` deletes the DB, its `-wal`/`-shm` sidecars, and the `files/` directory it created.

## What's NOT tested

- MP4 rendering at scale (only one JPG smoke runs Puppeteer; full MP4 would add ~5–10 s to the suite and isn't the focus today)
- The frontend JavaScript (no headless browser harness for client logic)
- Cancellation during a real Puppeteer render (covered by manual curl `--max-time` testing in `convert-routes.test.js` comments)
- Visual diffs on rendered output (not in scope)

These are intentional trade-offs for a fast, reliable suite. The cancel logic was manually verified end-to-end (see [SPECS commit history](../../)) and is wired through the same code path the route tests exercise.
