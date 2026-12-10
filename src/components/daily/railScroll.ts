export type RailEdge = { l: boolean; r: boolean }

/** Edges are measured from the inline start: right-to-left rails scroll with a negative scrollLeft. */
export function railEdges(el: HTMLElement, slack: number): RailEdge {
  const fromStart = Math.abs(el.scrollLeft)
  return { l: fromStart > slack, r: fromStart < el.scrollWidth - el.clientWidth - slack }
}

export function pageRail(el: HTMLElement, dir: 1 | -1, step: number) {
  const inline = getComputedStyle(el).direction === 'rtl' ? -1 : 1
  el.scrollBy({ left: dir * inline * step, behavior: 'smooth' })
}
