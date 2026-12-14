/**
 * Quick Archive (desktop half)
 *  1. one-click archive icon on hover of every chat row (drives the row's own ⋯ menu);
 *  2. auto-archive a chat when its pull request is merged, with a per-chat opt-out toggle;
 *  3. (agent half, see ../__init__.py) archiving a chat removes its git worktree.
 */
import { atom, host, PALETTE_AREA, useValue } from '@hermes/plugin-sdk'
import { jsx } from 'react/jsx-runtime'

const ID = 'quick-archive'
const STYLE_ID = 'quick-archive-style'
const BTN = 'hq-archive'
const KEBAB_SEL = '[data-session-actions], button[aria-label^="Chat actions"]'
const ARCHIVE_RE = /(^|\s)(archive|архівувати|архів|архивировать)/i
const UNARCHIVE_RE = /(unarchive|розархів|разархив|restore)/i

const ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true">' +
  '<path d="M14 2H2L1 3v2l1 1v7l1 1h10l1-1V6l1-1V3l-1-1zm-1 11H3V6h10v7zm1-9H2V3h12v1zM6 8h4v1H6V8z"/></svg>'

const CSS = `
.${BTN}{position:absolute;z-index:5;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;
  border-radius:4px;border:0;background:transparent;color:var(--ui-text-tertiary);cursor:pointer;
  opacity:0;pointer-events:none;transition:opacity .1s,background-color .1s,color .1s;flex:none}
[data-hq-hover] .${BTN}{opacity:1;pointer-events:auto}
.${BTN}:hover{background:var(--ui-control-active-background);color:var(--foreground,currentColor)}
.hq-auto{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;margin-left:4px;border:0;border-radius:4px;background:transparent;color:var(--ui-text-tertiary);cursor:pointer;opacity:0;vertical-align:middle;transition:opacity .1s,background-color .1s}
[data-hq-hover] .hq-auto{opacity:.9}
.hq-auto:hover{background:var(--ui-control-active-background);color:var(--foreground,currentColor)}
.hq-auto-off,[data-hq-hover] .hq-auto-off{opacity:1;color:var(--ui-text-quaternary)}
body[data-hq-archiving] [data-radix-popper-content-wrapper]{opacity:0!important;pointer-events:none}
`


// ───────────────────────── persisted state ─────────────────────────
const LS_KEY = 'quick-archive.v2'
const PR_STAMPS_KEY = 'hermes.desktop.prBranchBySession' // the app's own session → PR lookup map
const TRUNK = new Set(['dev', 'develop', 'main', 'master', 'trunk'])
const POLL_MS = 90_000

function loadState() {
  try {
    const v = JSON.parse(localStorage.getItem(LS_KEY) || '{}')
    return { autoOff: v.autoOff || {}, seen: v.seen || {}, paused: !!v.paused }
  } catch {
    return { autoOff: {}, seen: {}, paused: false }
  }
}
const saveState = () =>
  localStorage.setItem(LS_KEY, JSON.stringify({ autoOff: $autoOff.get(), seen: seen, paused: $paused.get() }))

const initial = loadState()
const $autoOff = atom(initial.autoOff) // durable session id → true  (auto-archive disabled for that chat)
const $paused = atom(initial.paused) // global pause
let seen = initial.seen // durable session id → last observed PR bucket

function setAutoOff(id, off) {
  const next = { ...$autoOff.get() }
  if (off) next[id] = true
  else delete next[id]
  $autoOff.set(next)
  saveState()
}

// ───────────────────────── PR-merge watcher ─────────────────────────
const durableId = s => s._lineage_root_id || s.id

function prLookup(s) {
  // 1) the app's own stamp (PR recovered from the transcript / created from the desktop)
  try {
    const stamp = JSON.parse(localStorage.getItem(PR_STAMPS_KEY) || '{}')[s.id]
    if (typeof stamp === 'string' && stamp.includes('\n')) {
      const [root, lookup] = stamp.split('\n')
      return { root, lookup }
    }
  } catch {}
  // 2) the branch the chat recorded
  const branch = s.git_branch
  if (s.git_repo_root && branch && !TRUNK.has(branch.toLowerCase())) return { root: s.git_repo_root, lookup: branch }
  return null
}

const bucketOf = prs => {
  if (!prs.length) return 'none'
  if (prs.some(p => p.state === 'open')) return 'open'
  if (prs.some(p => p.state === 'merged')) return 'merged'
  return 'closed'
}

