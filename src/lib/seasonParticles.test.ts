import { describe, expect, test } from 'bun:test'
import { particleStyle } from './ambience'
import { dumpSnow, makeScene, stepScene, type Scene } from './seasonParticles'

const calm = { ...particleStyle('winter'), count: 0 }
const drifts = (): Scene => makeScene(calm, 200, 120, { pixel: 2, drift: 12 })
const total = (g: Float32Array) => g.reduce((a, b) => a + b, 0)

describe('a clump dumped into the drift', () => {
  const cases: Array<{ x: number; size: number; changed: boolean; why: string }> = [
    { x: 200, size: 14, changed: true, why: 'the plough clump lands mid-window and raises the drift under it' },
    { x: 1, size: 14, changed: true, why: 'a clump at the window edge raises what is on screen and does not throw' },
    { x: 399, size: 14, changed: true, why: 'the right edge is cut the same way' },
    { x: 5000, size: 14, changed: false, why: 'a clump beyond the canvas (stale size after a resize) changes nothing' },
    { x: Number.NaN, size: 14, changed: false, why: 'NaN would poison every later frame of the drift' },
    { x: 200, size: 0, changed: false, why: 'an empty clump adds nothing' },
    { x: 200, size: Number.POSITIVE_INFINITY, changed: false, why: 'an endless clump is refused instead of burying the window' },
  ]
  for (const c of cases)
    test(c.why, () => {
      const sc = drifts()
      const before = total(sc.ground!)
      dumpSnow(sc, c.x, c.size)
      expect(total(sc.ground!) !== before, c.why).toBe(c.changed)
    })

  test('the lump is centred on the hit, keeps the clump volume and stands above the cap', () => {
    const sc = drifts()
    const before = Float32Array.from(sc.ground!)
    dumpSnow(sc, 200, 14)
    const added = Array.from(sc.ground!, (v, x) => v - before[x]!)
    const peak = added.indexOf(Math.max(...added))
    expect(peak, 'screen 200px is canvas column 100').toBe(100)
    expect(added[99], 'the lump is symmetric').toBeCloseTo(added[101]!, 5)
    expect(added.filter((v) => v > 0).length, 'a 14px clump spreads over about its own width').toBeLessThanOrEqual(8)
    expect(Math.abs(total(sc.ground!) - total(before) - (Math.PI * 49) / 4), 'the drift gains what the clump held').toBeLessThan(2)
    expect(sc.ground![100]!, 'a fresh lump may stand above the drift cap').toBeGreaterThan(sc.cap![100]!)
  })

  test('falling snow does not flatten the fresh lump', () => {
    const sc = makeScene({ ...particleStyle('winter'), count: 1 }, 200, 120, { pixel: 2, drift: 12 })
    for (let x = 0; x < sc.w; x++) sc.ground![x] = sc.cap![x]!
    dumpSnow(sc, 200, 14)
    const lump = sc.ground![100]!
    Object.assign(sc.flakes[0]!, { x: 100, y: sc.h - lump - 2, size: 2, speed: 100, shape: null })
    stepScene(sc, calm, 0.05, 0)
    expect(sc.ground![100]!, 'a landed flake used to cut the column down to the cap').toBeGreaterThan(sc.cap![100]! + 3)
  })

  test('the lump spreads and sinks back to the drift within a minute', () => {
    const sc = drifts()
    for (let x = 0; x < sc.w; x++) sc.ground![x] = sc.cap![x]!
    dumpSnow(sc, 200, 14)
    for (let i = 0; i < 20; i++) stepScene(sc, calm, 0.05, i * 50)
    expect(sc.ground![100]! - sc.cap![100]!, 'one second later the lump is still there').toBeGreaterThan(2)
    for (let i = 0; i < 1200; i++) stepScene(sc, calm, 0.05, i * 50)
    for (let x = 0; x < sc.w; x++) expect(sc.ground![x]!, 'after a minute no column stands above its cap').toBeLessThanOrEqual(sc.cap![x]! + 1e-4)
  })

  test('a scene without drifts ignores the dump', () => {
    const sc = makeScene(calm, 200, 120, { pixel: 2 })
    expect(() => dumpSnow(sc, 200, 14)).not.toThrow()
    expect(sc.ground).toBe(null)
  })
})
