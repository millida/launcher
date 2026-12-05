import { describe, expect, test } from 'bun:test'
import { catenaryDrop, garlandLayout, seeded } from './festiveMath'
import { CAP_TAPER, capProfile, makeSnowfall, setSurfaces, stepSnowfall } from './snowfall'

describe('garland hangs as a chain, evenly and symmetrically', () => {
  test('a span sags by exactly its sag in the middle and not at all at the hooks', () => {
    expect(catenaryDrop(0, 60, 6)).toBeCloseTo(0, 6)
    expect(catenaryDrop(60, 60, 6)).toBeCloseTo(0, 6)
    expect(catenaryDrop(30, 60, 6)).toBeCloseTo(6, 6)
  })

  test('the curve is mirror-symmetric inside a span, so every lamp pair matches', () => {
    for (let x = 0; x <= 30; x++) expect(catenaryDrop(x, 60, 6)).toBeCloseTo(catenaryDrop(60 - x, 60, 6), 6)
  })

  test('both strands get the same length even when the window buttons leave less room on the right', () => {
    const l = garlandLayout({ width: 720, title: { left: 311, right: 409 }, leftWall: 7, rightWall: 640, gap: 12, target: 62 })!
    expect(l).not.toBeNull()
    const leftEnd = l.start + l.spans * l.span
    const rightStart = 2 * l.axis - leftEnd
    const rightEnd = 2 * l.axis - l.start
    expect(leftEnd).toBeLessThanOrEqual(311 - 12 + 1)
    expect(rightStart).toBeGreaterThanOrEqual(409 + 12 - 1)
    expect(l.start).toBeGreaterThanOrEqual(7)
    expect(rightEnd, 'the right strand must stop before the window buttons').toBeLessThanOrEqual(640)
    expect(Number.isInteger(l.span), 'spans are whole cells, so the pixel grid never drifts').toBe(true)
  })

  test('no garland when the title leaves no room for even half a span', () => {
    expect(garlandLayout({ width: 200, title: { left: 60, right: 140 }, leftWall: 7, rightWall: 170, gap: 12, target: 62 })).toBeNull()
  })

  test('the seeded generator repeats, so the night looks the same after a resize', () => {
    const a = seeded(1225)
    const b = seeded(1225)
    for (let i = 0; i < 5; i++) expect(a()).toBe(b())
  })
})

describe('snow settles on buttons', () => {
  test('a cap tapers to nothing at both ends, past the cut corner', () => {
    const cap = capProfile(40, 4)
    expect(cap[0]).toBe(0)
    expect(cap[39]).toBe(0)
    expect(cap[CAP_TAPER]).toBe(4)
    expect(cap[20]).toBe(4)
  })

  test('falling snow piles up on a button top and never above its cap', () => {
    const s = makeSnowfall(200, 160, 1, 7)
    const key = {}
    setSurfaces(s, [{ key, left: 20, right: 180, top: 120 }])
    const before = s.surfaces[0]!.heights.reduce((a, b) => a + b, 0)
    for (let i = 0; i < 4000; i++) stepSnowfall(s, 0.05, i * 50)
    const sf = s.surfaces[0]!
    const after = sf.heights.reduce((a, b) => a + b, 0)
    expect(after).toBeGreaterThan(before)
    for (let i = 0; i < sf.heights.length; i++) expect(sf.heights[i]!).toBeLessThanOrEqual(sf.cap[i]! + 1e-6)
  })

  test('the same button keeps its snow when re-measured in place', () => {
    const s = makeSnowfall(200, 160, 1, 7)
    const key = {}
    setSurfaces(s, [{ key, left: 20, right: 180, top: 120 }])
    const first = s.surfaces[0]!.heights
    setSurfaces(s, [{ key, left: 20, right: 180, top: 120 }])
    expect(s.surfaces[0]!.heights).toBe(first)
  })
})