let checking = false
async function checkMerged({ manual = false } = {}) {
  const git = window.hermesDesktop?.git?.review?.prList
  if (checking || !git || $paused.get()) return
  checking = true
  try {
    const profile = String(host.state.profile.get() || 'default')
    const res = await host.listPersistedSessions(null, { profile, limit: 200 })
    const sessions = (res?.sessions || []).filter(s => !s.archived)

    // group lookups by repo so each repo costs one `gh` call
    const byRepo = new Map()
    for (const s of sessions) {
      const l = prLookup(s)
      if (!l) continue
      if (!byRepo.has(l.root)) byRepo.set(l.root, { branches: new Set(), numbers: new Set() })
      const g = byRepo.get(l.root)
      if (l.lookup.startsWith('#')) g.numbers.add(Number(l.lookup.slice(1)))
      else g.branches.add(l.lookup)
    }
    const answers = new Map() // root → prs[]
    for (const [root, g] of byRepo) {
      try {
        const r = await git(root, [...g.branches], [...g.numbers])
        if (r?.ghReady !== false) answers.set(root, r?.prs || [])
      } catch {}
    }

    let baselineMerged = 0
    for (const s of sessions) {
      const l = prLookup(s)
      const prs = l && answers.get(l.root)
      if (!l || !prs) continue
      const mine = prs.filter(p => (l.lookup.startsWith('#') ? p.number === Number(l.lookup.slice(1)) : p.branch === l.lookup))
      const bucket = bucketOf(mine)
      const id = durableId(s)
      const before = seen[id]
      seen[id] = bucket
      if (bucket !== 'merged' || before === 'merged') continue
      // Only act on an observed open→merged transition. A chat whose PR was already merged when we first
      // saw it is left alone (baseline), so enabling the plugin never mass-archives old chats.
      if (before === undefined || before === 'none' || before === 'closed') {
        baselineMerged++
        seen[id] = 'merged'
        continue
      }
      if ($autoOff.get()[id]) continue
      try {
        await host.request('session.archive', { session_id: s.id, archived: true, profile: s.profile || profile })
        const pr = mine.find(p => p.state === 'merged')
        host.notify({ kind: 'info', message: `Archived “${s.title || 'chat'}” — PR #${pr?.number ?? ''} merged` })
      } catch (e) {
        host.notify({ kind: 'error', message: `Quick Archive: could not archive “${s.title || 'chat'}”: ${e?.message || e}` })
      }
    }
    saveState()
    if (manual) {
      host.notify({
        kind: 'info',
        message: `Quick Archive: checked ${sessions.length} chats` + (baselineMerged ? `, ${baselineMerged} already-merged left as is` : '')
      })
    }
  } catch (e) {
    console.warn('[quick-archive] merge check failed', e)
  } finally {
    checking = false
  }
}

// ───────────────────────── per-chat toggle (row slot) ─────────────────────────
const MERGE_ICON =
  '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">' +
  '<circle cx="4" cy="3.5" r="1.5"/><circle cx="4" cy="12.5" r="1.5"/><circle cx="12" cy="8" r="1.5"/>' +
  '<path d="M4 5v6M4 5c0 3 8 0 8 1.5"/></svg>'
const SLASH = '<path d="M2 14L14 2" stroke="currentColor" stroke-width="1.6"/>'

function AutoToggle({ sessionId }) {
  const off = !!useValue($autoOff)[sessionId]
  const paused = useValue($paused)
  const title = off
    ? 'Auto-archive on PR merge: OFF for this chat (click to enable)'
    : paused
      ? 'Auto-archive is paused globally (click to disable for this chat anyway)'
      : 'Auto-archive on PR merge: ON (click to disable for this chat)'
  return jsx('button', {
    type: 'button',
    className: 'hq-auto' + (off ? ' hq-auto-off' : ''),
    title,
    'aria-label': title,
    onClick: e => {
      e.stopPropagation()
      e.preventDefault()
      setAutoOff(sessionId, !off)
    },
    onPointerDown: e => e.stopPropagation(),
    dangerouslySetInnerHTML: { __html: off ? MERGE_ICON.replace('</svg>', SLASH + '</svg>') : MERGE_ICON }
  })
}

function rowOf(el) {
  let n = el.closest('[data-row-actions]')
  while (n && n.parentElement) {
    n = n.parentElement
    if (n.querySelectorAll(KEBAB_SEL).length === 1 && n.parentElement?.querySelectorAll(KEBAB_SEL).length !== 1) {
      return n
    }
  }
  return null
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

async function waitFor(fn, timeout = 1500) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeout) {
    const v = fn()
    if (v) return v
    await sleep(25)
  }
  return null
}

async function archiveVia(kebab) {
  document.body.setAttribute('data-hq-archiving', '')
  try {
    const opts = { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', isPrimary: true }
    kebab.dispatchEvent(new PointerEvent('pointerdown', opts))
    kebab.dispatchEvent(new MouseEvent('mousedown', opts))
    const item = await waitFor(() =>
      [...document.querySelectorAll('[role="menuitem"]')].find(
        e => ARCHIVE_RE.test(e.textContent || '') && !UNARCHIVE_RE.test(e.textContent || '')
      )
    )
    if (!item) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      host.notify({ kind: 'info', message: 'Quick Archive: Archive item not found (already archived?)' })
      return
    }
    item.dispatchEvent(new PointerEvent('pointerdown', opts))
    item.dispatchEvent(new PointerEvent('pointerup', opts))
    item.click()
  } finally {
    setTimeout(() => document.body.removeAttribute('data-hq-archiving'), 300)
  }
}

