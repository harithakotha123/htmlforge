---
name: layout-history
description: HTMLForge layout has flipped twice (split→single→split) within one session. Ask before reshuffling the folder structure again.
metadata:
  type: feedback
---

Layout changes on 2026-05-17, in order:
1. Initial build: split `backend/` + `frontend/` folders with multi-file modules.
2. User: "can able to put all in one file not different files" → consolidated to a single `app.js` at project root.
3. User: "i want as frontend and backend folders and run application" → reverted to the split layout, current state.

**Why this matters:** Folder structure is now the **split layout** (`backend/` + `frontend/`), but the user has changed their mind twice. Either preference may flip again, and each flip costs ~5 minutes of restructuring even when reusing `node_modules`.

**How to apply:**
- Don't proactively refactor between single-file and split layouts. If the file structure seems suboptimal, mention it once and let the user decide.
- When the user explicitly asks to switch layouts, do it without re-litigating — they're the boss. But surface what's about to move so they can sanity-check.
- Both layouts are functionally identical; pick neither as "the right way."
- Memory files in `.claude/memory/` referenced earlier paths (`src/converter.js`, `app.js`) — verify the current path before quoting any file location from memory.
- Related: [[project-scope]], [[tech-stack]], [[auth-design]].
