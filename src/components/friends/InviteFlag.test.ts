import { expect, test } from 'bun:test'
import { flagSpots } from './InviteFlag'

test('лица на каждом знамени лежат внутри полотна и не налезают друг на друга', () => {
  for (const n of [1, 3, 5, 10, 25, 50]) {
    const spots = flagSpots(n)
    expect(spots).toHaveLength(n)
    for (const s of spots) {
      expect(s.side % 8).toBe(0)
      expect(s.x >= 16 && s.y >= 48 && s.x + s.side <= 144 && s.y + s.side <= 224).toBe(true)
    }
    for (const [i, a] of spots.entries())
      for (const b of spots.slice(i + 1)) expect(Math.abs(a.x - b.x) >= a.side || Math.abs(a.y - b.y) >= a.side).toBe(true)
  }
})

test('неполный ряд стоит по центру', () => {
  const [a, b, last] = flagSpots(3)
  expect(last!.x + last!.side / 2).toBe(80)
  expect((a!.x + b!.x + b!.side) / 2).toBe(80)
})
