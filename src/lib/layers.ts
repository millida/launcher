/**
 * Слои поверх экрана — окна, вопросы, меню, списки: тон текущей сцены и стрелки. Один слушатель на окно, сами слои
 * об этом не знают.
 */

const MENU = '[role="menu"], [role="listbox"], .m-select-pop, .ctx-menu, .msg-menu'
const WINDOW = '.v8-ov, .modal-bg.vis:not(.instance-page)'
const ITEM = 'button:not(:disabled), a[href], [role="menuitem"], [role="option"], [role="radio"], [role="switch"], [tabindex="0"], input:not(:disabled):not([type="hidden"]), textarea, select'

const shown = (el: HTMLElement) => el.getClientRects().length > 0

/** Слой, который сейчас держит ввод: открытое меню, иначе верхнее окно. */
export function topLayer(doc: Document = document): HTMLElement | null {
  const last = (sel: string) => Array.from(doc.querySelectorAll<HTMLElement>(sel)).filter(shown).pop() ?? null
  return last(MENU) ?? last(WINDOW)
}

export type Dir = 'left' | 'right' | 'up' | 'down'

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** Ближайший по стрелке: сначала строка или столбец, в котором стоим, потом расстояние. -1 — в эту сторону никого. */
export function nearest(from: Box, list: readonly Box[], dir: Dir): number {
  const side = dir === 'left' || dir === 'right'
  const sign = dir === 'right' || dir === 'down' ? 1 : -1
  const mid = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
  const a = mid(from)
  let best = -1
  let cost = Infinity
  list.forEach((b, i) => {
    const m = mid(b)
    const along = (side ? m.x - a.x : m.y - a.y) * sign
    if (along <= 2) return
    const across = Math.abs(side ? m.y - a.y : m.x - a.x)
    const inLine = side ? b.y < from.y + from.h && b.y + b.h > from.y : b.x < from.x + from.w && b.x + b.w > from.x
    const c = along + across * 2 + (inLine ? 0 : 1000)
    if (c < cost) [best, cost] = [i, c]
  })
  return best
}

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect()
  return { x: r.left, y: r.top, w: r.width, h: r.height }
}

/** Шаг по слою стрелкой или геймпадом. `false` — слоя нет, экран ходит сам. */
export function moveInLayer(dir: Dir): boolean {
  const layer = topLayer()
  if (!layer) return false
  const items = Array.from(layer.querySelectorAll<HTMLElement>(ITEM)).filter(shown)
  if (!items.length) return true
  const cur = document.activeElement as HTMLElement | null
  const at = cur && layer.contains(cur) && cur !== layer ? cur : null
  const next = at ? items[nearest(boxOf(at), items.map(boxOf), dir)] : (layer.querySelector<HTMLElement>('[data-autofocus]:not(:disabled), .on:not(:disabled), [aria-selected="true"]') ?? items[0])
  next?.focus()
  next?.scrollIntoView({ block: 'nearest' })
  return true
}

const ARROWS: Record<string, Dir> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }

function onKey(e: KeyboardEvent) {
  const dir = ARROWS[e.key]
  if (!dir || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
  const t = e.target instanceof HTMLElement ? e.target : null
  // Своё движение у поля ввода, ползунка и списков, которые уже ходят по стрелкам сами.
  if (t?.isContentEditable || t?.closest('[role="slider"], [role="radiogroup"], .vz-grid, .lang-pop, input[type="range"], textarea, select')) return
  if (t?.matches('input') && (dir === 'left' || dir === 'right')) return
  if (moveInLayer(dir)) e.preventDefault()
}

/** Тон сцены знает верхняя полоса; слои живут рядом с ней, а не внутри, поэтому получают его в момент вставки. */
function tint(el: Node) {
  if (!(el instanceof HTMLElement) || el.style.getPropertyValue('--scene-h')) return
  const hue = document.querySelector<HTMLElement>('.topbar')?.style.getPropertyValue('--scene-h')
  if (hue) el.style.setProperty('--scene-h', hue)
}

export function installLayers(): () => void {
  const mo = new MutationObserver((list) => list.forEach((r) => r.addedNodes.forEach(tint)))
  mo.observe(document.body, { childList: true })
  const win = document.getElementById('win')
  if (win) mo.observe(win, { childList: true })
  // Раньше всех: пока открыто меню, экран под ним стрелок не слышит (motion/focus.ts смотрит на defaultPrevented).
  window.addEventListener('keydown', onKey, true)
  return () => {
    mo.disconnect()
    window.removeEventListener('keydown', onKey, true)
  }
}
