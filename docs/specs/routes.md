# HTTP routes

This spec covers the conversion, history, and preview routes. Auth routes are in [auth.md](auth.md).

## Convert — `/api/convert/*`

**Code:** [`backend/src/routes/convert.js`](../../backend/src/routes/convert.js)

All four convert endpoints require auth, validate input, **optionally auto-detect** dims/duration, save the file to disk, insert a `conversions` row, and return the metadata. The actual binary is fetched separately via `/api/history/:id/file`.

### Shared per-request abort context

Every convert route opens a `makeAbortCtx(req, res)`:

```js
function makeAbortCtx(req, res) {
  const ctx = { aborted: false, abort: null };
  res.on("close", () => {
    if (res.writableEnded) return;     // normal completion
    ctx.aborted = true;
    if (typeof ctx.abort === "function") {
      try { ctx.abort(); } catch (_) {}
    }
  });
  return ctx;
}
```

- The listener is on **`res.on("close")`** — not `req.on("close")`, which would fire as soon as the body finishes streaming in.
- `ctx.abort` is set by the renderer (`renderJpg`/`renderMp4`) once it has a browser/ffmpeg handle. When fired, it SIGKILLs both.
- Routes check `if (isAbort(err, ctx)) return` in their catch and `if (ctx.aborted) return` after the await, so they don't try to write to a closed connection.

### `POST /api/convert/analyze`

**Body:** `{ html, css?, js? }`.

Returns suggested dims/duration from `analyzePage` (see [converter.md](converter.md)). No file written, no DB row inserted.

**Response:** `{ width, height, durationSec, detectedAnimation }`.

### `POST /api/convert/jpg`

**Body:** `{ html, css?, js?, width?, height?, fullPage? }`.

- `width`, `height` optional → auto-detect when absent.
- `fullPage: true` captures the whole scroll height (else just the viewport).

**Response (201):** see DTO below.

### `POST /api/convert/mp4`

**Body:** `{ html, css?, js?, durationSec?, width?, height?, fps? }`.

- All three of `width`, `height`, `durationSec` optional → auto-detect when absent.
- `fps` defaults to `HTMLFORGE_DEFAULT_FPS` (30). Clamped to 10–60.
- `durationSec` clamped to 1–30.

**Response (201):** see DTO below.

### `POST /api/convert/upload-jpg` and `POST /api/convert/upload-mp4`

Same as the above but multipart, with a `file` field containing the HTML (≤ 10 MB). Source is recorded as `"upload"` in the DB.

### Server-side clamps (all routes)

| Input | Range |
| ----- | ----- |
| width, height | 64–3840 px, rounded to nearest even (yuv420p) |
| durationSec | 1–30 |
| fps | 10–60 |
| Multipart file | ≤ 10 MB (Multer 413) |

### DTO returned on success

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

## History — `/api/history`

**Code:** [`backend/src/routes/history.js`](../../backend/src/routes/history.js)

All endpoints require auth. Every query filters by `req.user.id` — cross-user access is impossible.

### `GET /`

Returns the user's conversions, newest first, hard limit 100:

```json
{ "conversions": [ {...DTO...}, ... ] }
```

### `GET /:id/file`

Streams the binary file.

- `Content-Type`: `image/jpeg` or `video/mp4` from the DB row.
- `Content-Disposition: inline; filename="htmlforge-{ts}.{ext}"` by default.
- `?download=1` switches to `attachment` (forces browser download).
- `Cache-Control: private, max-age=300`.
- Returns **404** if the row doesn't exist or belongs to another user, **410** if the row exists but the on-disk file is missing, **400** for malformed id.

### `DELETE /:id`

Removes the row and the file on disk. Returns **204** on success, **404** if the row doesn't exist or isn't owned by `req.user`.

## Preview page — `/preview/:id`

**Code:** [`backend/src/routes/preview.js`](../../backend/src/routes/preview.js)

A server-rendered HTML page (not JSON) that loads `/api/history/:id/file` in a fullscreen viewer with:

- A back link to `/`
- A metadata line (`MP4 • 480×270 • 3s @ 30 fps • 73 KB • from pasted code`)
- A Download button (`?download=1`)

**Auth:** `requireAuthHtml` — unauthenticated visitors get a 302 to `/login.html`.

**Escaping:** all interpolated values are passed through `escapeHtml()`.

## Tests

- [`backend/tests/history-routes.test.js`](../../backend/tests/history-routes.test.js) covers list/get/delete with cross-user isolation, plus the 404/410/400 edge cases.
- [`backend/tests/convert-smoke.test.js`](../../backend/tests/convert-smoke.test.js) does one real JPG conversion to prove the pipeline.

See [testing.md](testing.md).
