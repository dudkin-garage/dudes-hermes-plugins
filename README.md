# dudes-hermes-plugins

Desktop plugins for the [Hermes](https://hermes-agent.nousresearch.com) app.

## Plugins

| Plugin | What it does |
|---|---|
| [`quick-archive`](quick-archive) | One-click archive icon on chat rows, auto-archive on PR merge (per-chat opt-out), worktree removal on archive. |

## Install

Hermes Market → *Install from Git* → paste `dudkin-garage/dudes-hermes-plugins/<plugin>` (e.g. `dudkin-garage/dudes-hermes-plugins/quick-archive`).

Or copy a plugin folder into `<HERMES_HOME>/desktop-plugins/` (Windows: `%LOCALAPPDATA%\hermes\desktop-plugins\`, macOS/Linux: `~/.hermes/desktop-plugins/`). The app hot-loads it; if not, run **Reload desktop plugins** from the command palette.
Enable/disable under Settings → Plugins.

> quick-archive drives the row's own ⋯ menu through the DOM, so a sidebar redesign may require an update.
