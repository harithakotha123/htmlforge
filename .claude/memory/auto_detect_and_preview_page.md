---
name: auto-detect-and-preview-page
description: Dimensions and duration are auto-detected from the rendered HTML via Puppeteer (body bounding rect + CSS animation/transition timing scan). Preview opens in a dedicated /preview/:id page rather than an inline modal. Color theme is indigo/violet.
metadata:
  type: project
---

Added on 2026-05-17 (fifth feature iteration).

**Auto-detect:**
- New `analyzePage(fullHtml)` in `backend/src/converter.js` launches Puppeteer, loads the HTML in a 1920×1080 viewport, and measures:
  - **Dimensions**: max of body's `getBoundingClientRect()` and scroll dimensions (falls back to scroll if body has no natural size). Clamped to even values in [64, 3840] for yuv420p compatibility.
  - **Duration**: scans every element's computed `animation-name`/`-duration`/`-delay`/`-iteration-count` and `transition-duration`/`-delay`, plus `document.getAnimations()` for Web Animations API entries. `infinite` iteration counts as 1. Default 5s if nothing detected.
- Exposed via `POST /api/convert/analyze` (no conversion, just measurement) and implicitly used by every `/api/convert/*` endpoint: when `width`/`height`/`durationSec` are absent from the request, the server runs analyze first and substitutes the detected values.
- Frontend has a "Detect from code" button that calls analyze and writes the values into hint text below each input. Inputs themselves stay empty so the server keeps its single source of truth.

**Preview page:**
- New `GET /preview/:id` route in `backend/src/routes/preview.js` returns a small server-rendered HTML page that loads `/api/history/:id/file` in a fullscreen viewport with a Download button. Auth-gated by `requireAuthHtml` — unauthenticated users get redirected to `/login.html`.
- The frontend's "Open preview" buttons (on the summary card after convert, and on each history tile) link to `/preview/:id` with `target="_blank"`. No inline modal anywhere.

**Color theme:**
- Replaced the orange palette (`#ff6b3d` / `#ffb267`) with indigo `#6366f1` and a lighter indigo `#818cf8` (Tailwind indigo-500/400). Accent-soft is `rgba(99, 102, 241, 0.14)`. Glow shadows use the indigo at ~30% alpha.
- Background gradients in `body` use indigo at low alpha for a calm, modern dev-tool feel.
- Format-badge colors: JPG = info-blue `#60a5fa`, MP4 = indigo (matches the accent).

**Per-card delete:**
- Each history tile now has a trash button absolutely positioned at top-right, hidden by default and revealed on hover/focus via opacity + scale transition. Click → `confirm()` → `DELETE /api/history/:id` → cache-update + re-render. No modal involved.

**Why this shape:**
- User wanted dimensions/duration to be "by default in auto based on html code" but "editable if needed" — so the server is authoritative (always validates/clamps) but never *requires* the values. Frontend hints make the auto behaviour visible without forcing a round-trip before submission.
- User wanted preview "open in a new tab in the application and viewable clearly" — a dedicated page beats a cramped modal for inspecting MP4 motion at full size.
- User wanted "decent and professional" colors, away from orange — indigo/violet is the safe modern dev-tool palette (Linear, Stripe, Vercel-adjacent).

**How to apply:**
- Don't put `auto`/`null` in the database for dimensions or duration — only persist the resolved numeric values. The DB is the historical truth, not the request shape.
- If detection is slow (it does a full Puppeteer load), consider caching the last analyze result client-side per-textarea hash. Currently we don't bother.
- The preview page is intentionally simple HTML — don't bolt on a SPA. If you need richer controls (frame stepping, etc.), build it as a separate route or skill.
- Related: [[history-and-preview]], [[mp4-recording]], [[tech-stack]].
