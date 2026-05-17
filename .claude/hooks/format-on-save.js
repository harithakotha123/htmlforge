#!/usr/bin/env node
/**
 * PostToolUse hook: runs after Write/Edit tool calls.
 * Currently a no-op stub. Wire in `prettier --write` or `eslint --fix` here
 * once the project adds those dev-deps. Exits 0 so tool calls aren't blocked.
 */
process.exit(0);
