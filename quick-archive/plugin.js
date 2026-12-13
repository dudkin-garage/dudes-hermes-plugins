/**
 * Quick Archive — shows a one-click archive icon on hover of every chat row in
 * the sidebar. Works by driving the row's own ⋯ menu (opens it, clicks
 * "Archive"), so it uses the app's real archive path.
 */
import { host } from '@hermes/plugin-sdk'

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
body[data-hq-archiving] [data-radix-popper-content-wrapper]{opacity:0!important;pointer-events:none}
`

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

  window.__hqQuickArchiveCleanup = () => {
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
  register() {
    start()
  }
}
