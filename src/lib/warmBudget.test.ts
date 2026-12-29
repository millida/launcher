import { beforeEach, describe, expect, test } from 'bun:test'
import { WARM_PER_DAY, spendWarm } from './warmBudget'

const DAY = 86_400_000
const kept = new Map<string, string>()
beforeEach(() => {
  kept.clear()
  ;(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }
})

describe('spendWarm', () => {
  test('за сутки отдаёт ровно запас, со следующего дня — снова', () => {
    let got = 0
    for (let i = 0; i < WARM_PER_DAY + 50; i++) if (spendWarm(DAY * 10 + i)) got++
    expect(got).toBe(WARM_PER_DAY)
    expect(spendWarm(DAY * 11)).toBe(true)
  })
  test('испорченная запись не запирает загрузку', () => {
    kept.set('warm-models', 'мусор')
    expect(spendWarm(DAY)).toBe(true)
  })
})
