import { describe, expect, test } from 'bun:test'
import { RETRY_FORGET_MS, RETRY_MAX_S, RETRY_SPREAD, recallAttempt, rememberAttempt, retryDelaySec } from './retry'

describe('the pause before the next automatic retry grows and stops growing', () => {
  const cases: Array<[number, number, string]> = [
    [0, 5, 'the first retry comes soon: most failures are a blip'],
    [1, 10, 'each failure doubles the pause'],
    [3, 40, 'the pause keeps doubling'],
    [4, 60, 'the pause is capped at a minute'],
    [12, 60, 'a long outage does not stretch the pause past the cap'],
    [-1, 5, 'a broken counter never retries faster than the first pause'],
  ]
  for (const [attempt, want, why] of cases)
    test(why, () => {
      expect(retryDelaySec(attempt, () => 0), why).toBe(want)
    })
})

describe('players whose screens failed together do not retry together', () => {
  const cases: Array<[number, number, number, string]> = [
    [0, 1, 8, 'the top of the spread: half again the first pause, rounded to a whole second'],
    [0, 0.5, 6, 'the middle of the spread'],
    [4, 1, RETRY_MAX_S * (1 + RETRY_SPREAD), 'the cap is spread too, or a long outage would line everyone up on it'],
  ]
  for (const [attempt, roll, want, why] of cases)
    test(why, () => {
      expect(retryDelaySec(attempt, () => roll), why).toBe(want)
    })

  test('the spread never makes a retry come sooner than the plain pause', () => {
    for (let attempt = 0; attempt < 8; attempt++)
      for (const roll of [0, 0.3, 0.7, 1]) expect(retryDelaySec(attempt, () => roll)).toBeGreaterThanOrEqual(retryDelaySec(attempt, () => 0))
  })
})

describe('a place keeps its retry count while its screen swaps the error for a skeleton and back', () => {
  const now = 1_000_000
  const cases: Array<{ key: string | undefined; saved?: number; age: number; want: number; why: string }> = [
    { key: 'shop', saved: 3, age: 1_000, want: 3, why: 'the error came back after a retry: the pause keeps growing instead of hammering every 5 s' },
    { key: 'servers', saved: 2, age: RETRY_FORGET_MS, want: 0, why: 'an old failure is forgotten, the next one starts with a short pause' },
    { key: 'never', age: 0, want: 0, why: 'a place that never failed starts from the first pause' },
    { key: undefined, saved: 5, age: 0, want: 0, why: 'without a key nothing is shared between places' },
  ]
  for (const c of cases)
    test(c.why, () => {
      if (c.saved !== undefined) rememberAttempt(c.key, c.saved, now - c.age)
      expect(recallAttempt(c.key, now), c.why).toBe(c.want)
    })
})
