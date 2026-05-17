---
name: tech-stack
description: Node.js + Express + Puppeteer + ffmpeg-static, vanilla HTML/CSS/JS frontend. Decided 2026-05-17.
metadata:
  type: project
---

Stack chosen on 2026-05-17:
- Backend: Node.js (>=18) + Express 4
- Browser: Puppeteer 22+
- Video: `puppeteer-screen-recorder` piping into `ffmpeg-static`
- Uploads: `multer` (in-memory storage)
- Frontend: vanilla HTML/CSS/JS, served as static files from `public/`

**Why:** User picked "Node.js + Express + Puppeteer" over Python/Playwright and Next.js when offered the choice. Puppeteer is the most reliable headless-Chrome path on Windows and the recorder lib already pipes into FFmpeg cleanly.

**How to apply:**
- Don't introduce React, Vue, or a build step on the frontend without asking. The frontend lives as static HTML/CSS/JS files in `frontend/` served by Express from the backend.
- Don't swap Puppeteer for Playwright — they're equivalent in capability but mixing them adds 200MB+ of Chromium downloads.
- Keep `backend/src/converter.js` free of Express imports so it could be reused from a CLI later.
- If video encoding gets slow, the lever is FFmpeg preset/CRF, not switching libraries.
- Related: [[project-scope]], [[mp4-recording]], [[layout-history]].
