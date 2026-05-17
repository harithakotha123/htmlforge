# Conversion pipeline

**Code:**
- [`backend/src/converter.js`](../../backend/src/converter.js) — Puppeteer + FFmpeg rendering
- [`backend/src/htmlBuilder.js`](../../backend/src/htmlBuilder.js) — Inlines CSS/JS into HTML

## HTML builder — `buildInlineHtml({ html, css, js })`

Returns a single self-contained HTML document. Behaviour:

- **Full doc?** If `html` starts with `<!doctype` or contains `<html ...>`, the input is treated as a full document. `<style>{css}</style>` is injected before `</head>` (or after `<html>` if no head); `<script>{js}</script>` is injected before `</body>` (or appended).
- **Fragment?** Otherwise, the input is wrapped in a minimal `<!doctype html><html><head>…</head><body>{html}</body></html>` template with reset `<style>html,body{margin:0;padding:0}</style>` before any user CSS.
- **JS escape:** `</script` sequences inside the user JS are rewritten to `<\/script` so they don't terminate the inlined `<script>` block. Other XSS vectors are out of scope — by design, this app trusts the user's HTML/JS (it's their own).

## JPG render — `renderJpg(fullHtml, { width, height, fullPage?, abortCtx? })`

1. Launch headless Chrome (`launchBrowser()` flags: `--no-sandbox`, `--disable-setuid-sandbox`, `--disable-dev-shm-usage`, `--autoplay-policy=no-user-gesture-required`, `--force-device-scale-factor=1`).
2. New page, set viewport to `width × height`.
3. `page.setContent(fullHtml, { waitUntil: 'networkidle0', timeout: 30s })`.
4. `page.screenshot({ type: 'jpeg', quality: 90, fullPage })` → Buffer.
5. Close browser via `closeBrowser` (graceful close with a 2 s deadline, then SIGKILL).

Abort: if `ctx.aborted` becomes true between any two `await` points, `abortErr()` is thrown. `ctx.abort()` (set right after launch) calls `killBrowser(browser)` which uses `browser.process().kill('SIGKILL')` so the Chrome process tree dies immediately.

## MP4 render — `renderMp4(fullHtml, { width, height, fps, durationSec, abortCtx? })`

**Deterministic, frame-by-frame.** Animations are guaranteed to start at frame 0 of the video.

### Phase 1 — Set up

- Clamp `width` and `height` to even (yuv420p requires even dims).
- `totalFrames = round(durationSec * fps)`.
- Create a temp dir under `os.tmpdir()/htmlforge-XXXX`.
- Launch Chrome.

### Phase 2 — Inject the virtual clock (before page scripts run)

```js
await page.evaluateOnNewDocument(() => {
  const __hf = { nowMs: 0, rafQueue: [], rafId: 0 };
  Date.now           = () => Math.floor(__hf.nowMs);
  performance.now    = () => __hf.nowMs;
  window.requestAnimationFrame = (cb) => { ... queue ... };
  window.cancelAnimationFrame  = (id) => { ... filter ... };
  window.__hfTick    = (newMs) => { ... advance time + flush rAF queue ... };
});
```

This makes time deterministic per frame.

### Phase 3 — Load + pause animations

- `page.setContent(fullHtml, { waitUntil: 'networkidle0' })`.
- Inject `*, *::before, *::after { animation-play-state: paused !important }` so CSS animations don't advance on their own.

### Phase 4 — Capture each frame to disk

For each `frame ∈ [0, totalFrames)`:

1. `await page.evaluate((tMs, tSec) => { ... }, tMs, tSec)`:
   - Calls `window.__hfTick(tMs)` — advances virtual time, flushes rAF queue.
   - For every element with a CSS `animation-name`: `el.style.animationDelay = "-{tSec}s"` (seeks the animation by treating it as having already played that much).
   - For every `document.getAnimations()` entry: `a.currentTime = tMs; a.pause()`.
   - For every `<svg>`: `setCurrentTime(tSec)` (SMIL timelines).
2. `page.screenshot({ type: 'jpeg', quality: 92, path: tmpDir/frame_NNNNNN.jpg })`.
3. After every frame, check `ctx.aborted` at the loop top; throw `abortErr()` if true.

### Phase 5 — Encode

- Close the browser first (free RAM before encoding).
- `spawn(ffmpegPath, ['-y', '-framerate', fps, '-i', framePattern, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outFile])`.
- Wait for FFmpeg to exit. If `ctx.aborted` fired during encode, the abort hook SIGKILLs the FFmpeg process and the `runFfmpeg()` promise resolves silently (so the route's `catch` can short-circuit).
- Read `outFile` and return the Buffer.

### Phase 6 — Cleanup (always)

- `await closeBrowser(browser)` — idempotent.
- SIGKILL ffmpeg if still alive.
- `fs.rmSync(tmpDir, { recursive: true, force: true })` — wipes the frame JPEGs.

## Analyze — `analyzePage(fullHtml)`

Used to auto-detect dimensions and duration when the user didn't supply them. Returns `{ width, height, durationSec, detectedAnimation }`.

- Launches a fresh Chrome at 1920×1080.
- Dimensions: `body.getBoundingClientRect()` with fallback to `scrollWidth/scrollHeight`. Clamped to 64–3840 and snapped to even.
- Duration: scans every element's computed `animation-name/-duration/-delay/-iteration-count` and `transition-duration/-delay`, plus `document.getAnimations()` timing. `infinite` iteration is counted as 1 cycle. Default 5 s if nothing detected. Clamped to 1–30.

## Why file-based frames (not stdin pipe)?

An earlier revision piped JPEG frames into `ffmpeg.stdin`. On Windows it deadlocked: the pipe's high-water mark filled after a couple of frames, `write()` returned `false`, and `stdin.once('drain')` never fired. Switching to **file-based frames** (each `page.screenshot({ path })` writes a numbered JPEG; FFmpeg reads the sequence) eliminated the deadlock and is also more debuggable (you can `ls` the temp dir mid-render).

## Tests

Covered by [`backend/tests/html-builder.test.js`](../../backend/tests/html-builder.test.js) (unit) and [`backend/tests/convert-smoke.test.js`](../../backend/tests/convert-smoke.test.js) (one real JPG end-to-end). See [testing.md](testing.md).
