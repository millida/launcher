import { describe, expect, test } from 'bun:test'
import { activeSection, steadySection } from './sectionSpy'

describe('section under the bar', () => {
  const tops = [0, 1300, 2000, 9000]
  test('follows the scroll and goes back', () => {
    expect([0, 1100, 1250, 1999, 8000, 8950, 1250, 0].map((y) => activeSection(tops, y, 20000, 100))).toEqual([0, 0, 1, 2, 2, 3, 1, 0])
  })
  test('short tail sections all get their turn and the end lights the last one', () => {
    const short = [0, 400, 800, 1100, 1400]
    const seen = new Set<number>()
    for (let y = 0; y <= 850; y += 5) seen.add(activeSection(short, y, 850, 100))
    expect([...seen]).toEqual([0, 1, 2, 3, 4])
    expect(activeSection(short, 850, 850, 100)).toBe(4)
    expect(activeSection(short, 0, 850, 100)).toBe(0)
  })
  test('a feed that does not scroll keeps the first section', () => {
    expect(activeSection([0, 300, 600], 0, 0, 100)).toBe(0)
  })
})

describe('steady section', () => {
  const tops = [0, 1300, 2000, 9000]
  const run = (ys: number[], was = 0) => ys.map((y) => (was = steadySection(tops, y, 20000, 100, was)))
  test('a jitter on the border does not flip the chip', () => {
    expect(run([1199, 1201, 1199, 1205, 1195])).toEqual([0, 0, 0, 0, 0])
    expect(run([1230, 1199, 1205, 1190, 1170], 0)).toEqual([1, 1, 1, 1, 0])
  })
  test('a real move lights the new section, both ends stay reachable', () => {
    expect(run([1400, 2500, 9500, 2500, 0])).toEqual([1, 2, 3, 2, 0])
    expect(steadySection([0, 400, 800], 300, 300, 100, 0)).toBe(2)
  })
})
