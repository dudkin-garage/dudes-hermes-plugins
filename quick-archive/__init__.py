"""quick-archive (agent half): remove a chat's git worktree when the chat is archived.

Fires on ``on_session_delete`` with ``reason == "archive"`` -- every archive path (row menu, hotkey,
the quick-archive button, the auto-archive-on-merge watcher) goes through it.

Safety rules (this deletes a directory, so it is deliberately conservative):
  * only a *linked* worktree is ever removed, never the main checkout;
  * never ``--force``: a worktree with uncommitted/untracked changes or a lock is left alone;
  * skipped when another live (non-archived) chat still works inside the same worktree;
  * the branch itself is never deleted, so committed work is never lost.

Set ``QUICK_ARCHIVE_KEEP_WORKTREES=1`` to disable removal entirely.
"""

from __future__ import annotations

import logging
import os
import subprocess
from pathlib import Path
from typing import Any, Iterable, Optional

logger = logging.getLogger(__name__)

_GIT_TIMEOUT = 30


def _git(cwd: str, *args: str) -> Optional[str]:
    try:
        out = subprocess.run(
            ["git", "-C", cwd, *args],
            capture_output=True, text=True, timeout=_GIT_TIMEOUT,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return out.stdout.strip() if out.returncode == 0 else None


def _same(a: str, b: str) -> bool:
    return os.path.normcase(os.path.realpath(a)) == os.path.normcase(os.path.realpath(b))


def _inside(path: str, root: str) -> bool:
    p, r = os.path.normcase(os.path.realpath(path)), os.path.normcase(os.path.realpath(root))
    return p == r or p.startswith(r.rstrip("\\/") + os.sep)


def linked_worktree(cwd: str) -> Optional[tuple[str, str]]:
    """(worktree_root, main_repo_root) when *cwd* is inside a linked worktree, else None."""
    if not cwd or not os.path.isdir(cwd):
        return None
    top = _git(cwd, "rev-parse", "--show-toplevel")
    git_dir = _git(cwd, "rev-parse", "--absolute-git-dir")
    common = _git(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir")
    if not (top and git_dir and common):
        return None
    if _same(git_dir, common):
        return None  # main checkout
    main = os.path.dirname(os.path.normpath(common))  # <main>/.git -> <main>
    if not os.path.isdir(main) or _same(main, top):
        return None
    return os.path.normpath(top), main


def remove_worktree(cwd: str, other_cwds: Iterable[str] = ()) -> str:
    """Remove the linked worktree containing *cwd*. Returns a short status string (for logs/tests)."""
    found = linked_worktree(cwd)
    if not found:
        return "not-a-linked-worktree"
    wt, main = found
    for other in other_cwds:
        if other and _inside(other, wt):
            return "in-use-by-other-chat"
    out = subprocess.run(
        ["git", "-C", main, "worktree", "remove", wt],  # no --force on purpose
        capture_output=True, text=True, timeout=_GIT_TIMEOUT,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    if out.returncode != 0:
        return "kept: " + (out.stderr.strip().splitlines() or ["git refused"])[-1]
    return "removed"


def _session_cwd(db: Any, session_id: str) -> Optional[str]:
    row = db.get_session(session_id)
    return (row or {}).get("cwd") or None


def _other_live_cwds(db: Any, exclude: set[str], wt_hint: str) -> list[str]:
    try:
        rows = db.list_sessions_rich(cwd_prefix=wt_hint, limit=200, include_archived=False)
    except Exception:
        logger.debug("quick-archive: could not list sibling sessions", exc_info=True)
        return []
    return [r.get("cwd") for r in rows if r.get("id") not in exclude and r.get("cwd")]


def _on_session_delete(session_id: str = "", reason: str = "", deleted_ids: Any = None, **_: Any) -> None:
    if reason != "archive" or os.environ.get("QUICK_ARCHIVE_KEEP_WORKTREES"):
        return
    ids = {i for i in (deleted_ids or [session_id]) if isinstance(i, str) and i}
    try:
        from hermes_state import SessionDB

        with SessionDB() as db:
            done: set[str] = set()
            for sid in sorted(ids):
                cwd = _session_cwd(db, sid)
                if not cwd:
                    continue
                found = linked_worktree(cwd)
                if not found or found[0] in done:
                    continue
                done.add(found[0])
                status = remove_worktree(cwd, _other_live_cwds(db, ids, found[0]))
                logger.info("quick-archive: worktree %s for session %s -> %s", found[0], sid, status)
    except Exception:
        logger.warning("quick-archive: worktree cleanup failed", exc_info=True)  # never break archiving


def register(ctx) -> None:
    ctx.register_hook("on_session_delete", _on_session_delete)
