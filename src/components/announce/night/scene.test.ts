import { describe, expect, test } from 'bun:test'
import { COLORS, KINDS, burst, glyphs, move, shade } from './scene'

const half = () => 0.5
describe('the salute of the New Year night', () => {
  test('every burst opens to about its size and then goes out', () => {
    for (const kind of KINDS) {
      const all = burst(kind, 0, 0, 20, COLORS[0]!, half)
      for (let i = 0; i < 20; i++) all.forEach((s) => move(s, 0.04))
      const far = Math.max(...all.map((s) => Math.hypot(s.x, s.y)))
      expect(far, kind).toBeGreaterThan(10)
      expect(far, kind).toBeLessThan(32)
      let left = all
      for (let i = 0; i < 100; i++) left = left.filter((s) => move(s, 0.04))
      expect(left, kind + ' never ends').toHaveLength(0)
    }
  })
  test('the year stands in its place long enough to be read', () => {
    const all = burst('year', 50, 20, 7, COLORS[0]!, half)
    expect(all).toHaveLength(glyphs('2027', 2).length)
    for (let i = 0; i < 30; i++) all.forEach((s) => move(s, 0.05))
    for (const s of all) expect(Math.hypot(s.x - s.tx!, s.y - s.ty!)).toBeLessThan(0.5)
    const xs = glyphs('2027', 2).map(([x]) => x)
    expect(Math.min(...xs) + Math.max(...xs), 'the digits are centred').toBeCloseTo(0)
  })
  test('a spark darkens in steps', () => {
    expect([0, 0.5, 0.9].map((age) => shade({ age, life: 1 }))).toEqual([0, 1, 2])
  })
})
