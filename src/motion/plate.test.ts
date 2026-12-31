import { expect, test } from 'bun:test'
import { withinRect } from './plate'

const tile = { x: 220, y: 170, w: 240, h: 120 }
const host = { x: 100, y: 50, w: 1200, h: 720 }

test('focus ring uses layout coordinates in a scaled catalog', () => {
  const layout = { width: 1000, height: 600, scrollX: 0, scrollY: 0, borderX: 0, borderY: 0 }
  expect(withinRect(tile, host, layout)).toEqual({ x: 100, y: 100, w: 200, h: 100 })
})

test('focus ring scrolls with the catalog and starts at its padding edge', () => {
  const layout = { width: 1200, height: 720, scrollX: 40, scrollY: 210, borderX: 2, borderY: 3 }
  expect(withinRect(tile, host, layout)).toEqual({ x: 158, y: 327, w: 240, h: 120 })
})
