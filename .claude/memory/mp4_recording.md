---
name: mp4-recording
description: MP4 uses deterministic frame-by-frame capture — virtual clock + CSS animation-delay seek + getAnimations/setCurrentTime + page.screenshot → ffmpeg-static (libx264). Replaced puppeteer-screen-recorder on 2026-05-17 because it couldn't sync animation start with recording start.
metadata:
  type: project
---

`renderMp4` in `backend/src/converter.js` is deterministic, not real-time. For each output frame:

1. Virtual time is advanced (`window.__hfTick(tMs)` — installed via `evaluateOnNewDocument` before any page script runs). This drives:
   - `Date.now()` and `performance.now()` (overridden to read the virtual clock)
   - `requestAnimationFrame` callbacks (queued and flushed on each tick)
2. CSS animations are paused globally via injected `*, *::before, *::after { animation-play-state: paused !important }` and seeked per-frame with `el.style.animationDelay = "-Xs"`.
3. Web Animations API entries (`document.getAnimations()`) are seeked via `.currentTime = tMs` and `.pause()`.
4. SVG SMIL timelines are seeked via `svg.setCurrentTime(tSec)`.
5. A JPEG screenshot is taken and piped to a long-lived `ffmpeg-static` subprocess via `image2pipe`. FFmpeg encodes H.264 (yuv420p, libx264 ultrafast preset, CRF 18, `+faststart` for streaming).

Defaults (overridable per-request + via env in `.claude/settings.json`):
- viewport: 1280×720 (clamped to even values for yuv420p)
- fps: 30
- codec: libx264, preset: ultrafast, crf: 18

**Why this approach (chosen 2026-05-17, third MP4 iteration):**
- `puppeteer-screen-recorder` (previous library) records in real-time via CDP screencast. Animations that started during `setContent` had already played some frames before recording began, so the captured video missed the opening of every animation. It also dropped frames under load, producing inconsistent timing.
- Deterministic capture guarantees: animation starts at exactly frame 0 of the video; frame count = `fps × durationSec`; output is independent of CPU speed and screenshot latency.

**How to apply:**
- Validate `durationSec`: 1 ≤ d ≤ 30, reject otherwise.
- Don't accept arbitrary FFmpeg flags from the request body — that's RCE.
- Width/height are clamped to even (yuv420p requires even dimensions).
- If the user wants WebGL/Canvas animations: those typically use `requestAnimationFrame`, which the virtual clock drives — should work. If a canvas animation uses real `Date.now()` *without* going through the overrides (e.g., it called and cached `Date.now` early), it won't sync. Hard to fix without a custom build.
- Don't reintroduce `puppeteer-screen-recorder` — the dep was removed.
- Related: [[tech-stack]], [[project-scope]].
