import { installLayers } from './layers'

/**
 * Фокус окон — одно правило на лаунчер: при открытии окна фокус уходит внутрь,
 * Tab ходит по кругу внутри верхнего окна, после закрытия фокус возвращается
 * туда, где был. Подложки окон ловим по DOM, поэтому правка не зависит от того,
 * как окно открыто (хранилище или локальное состояние).
 */
const SEL = 'button:not([disabled]), a[href], input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function layers(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.modal-bg.vis, .modal-bg.open'))
}

function topLayer(): HTMLElement | null {
  let top: HTMLElement | null = null
  let topZ = -Infinity
  for (const el of layers()) {
    const z = Number.parseInt(getComputedStyle(el).zIndex, 10) || 0
    if (z >= topZ) {
      top = el
      topZ = z
    }
  }
  return top
}

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(SEL)).filter((el) => el.offsetParent !== null && !el.classList.contains('mx-close'))
}

export function installModalFocus(): () => void {
  const prev = new Map<HTMLElement, HTMLElement | null>()
  let queued = false
  const sync = () => {
    queued = false
    const now = new Set(layers())
    for (const [bg, from] of Array.from(prev)) {
      if (now.has(bg) && bg.isConnected) continue
      prev.delete(bg)
      if (from && from.isConnected) from.focus({ preventScroll: true })
    }
    for (const bg of now) {
      if (prev.has(bg)) continue
      const active = document.activeElement as HTMLElement | null
      prev.set(bg, active && !bg.contains(active) ? active : null)
      const modal = bg.querySelector<HTMLElement>('.modal')
      if (!modal || bg.contains(document.activeElement)) continue
      const first = modal.querySelector<HTMLElement>('[autofocus], input:not([type=hidden]):not([disabled]), textarea') ?? focusables(modal)[0]
      if (first) first.focus({ preventScroll: true })
      else {
        modal.tabIndex = -1
        modal.focus({ preventScroll: true })
      }
    }
  }
  const schedule = () => {
    if (queued) return
    queued = true
    requestAnimationFrame(sync)
  }
  const mo = new MutationObserver(schedule)
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Tab') return
    const top = topLayer()
    const modal = top?.querySelector<HTMLElement>('.modal')
    if (!modal) return
    const list = focusables(modal)
    if (!list.length) return
    const first = list[0]
    const last = list[list.length - 1]
    const a = document.activeElement
    if (!modal.contains(a)) {
      e.preventDefault()
      first.focus()
    } else if (e.shiftKey && (a === first || a === modal)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && a === last) {
      e.preventDefault()
      first.focus()
    }
  }
  document.addEventListener('keydown', onKey)
  schedule()
  const offLayers = installLayers()
  return () => {
    offLayers()
    mo.disconnect()
    document.removeEventListener('keydown', onKey)
  }
}
