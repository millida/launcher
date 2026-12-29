import { describe, expect, test } from 'bun:test'
import { cellsAhead, pageRail, railEdges } from './railScroll'

const rail = (scrollLeft: number, direction: 'ltr' | 'rtl' = 'ltr') => {
  const calls: ScrollToOptions[] = []
  const el = { scrollLeft, scrollWidth: 1000, clientWidth: 400, direction, scrollBy: (o: ScrollToOptions) => void calls.push(o) }
  return { el: el as unknown as HTMLElement, calls }
}

const scope = globalThis as unknown as { getComputedStyle: (el: { direction: string }) => { direction: string } }
scope.getComputedStyle = (el) => ({ direction: el.direction })

describe('railEdges', () => {
  test('left-to-right rail at the start only offers next', () => {
    expect(railEdges(rail(0).el, 4)).toEqual({ l: false, r: true })
  })

  test('left-to-right rail at the end only offers back', () => {
    expect(railEdges(rail(600).el, 4)).toEqual({ l: true, r: false })
  })

  test('right-to-left rail at the start only offers next', () => {
    expect(railEdges(rail(0, 'rtl').el, 4)).toEqual({ l: false, r: true })
  })

  test('right-to-left rail midway with a negative scrollLeft offers both', () => {
    expect(railEdges(rail(-300, 'rtl').el, 4)).toEqual({ l: true, r: true })
  })

  test('right-to-left rail at the end only offers back', () => {
    expect(railEdges(rail(-600, 'rtl').el, 4)).toEqual({ l: true, r: false })
  })
})

describe('pageRail', () => {
  test('next scrolls right in left-to-right', () => {
    const r = rail(0)
    pageRail(r.el, 1, 280)
    expect(r.calls).toEqual([{ left: 280, behavior: 'smooth' }])
  })

  test('next scrolls left in right-to-left', () => {
    const r = rail(0, 'rtl')
    pageRail(r.el, 1, 280)
    expect(r.calls).toEqual([{ left: -280, behavior: 'smooth' }])
  })

  test('back scrolls right in right-to-left', () => {
    const r = rail(-300, 'rtl')
    pageRail(r.el, -1, 280)
    expect(r.calls).toEqual([{ left: 280, behavior: 'smooth' }])
  })
})

describe('cellsAhead', () => {
  const box = (left: number, right: number) => ({ getBoundingClientRect: () => ({ left, right }) })
  const lane = (direction: string, cells: [number, number][]) =>
    ({ direction, ...box(0, 400), firstElementChild: { children: cells.map(([l, r]) => box(l, r)) } }) as unknown as HTMLElement

  test('a cell cut by the edge counts as one still ahead', () => {
    expect(cellsAhead(lane('ltr', [[0, 150], [158, 308], [316, 466], [474, 624]]))).toBe(2)
    expect(cellsAhead(lane('ltr', [[-316, -166], [-158, -8], [0, 150], [250, 400]]))).toBe(0)
    expect(cellsAhead(lane('rtl', [[250, 400], [92, 242], [-66, 84]]))).toBe(1)
  })
})
