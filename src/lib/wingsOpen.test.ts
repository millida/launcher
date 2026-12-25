import { describe, expect, test } from 'bun:test'
import { BREATH_SHARE, openSpan, swing } from './wingsOpen'

describe('крылья в витрине раскрыты', () => {
  test('из цикла берётся отрезок вокруг самого широкого кадра', () => {
    const span = openSpan([1, 1, 5, 9, 10, 9, 5, 1], 8)!
    expect(span).toEqual({ mid: 4, half: 1 })
    for (let s = 0; s < 30; s += 0.1) expect(Math.abs(swing(span, s) - 4)).toBeLessThanOrEqual(1)
  })
  test('награда только дышит: отрезок короче, самый широкий кадр внутри', () => {
    const width = [1, 4, 7, 8, 9.5, 10, 9.4, 8, 7, 4]
    expect(openSpan(width, 10)).toEqual({ mid: 5, half: 2 })
    expect(openSpan(width, 10, BREATH_SHARE)).toEqual({ mid: 5, half: 1 })
  })
  test('отрезок через край цикла не рвётся', () => {
    expect(openSpan([10, 9, 1, 1, 1, 1, 1, 9], 8)).toEqual({ mid: 0, half: 1 })
  })
  test('раскрыты всегда — цикл играет целиком', () => {
    expect(openSpan([9, 10, 9, 10], 4)).toBeNull()
    expect(openSpan([], 4)).toBeNull()
  })
})
