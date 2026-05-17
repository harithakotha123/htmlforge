# Memory Index

- [Project scope](project_scope.md) — local-first, single-tenant; now has auth+SQLite; no billing/multi-tenant
- [Auth design](auth_design.md) — bcryptjs + custom session table + signed httpOnly cookie (hf_sid)
- [Layout history](layout_history.md) — layout flipped split→single→split in one session; ask before reshuffling
- [History + preview](history_and_preview.md) — conversions persist server-side; preview-before-download flow
- [Auto-detect + preview page + indigo theme](auto_detect_and_preview_page.md) — dims/duration auto from code, /preview/:id new-tab, orange→indigo
- [Tech stack decision](tech_stack.md) — Node + Express + Puppeteer + ffmpeg-static, chosen 2026-05-17
- [User profile](user_role.md) — harithakotha@virtusa.com, building this for personal/internal use on Windows 11
- [MP4 recording approach](mp4_recording.md) — using puppeteer-screen-recorder; duration is user-picked 1–30s
