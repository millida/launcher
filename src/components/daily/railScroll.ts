export type RailEdge = { l: boolean; r: boolean }

/** Edges are measured from the inline start: right-to-left rails scroll with a negative scrollLeft. */
export function railEdges(el: HTMLElement, slack: number): RailEdge {
  const fromStart = Math.abs(el.scrollLeft)
  return { l: fromStart > slack, r: fromStart < el.scrollWidth - el.clientWidth - slack }
}

/** Клетки ленты, которых не видно целиком с дальней стороны: «Ещё N» перед главной наградой. */
export function cellsAhead(el: HTMLElement): number {
  const cells = el.firstElementChild?.children
  if (!cells?.length) return 0
  const view = el.getBoundingClientRect()
  const rtl = getComputedStyle(el).direction === 'rtl'
  let n = 0
  for (const cell of cells) {
    const box = cell.getBoundingClientRect()
    if (rtl ? box.left < view.left - 4 : box.right > view.right + 4) n++
  }
  return n
}

export function pageRail(el: HTMLElement, dir: 1 | -1, step: number) {
  const inline = getComputedStyle(el).direction === 'rtl' ? -1 : 1
  el.scrollBy({ left: dir * inline * step, behavior: 'smooth' })
}
