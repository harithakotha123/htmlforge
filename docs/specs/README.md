# HTMLForge — Specifications

The original monolithic `SPECS.md` has been split into focused documents, each mapped to a specific area of the codebase. Start with [overview.md](overview.md) and dive into individual modules as needed.

| Spec | Code it describes |
| ---- | ----------------- |
| [overview.md](overview.md) | High-level architecture, tech stack, glossary |
| [db.md](db.md) | [`backend/src/db.js`](../../backend/src/db.js) — schema, prepared statements, helpers |
| [validators.md](validators.md) | [`backend/src/validators.js`](../../backend/src/validators.js), [`frontend/js/validators.js`](../../frontend/js/validators.js) |
| [converter.md](converter.md) | [`backend/src/converter.js`](../../backend/src/converter.js), [`backend/src/htmlBuilder.js`](../../backend/src/htmlBuilder.js) — Puppeteer + FFmpeg pipeline |
| [auth.md](auth.md) | [`backend/src/middleware/requireAuth.js`](../../backend/src/middleware/requireAuth.js), [`backend/src/routes/auth.js`](../../backend/src/routes/auth.js) — sessions, cookies, password hashing |
| [routes.md](routes.md) | [`backend/src/routes/convert.js`](../../backend/src/routes/convert.js), [`backend/src/routes/history.js`](../../backend/src/routes/history.js), [`backend/src/routes/preview.js`](../../backend/src/routes/preview.js) — HTTP endpoints |
| [frontend.md](frontend.md) | [`frontend/`](../../frontend/) — pages and client-side logic |
| [operations.md](operations.md) | Env vars, deployment, limits, scalability, security |
| [testing.md](testing.md) | [`backend/tests/`](../../backend/tests/) — what's covered and how to run |

Each spec is self-contained but cross-links to others where the contract spans modules.

**Version:** 0.4.x (2026-05-17)
**Owner:** Hari (`harithakotha@virtusa.com`)
