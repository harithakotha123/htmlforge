# Authentication & sessions

**Code:**
- [`backend/src/middleware/requireAuth.js`](../../backend/src/middleware/requireAuth.js)
- [`backend/src/routes/auth.js`](../../backend/src/routes/auth.js)

## Password storage

- `bcryptjs` (pure JS — no native build).
- Cost factor: **10** (≈ 100 ms per hash on a 2020 laptop).
- Hash is stored in `users.password_hash`. Plain passwords are never logged.

## Session storage

- 32-byte random hex token (`crypto.randomBytes(32).toString("hex")`).
- Stored in the `sessions` table (`id, user_id, expires_at, created_at`).
- Mirrored to a **signed httpOnly cookie** named `hf_sid`.

**Cookie attributes:**

| Attribute | Value |
| --------- | ----- |
| `httpOnly` | `true` (always) |
| `signed` | `true` (signed with `SESSION_SECRET`) |
| `sameSite` | `lax` |
| `secure` | `process.env.COOKIE_SECURE === "true"` (set in prod; off for plain `http://localhost`) |
| `maxAge` | `SESSION_TTL_DAYS * 24 * 60 * 60 * 1000` (default 7 days) |
| `path` | `/` |

## Middleware

### `attachUser(req, res, next)`

Reads the signed cookie, looks up the session, and (if active) attaches `req.session = { sid, user }` and `req.user = { id, email, mobile, username }`. Never throws — just leaves them undefined if no/expired session. Always called early in the middleware chain.

### `requireAuthJson(req, res, next)`

For API routes. Returns `401 { error: "Not authenticated" }` if `req.user` is missing.

### `requireAuthHtml(req, res, next)`

For page routes (`/`, `/preview/:id`). Returns `302 → /login.html` if `req.user` is missing.

## Routes

### `POST /api/auth/register`

**Body:** `{ username, identifier, password }`.

1. `validateRegister(body)` → 400 if invalid.
2. `findUserByUsername(username)` → 409 `Username already taken` if exists.
3. `findUserByIdentifier({ email | mobile })` → 409 `Email already registered` or `Mobile already registered` if exists.
4. `bcrypt.hash(password, 10)`.
5. `createUser({ ... })`.
6. `issueSession(res, user.id)` — generates SID, inserts session, sets cookie.
7. Returns `201 { user: { id, email, mobile, username } }`.

### `POST /api/auth/login`

**Body:** `{ identifier, password }`.

1. `validateLogin(body)` → 400 if invalid.
2. `findUserByIdentifier(...)` — same error for "no user" and "wrong password" to prevent enumeration.
3. `bcrypt.compare(password, hash)`.
4. On success: `issueSession(res, user.id)`, return `200 { user }`.
5. On failure: `401 { error: "Invalid credentials" }`.

### `POST /api/auth/logout`

- If `req.session` is set, `deleteSession(req.session.sid)`.
- `res.clearCookie("hf_sid", { ...cookieOptions(), maxAge: 0 })`.
- Returns `200 { ok: true }`.

Safe to call without a session (it's idempotent).

### `GET /api/auth/me`

- Returns `200 { user }` if authenticated.
- Returns `401 { error: "Not authenticated" }` otherwise.

## Threat model — covered

| Threat | Mitigation |
| ------ | ---------- |
| Password DB leak | bcrypt cost 10 (slow brute-force) |
| Session hijack via XSS | `httpOnly` cookie — JS can't read it |
| Session hijack via MITM | `secure=true` in prod (HTTPS-only) |
| CSRF | `sameSite=lax` cookie blocks cross-site POSTs |
| Cookie tampering | Cookies are signed; cookie-parser rejects bad sigs |
| Identifier enumeration on login | Same error for "no user" and "wrong password" |
| Cross-user data access | Every query filters by `req.user.id` |

## Threat model — not covered

| Threat | Status |
| ------ | ------ |
| Rate limiting (login brute force) | Out of scope; add `express-rate-limit` for prod |
| 2FA | Not implemented |
| Password reset | Not implemented (no email/SMS channel) |
| Email/SMS verification | Not implemented |
| Account deletion endpoint | Not implemented |

## Tests

[`backend/tests/auth-routes.test.js`](../../backend/tests/auth-routes.test.js) covers registration validation, duplicate detection, login success/failure, `/me` with and without cookie, logout, and session expiry semantics.
