# quick-archive

One-click archive for the Hermes desktop app. Hover any chat row in the sidebar and click the archive icon that appears next to the ⋯ menu. No more ⋯ → Archive.

![quick-archive: archive icon next to the ⋯ menu on hover](assets/screenshot.png)

## Install

**From Git (recommended):** Hermes Market → *Install from Git* → paste

```
dudkin-garage/dudes-hermes-plugins/quick-archive
```

Or from a terminal:

```
hermes plugins install dudkin-garage/dudes-hermes-plugins/quick-archive --enable
```

(The installer's security scan flags the `git` subprocess calls in the worktree cleanup; review `__init__.py` and confirm, or pass `--force`.)

**Manual:** copy this folder to `<HERMES_HOME>/plugins/quick-archive/` and run `hermes plugins enable quick-archive`.

The app hot-loads plugins. If the icon doesn't show up, run **Reload desktop plugins** from the command palette and check Settings → Plugins that *Quick Archive* is on.

## Features

1. **One-click archive**: hover a chat row, click the archive icon next to the ⋯ menu.
2. **Auto-archive on PR merge**: when the pull request of a chat's branch is merged, the chat is archived.
   - Per chat opt-out: hover a row and click the small merge icon (it gets a slash and stays visible when auto-archive is off for that chat; click again to turn it back on).
   - Global switch: command palette → *Quick Archive: pause / resume auto-archive on PR merge*. *Quick Archive: check for merged PRs now* runs a check immediately (otherwise it polls every 90 s and on window focus).
   - It only acts on a PR it saw go from open to merged. Chats whose PR was already merged when the plugin first saw them are left alone, so installing it never mass-archives your old chats.
   - Needs the `gh` CLI signed in on this machine (the same one the sidebar's PR badges use) and a local repo.
3. **Worktree cleanup**: whenever a chat is archived (by hand, hotkey, the icon, or auto-archive), its linked git worktree is removed. This is the agent half (`__init__.py`, an `on_session_delete` hook), so it covers every way of archiving. It is conservative:
   - only linked worktrees are removed, never the main checkout;
   - never `--force`: a worktree with uncommitted or untracked files is kept (see the Hermes log);
   - skipped if another live chat is still working in that worktree;
   - the branch is never deleted, so committed work stays.
   Set `QUICK_ARCHIVE_KEEP_WORKTREES=1` in the environment to turn removal off.

After installing, run **Reload desktop plugins** (⌘K) once so the app picks up the desktop half, and make sure *Quick Archive* is on in Settings → Plugins.

## How it works

The desktop half (`desktop/plugin.js`) adds the icon next to each row's ⋯ ("Chat actions") button, which opens that row's own menu (hidden) and picks *Archive*. It also polls PR state through the app's own `gh` bridge and archives with the gateway's `session.archive`. The agent half (`__init__.py`) removes the worktree. Nothing is sent anywhere except your own `gh` calls.

## Notes

- The icon relies on the sidebar's markup (the `Chat actions…` button label and the menu's *Archive* item). A big sidebar redesign may need an update.
- Archive item matching covers English and Ukrainian/Russian labels; other languages may need a tweak to `ARCHIVE_RE` in `desktop/plugin.js`.
- Auto-archive covers chats of the current profile on this machine; chats on remote gateways are not checked.
- Disable or remove it any time in Settings → Plugins.
