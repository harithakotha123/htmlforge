---
name: history-and-preview
description: Every conversion is persisted server-side (DB row + file on disk). Convert endpoints return JSON metadata; the actual file is fetched from /api/history/:id/file. Frontend shows a preview before the user clicks Download.
metadata:
  type: project
---

Added on 2026-05-17 (fourth feature iteration).

**Data model:**
- `conversions` table: `id, user_id, format ('jpg'|'mp4'), width, height, duration_sec, fps, source ('paste'|'upload'), file_name, file_size, created_at`.
- Files live at `backend/data/files/{user_id}/{uuid}.{ext}`. The user dir is created on first save. Gitignored.

**Convert flow:**
1. `POST /api/convert/*` (paste or upload) returns `201 { id, fileUrl, downloadUrl, ... }` — JSON metadata, NOT the binary.
2. Frontend uses `fileUrl` to render `<img>`/`<video>` for in-page preview.
3. Frontend Download button is just `<a href={downloadUrl} download>` — clean browser-native download.

**History flow:**
- `GET /api/history` lists user's conversions (newest first, limit 100).
- `GET /api/history/:id/file` streams the file. `Content-Disposition: inline` by default; `?download=1` switches to `attachment`.
- `DELETE /api/history/:id` removes the row and the file on disk.
- All routes go through `requireAuthJson`; ownership is enforced by `WHERE user_id = ?` in every query.

**Why this shape:**
- User wanted to preview before downloading and see past interactions in a separate tab. Returning JSON + fetching the file separately gives both for free: the same URL is used for the preview, the download, and the modal in History.
- Auto-download (the previous behaviour) is removed — never trigger a save without the user clicking Download.

**How to apply:**
- Never let one user's id appear in another user's `fileUrl` — the file route always filters by `req.user.id`. Keep it that way.
- If adding bulk delete or storage caps, do them in `backend/src/routes/history.js` and the corresponding helpers in `db.js`. Don't sprinkle file IO around.
- Don't try to inline file bytes in the convert response (base64) — it bloats payloads and breaks browser caching of `<video>` ranges. Always go via the URL.
- The frontend caches the history list in `historyCache`; when an item is deleted from the modal, update the cache + re-render instead of refetching.
- Related: [[project-scope]], [[auth-design]], [[mp4-recording]].
