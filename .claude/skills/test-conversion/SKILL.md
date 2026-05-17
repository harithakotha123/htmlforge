---
name: test-conversion
description: Run a quick end-to-end smoke test of HTMLForge — boots the server, hits /api/convert/jpg with sample HTML, verifies a non-empty JPEG comes back, then shuts down. Use this whenever the converter or server code changes, to confirm nothing is broken before handing back to the user.
---

# test-conversion

## When to use

After any change to `backend/src/converter.js`, `backend/src/htmlBuilder.js`, `backend/server.js`, the auth/convert routes, or `backend/package.json`. Run this before reporting work as done.

## Steps

1. **Boot the server in the background.**
   ```bash
   npm start
   ```
   Use `run_in_background: true` so it doesn't block.

2. **Wait for the server to be ready** by polling `http://localhost:3000/health` until it returns 200 (use Monitor or a short `until` loop — do NOT use long sleeps).

3. **Hit the JPG endpoint** with a tiny sample payload:
   ```bash
   curl -X POST http://localhost:3000/api/convert/jpg \
     -H "Content-Type: application/json" \
     -d "{\"html\":\"<h1>hi</h1>\",\"css\":\"h1{color:red}\",\"js\":\"\"}" \
     --output test-output.jpg
   ```

4. **Verify the file is a real JPEG** — non-zero size, and the first two bytes are `FF D8` (JPEG SOI marker).

5. **Kill the server** (TaskStop on the background task) and **delete `test-output.jpg`**.

## Failure modes to watch for

- Puppeteer fails to launch on Windows → usually a missing Chromium download. Re-run `npx puppeteer browsers install chrome`.
- FFmpeg path errors when the MP4 endpoint runs → confirm `ffmpeg-static` is installed and the path is being passed into `puppeteer-screen-recorder`.
- Port 3000 already in use → fail loudly, don't silently pick another port.
