import { describe, expect, test } from 'bun:test'
import { RARITY_ORDER } from '../../shop/rarity'
import { BEG, forceOf, GIFT_MS, SLAM_STOP } from './gift'

describe('подарок', () => {
  test('сила растёт с редкостью и не выходит за четыре уровня', () => {
    const f = RARITY_ORDER.map((r) => forceOf(r))
    expect(f.every((x, i) => !i || x >= f[i - 1]!)).toBe(true)
    expect(f[0]).toBe(0)
    expect(Math.max(...f)).toBe(SLAM_STOP.length - 1)
    expect(forceOf(null)).toBe(0)
  })
  test('«Открыть» можно нажать не позже чем через секунду с небольшим', () => {
    for (const stop of SLAM_STOP) expect(GIFT_MS.shadow + GIFT_MS.fall + 40 + stop + GIFT_MS.hop).toBeLessThan(1100)
  })
  test('ждущий сундук чаще спокоен, чем прыгает', () => {
    expect(BEG.breathe + BEG.rest).toBeGreaterThan((BEG.crouch + BEG.hop) * 3)
  })
})
