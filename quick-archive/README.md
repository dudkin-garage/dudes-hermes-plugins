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
hermes plugins install dudkin-garage/dudes-hermes-plugins/quick-archive
```

**Manual:** copy `plugin.js` into `<HERMES_HOME>/desktop-plugins/quick-archive/`
(Windows: `%LOCALAPPDATA%\hermes\desktop-plugins\quick-archive\`, macOS/Linux: `~/.hermes/desktop-plugins/quick-archive/`).

The app hot-loads plugins. If the icon doesn't show up, run **Reload desktop plugins** from the command palette and check Settings → Plugins that *Quick Archive* is on.

## How it works

The plugin adds a small button next to each row's ⋯ ("Chat actions") button. Clicking it opens that row's own menu (hidden) and picks *Archive*, so it goes through the app's normal archive path. Nothing is sent anywhere.

## Notes

- It relies on the sidebar's markup (the `Chat actions…` button label and the menu's *Archive* item). A big sidebar redesign may need a plugin update.
- Archive item matching covers English and Ukrainian/Russian labels; other languages may need a tweak to `ARCHIVE_RE` in `plugin.js`.
- Disable or remove it any time in Settings → Plugins.
