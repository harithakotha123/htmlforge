# Frontend

Vanilla HTML/CSS/JS. No bundler, no framework. Browser support: any evergreen browser supporting `fetch`, `backdrop-filter`, signed cookies, and CSS `animation-delay`.

## Files

| Path | Role |
| ---- | ---- |
| [`frontend/index.html`](../../frontend/index.html) | Home: two top-level tabs ("New conversion", "History") with a two-pane workspace |
| [`frontend/login.html`](../../frontend/login.html) | Sign-in form on an animated SVG-pattern background |
| [`frontend/register.html`](../../frontend/register.html) | Sign-up form (username + email-or-mobile + password) |
| [`frontend/css/styles.css`](../../frontend/css/styles.css) | Single stylesheet, indigo/violet palette, masked SVG icons |
| [`frontend/js/api.js`](../../frontend/js/api.js) | `apiJson` (JSON-aware) + `apiBinary` (raw `Response`) |
| [`frontend/js/validators.js`](../../frontend/js/validators.js) | Client mirror of server validators |
| [`frontend/js/app.js`](../../frontend/js/app.js) | Home-page state machine |
| [`frontend/js/login.js`](../../frontend/js/login.js) | Login form submit |
| [`frontend/js/register.js`](../../frontend/js/register.js) | Register form submit |

## Home page flow (`index.html` + `app.js`)

1. **Primary tabs**: "New conversion" / "History" with a live count badge.
2. **Source toggle**: segmented control — Paste code / Upload `.html`. Only one block is enabled at a time; the inactive `<fieldset>` is hidden via `[disabled] { display: none }`.
3. **Editor sub-tabs** (HTML / CSS / JS) within Paste mode. A single `<textarea>` with three switches, content persisted to `state.code = { html, css, js }`. The editor uses a darker `#06080d` background for a "code editor" feel.
4. **Output panel** (right column, 300 px on screens ≥ 960 px): format toggle (JPG/MP4), dimension inputs (placeholder `auto`), duration + fps (MP4 only), "Detect from code" button, Generate button.
5. **Generate**:
   - `state.generating = true` → `<body class="is-generating">` greys out + disables every other interactive surface (tabs, segmented controls, editor, output fields, history cards, sign-out).
   - Generate button hides; a red **Stop** button appears with a live elapsed-time counter (`X.X s`).
   - POST to `/api/convert/*` with a fresh `AbortController().signal`. Clicking Stop calls `currentAbort.abort()` → fetch closes → server sees `res.on('close')` → kills Chrome + FFmpeg.
   - On success: summary card slides in with KV tiles (format, dimensions, duration, size, source, saved-at) and two buttons: **Open preview** (new tab → `/preview/:id`) and **Download** (`?download=1`).
6. **History tab**: filter row (All / JPG / MP4 with live counts) over a grid of tiles. Each tile is an `<a target="_blank">` to its `/preview/:id`. Hovering a tile reveals a trash icon (top-right) for direct deletion (with confirm).

## Login / Register flow

Same animated SVG background pattern (triangles, hexagons, squares, circles, dots, lines drifting and pulsing). Forms are inside a glassmorphic card sitting below a centered brand header. Client-side validation runs on submit; server validation is authoritative.

### Register field order

1. **Username** (3–30, lowercase letter + `[a-z0-9._-]`)
2. **Email or mobile**
3. **Password** (≥ 8, letter + digit)
4. **Confirm password** (client-only check)

### Login

Only `identifier` (email or mobile) + `password` — username is for display, not authentication.

## Brand icon

An inline SVG rounded-square indigo-to-violet gradient with a centered play triangle and two white spark dots. Used on:

- Auth headers (large variant, 48 px)
- Home topbar (36 px)
- Preview-page back link (36 px)

The SVG is duplicated in each page where it's used (each instance uses `id="hfg"` for the gradient — unique per page, so no conflict).

## Animated background (auth pages)

`<svg class="auth-pattern" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice">` containing ~24 shapes (5 triangles, 2 hexagons, 3 squares, 4 outlined circles, 7 dots, 3 lines) on **three drift animations** (22 s / 28 s / 34 s) and a **dot-pulse** animation (4.5 s / 6.5 s). All use `transform-box: fill-box` + `transform-origin: center` so each shape rotates around its own centroid. `@media (prefers-reduced-motion: reduce) { .auth-pattern .shape, .auth-pattern .dot { animation: none } }`.

## Username display

`loadMe()` shows `@username` in the topbar. Legacy users without a username fall back to their email/mobile (or `user #<id>` if both are null).

## Conventions

- No bundler, no build step — refresh the browser to pick up changes.
- The client-side validators are duplicated from the server for UX; the server is authoritative.
- All API responses go through `apiJson`; `apiBinary` is only used where we need the raw `Response` (e.g. content negotiation isn't needed today, but the helper is kept for future use).
- The cookie set by `/api/auth/login` is httpOnly — JS cannot read it. The frontend never inspects authentication state directly; it relies on the response codes (`401`) to redirect.