function place(row) {
  const kebab = row && row.querySelector(KEBAB_SEL)
  const btn = row && row.querySelector('.' + BTN)
  if (kebab && btn && kebab.parentElement !== btn.parentElement) return
  if (!kebab || !btn) return
  const h = btn.offsetHeight || 20
  const w = btn.offsetWidth || 20
  const kr = kebab.getBoundingClientRect()
  const op = btn.offsetParent
  const pr = op ? op.getBoundingClientRect() : { left: 0, top: 0 }
  const bl = op ? op.clientLeft : 0
  const bt = op ? op.clientTop : 0
  btn.style.left = kr.left - pr.left - bl - w - 2 + 'px'
  btn.style.top = kr.top - pr.top - bt + (kr.height - h) / 2 + 'px'
}

function inject() {
  for (const kebab of document.querySelectorAll(KEBAB_SEL)) {
    const host_ = kebab.parentElement
    if (!host_ || host_.querySelector(':scope > .' + BTN)) continue
    const b = document.createElement('button')
    b.type = 'button'
    b.className = BTN
    b.title = 'Archive'
    b.setAttribute('aria-label', 'Archive chat')
    b.innerHTML = ICON
    b.addEventListener('click', e => {
      e.stopPropagation()
      e.preventDefault()
      void archiveVia(kebab)
    })
    b.addEventListener('pointerdown', e => e.stopPropagation())
    host_.insertBefore(b, kebab)
  }
  document.querySelectorAll('.' + BTN).forEach(b => place(b.parentElement))
}

function start() {
  window.__hqQuickArchiveCleanup?.()

  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)

  let hovered = null
  const setHover = row => {
    if (hovered === row) return
    hovered?.removeAttribute('data-hq-hover')
    hovered = row
    hovered?.setAttribute('data-hq-hover', '')
    place(hovered)
  }
  const onOver = e => {
    const t = e.target
    if (!(t instanceof Element)) return setHover(null)
    // find the row: nearest ancestor containing exactly one kebab
    let n = t
    while (n && n !== document.body) {
      const c = n.querySelectorAll(KEBAB_SEL).length
      if (c === 1) return setHover(n)
      if (c > 1) return setHover(null)
      n = n.parentElement
    }
    setHover(null)
  }
  document.addEventListener('mouseover', onOver, true)

  let scheduled = false
  const mo = new MutationObserver(() => {
    if (scheduled) return
    scheduled = true
    requestAnimationFrame(() => {
      scheduled = false
      inject()
    })
  })
  mo.observe(document.body, { childList: true, subtree: true })
  inject()

  const first = setTimeout(() => void checkMerged(), 15_000)
  const timer = setInterval(() => void checkMerged(), POLL_MS)
  const onFocus = () => void checkMerged()
  window.addEventListener('focus', onFocus)

  window.__hqQuickArchiveCleanup = () => {
    clearTimeout(first)
    clearInterval(timer)
    window.removeEventListener('focus', onFocus)
    mo.disconnect()
    document.removeEventListener('mouseover', onOver, true)
    document.getElementById(STYLE_ID)?.remove()
    document.querySelectorAll('.' + BTN).forEach(e => e.remove())
    document.querySelectorAll('[data-hq-hover]').forEach(e => e.removeAttribute('data-hq-hover'))
    delete window.__hqQuickArchiveCleanup
  }
}

export default {
  id: ID,
  name: 'Quick Archive',
  description:
    'One-click archive icon on chat rows, auto-archive a chat when its PR is merged (per-chat opt-out), and worktree cleanup on archive.',
  register(ctx) {
    start()
    ctx.register({
      id: 'auto-toggle',
      area: 'sessionRow.trailing',
      data: { render: ({ sessionId }) => jsx(AutoToggle, { sessionId }) }
    })
    ctx.register({
      id: 'pause',
      area: PALETTE_AREA,
      data: {
        id: 'quick-archive.pause',
        label: 'Quick Archive: pause / resume auto-archive on PR merge',
        keywords: ['archive', 'pr', 'merge', 'pause', 'auto'],
        detail: () => ($paused.get() ? 'paused' : 'active'),
        detailVariant: 'state',
        run: () => {
          $paused.set(!$paused.get())
          saveState()
          host.notify({ kind: 'info', message: `Quick Archive: auto-archive ${$paused.get() ? 'paused' : 'resumed'}` })
        }
      }
    })
    ctx.register({
      id: 'check-now',
      area: PALETTE_AREA,
      data: {
        id: 'quick-archive.check',
        label: 'Quick Archive: check for merged PRs now',
        keywords: ['archive', 'pr', 'merge', 'check'],
        run: () => void checkMerged({ manual: true })
      }
    })
  }
}
