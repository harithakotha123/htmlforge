#!/usr/bin/env node
/**
 * UserPromptSubmit hook: prepends a short reminder of project conventions
 * before each user turn. Output on stdout is added to the model's context.
 */
const reminder = [
  "[htmlforge] Reminders:",
  "- Local-first MVP. No auth/db/billing unless explicitly asked.",
  "- Keep src/converter.js pure (no Express imports).",
  "- Cross-platform paths (path.join). Tested on Windows.",
].join("\n");

process.stdout.write(reminder);
process.exit(0);
