import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { PX_NAMES, pxPaths, pxRects } from './pxArt'
import { PxIcon, PxSymbols } from './PxIcon'

const parsePath = (d: string) =>
  [...d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)].map((m) => ({
    x: Number(m[1]),
    y: Number(m[2]),
    w: Number(m[3]),
  }))

const cellsOfRects = (name: string) => {
  const out: string[] = []
  for (const r of pxRects(name)) {
    for (let x = r.x; x < r.x + r.w; x++) out.push(`${x},${r.y},${r.fill},${r.op ?? 1}`)
  }
  return out.sort()
}

const cellsOfPaths = (name: string) => {
  const out: string[] = []
  for (const p of pxPaths(name)) {
    for (const r of parsePath(p.d)) {
      for (let x = r.x; x < r.x + r.w; x++) out.push(`${x},${r.y},${p.fill},${p.op ?? 1}`)
    }
  }
  return out.sort()
}

describe('pixel icon paths', () => {
  test('every icon covers exactly the same cells and colours as its rects', () => {
    for (const name of PX_NAMES) expect(cellsOfPaths(name), name).toEqual(cellsOfRects(name))
  })

  test('each path has one colour/opacity pair, so fills do not fight inside one element', () => {
    for (const name of PX_NAMES) {
      const keys = pxPaths(name).map((p) => `${p.fill}|${p.op ?? 1}`)
      expect(new Set(keys).size, name).toBe(keys.length)
    }
  })

  test('the shared sprite uses fewer DOM nodes than one element per rect', () => {
    const rects = PX_NAMES.reduce((n, name) => n + pxRects(name).length, 0)
    const paths = PX_NAMES.reduce((n, name) => n + pxPaths(name).length, 0)
    expect(paths).toBeLessThan(rects / 4)
    const sprite = renderToStaticMarkup(<PxSymbols />)
    expect(sprite).not.toContain('<rect')
    expect((sprite.match(/<path /g) ?? []).length).toBe(paths)
  })

  test('an icon renders paths and keeps the requested title', () => {
    const html = renderToStaticMarkup(<PxIcon name="clock" title="Часы" />)
    expect(html).toContain('<title>Часы</title>')
    expect(html).not.toContain('<rect')
    expect(html).toContain('shape-rendering="crispEdges"')
  })
})
