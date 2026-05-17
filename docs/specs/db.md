# Database

**Code:** [`backend/src/db.js`](../../backend/src/db.js)
**Engine:** SQLite via `better-sqlite3` (synchronous), WAL mode, foreign keys enforced.

## Tables

### `users`
| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT | — |
| `email` | TEXT UNIQUE | nullable; lowercased on the way in |
| `mobile` | TEXT UNIQUE | nullable; digits-only with optional `+` |
| `username` | TEXT UNIQUE | required on new rows; nullable on legacy rows; lowercased; matches `^[a-z][a-z0-9._-]{2,29}$` |
| `password_hash` | TEXT NOT NULL | bcrypt, cost 10 |
| `created_at` | TEXT NOT NULL DEFAULT `datetime('now')` | UTC |

**Invariants:**
- Exactly one of `email`/`mobile` is set per row (enforced at validator level, not DB-level).
- `username` is required for any row created via the current register flow. Pre-migration rows may have `username = NULL`; they can still authenticate via email/mobile and the home page falls back to email/mobile for display.

**Migration:** an idempotent `ALTER TABLE users ADD COLUMN username TEXT` runs at boot if the column is missing, followed by `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username)`.

### `sessions`
| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | TEXT PRIMARY KEY | 64-hex-char random token |
| `user_id` | INTEGER NOT NULL REFERENCES `users(id)` ON DELETE CASCADE | — |
| `expires_at` | TEXT NOT NULL | UTC, `YYYY-MM-DD HH:MM:SS` |
| `created_at` | TEXT NOT NULL DEFAULT `datetime('now')` | — |

**Indexes:** `idx_sessions_user(user_id)`, `idx_sessions_exp(expires_at)`.

**Cleanup:** expired sessions are purged hourly via `setInterval(purgeExpiredSessions, 60 * 60 * 1000).unref()`.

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
| `created_at` | TEXT NOT NULL DEFAULT `datetime('now')` | — |

**Index:** `idx_conv_user(user_id, created_at DESC)`.

## Module exports

The module exposes typed helpers around prepared statements:

| Function | Purpose |
| -------- | ------- |
| `createUser({ email, mobile, username, password_hash })` | Insert user; throws on UNIQUE violation. |
| `findUserByIdentifier({ email, mobile })` | Returns row or undefined. |
| `findUserByUsername(username)` | Returns row or undefined. |
| `findUserById(id)` | Returns row (id, email, mobile, username, created_at). |
| `createSession({ id, user_id, expiresAt })` | Inserts session row. |
| `findActiveSession(id)` | Returns row joined with user fields if not expired. |
| `deleteSession(id)` | Removes session. |
| `purgeExpiredSessions()` | Bulk delete of expired sessions. |
| `saveConversion({ user_id, format, width, height, durationSec, fps, source, buffer })` | Writes the file under `data/files/{user_id}/<uuid>.<ext>`, inserts the DB row, returns a DTO. |
| `listConversionsForUser(userId, limit = 50)` | Newest first, limit applied. |
| `getConversionForUser(id, userId)` | Returns row or undefined (cross-user query yields undefined). |
| `deleteConversionForUser(id, userId)` | Removes row + on-disk file; returns boolean. |
| `conversionFilePath(userId, fileName)` | Absolute path for serving. |

## File layout on disk

```
data/                          ← DB_PATH parent
├── htmlforge.db               ← SQLite file (WAL files alongside in WAL mode)
└── files/
    ├── 1/                     ← user_id = 1
    │   ├── <uuid>.jpg
    │   └── <uuid>.mp4
    └── 2/
        └── <uuid>.jpg
```

Cross-user access is impossible at the route layer (every query filters by `req.user.id`), and the on-disk path is derived purely from `(user_id, file_name)` — no client-controlled path segments.

## Configuration

`DB_PATH` env (default `./data/htmlforge.db`, relative to `backend/`). Absolute paths also work — `path.resolve(__dirname, "..", abs)` lets `abs` win.
