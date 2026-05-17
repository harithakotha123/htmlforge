# Plugins

This folder is reserved for Claude Code **plugin** manifests scoped to this project.

A plugin is a bundle of skills, commands, hooks, and/or subagents that can be installed and toggled together. To add one here:

1. Create a subfolder, e.g. `.claude/plugins/htmlforge-tools/`.
2. Add a `plugin.json` manifest pointing to the skills/commands/hooks it bundles.
3. Reference the plugin from `.claude/settings.json` under an `"enabledPlugins"` key (or install via `/plugin marketplace`).

For now the project ships **no custom plugins** — it uses the built-in skills (`update-config`, `simplify`, `review`, etc.) and the project-local skill in [`.claude/skills/test-conversion/`](../skills/test-conversion/SKILL.md).

## Suggested future plugins

- **`htmlforge-presets`** — slash commands like `/forge-square`, `/forge-story-9x16`, `/forge-hd-1080p` that pre-fill viewport dimensions.
- **`htmlforge-ci`** — a hook that runs the `test-conversion` skill on every `git commit` to catch broken renders before they're pushed.
