---
name: auth-design
description: Auth uses bcryptjs + custom session table in SQLite + signed httpOnly cookie (`hf_sid`). No express-session, no JWT. Identifier is email OR mobile.
metadata:
  type: project
---

Auth implementation chosen 2026-05-17 (second iteration):

- **Password hash:** `bcryptjs` (pure JS, no native build) at 10 rounds.
- **Session store:** custom `sessions` table in SQLite (id, user_id, expires_at). Cleaned up hourly by setInterval.
- **Cookie:** `hf_sid`, signed with `SESSION_SECRET`, httpOnly, `sameSite=lax`, `secure` controlled by `COOKIE_SECURE` env.
- **Identifier:** user picks email *or* mobile at registration. Stored in its own column (the other is NULL). Both columns have UNIQUE constraints. Login dispatches to the right column based on whether the input contains `@`.

**Why:**
- Picked `bcryptjs` over `bcrypt` to avoid node-gyp/native-build issues on Windows that bit earlier installs.
- Picked custom sessions over `express-session` + `connect-sqlite3` to keep deps lean and the auth path easy to audit (~30 lines).
- Picked cookies over JWT-in-localStorage because httpOnly cookies aren't reachable from XSS.

**How to apply:**
- If asked to add password reset: requires a real channel (email/SMS) — surface the dependency before designing.
- If asked to switch hashers: argon2id is the better choice but pulls native bindings. Confirm trade-off first.
- If adding new protected routes: mount `requireAuthJson` for API, `requireAuthHtml` for pages — don't reinvent the check.
- Never accept a user-supplied `user_id` from request body — always derive from `req.user.id`.
- Related: [[project-scope]], [[tech-stack]].
