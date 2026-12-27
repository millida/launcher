import { describe, expect, test } from 'bun:test'
import { aroundPacks, nearPack, perWeek, timesCheaper, usualKopecks, yearDeal, yearMonth } from './plusWorth'

const packs = [
  { code: 'starter', rubies: 1490, kopecks: 9900, oneTime: true },
  { code: 'bag', rubies: 1375, kopecks: 19900 },
  { code: 'pouch', rubies: 2500, kopecks: 34900 },
  { code: 'vault', rubies: 30000, kopecks: 300000 },
]

describe('what the subscription is worth', () => {
  test('the same rubies are priced by the nearest usual pack, never by a one-time offer', () => {
    expect(nearPack(2100, packs)?.code).toBe('pouch')
    expect(usualKopecks(2100, packs)).toBe(29300)
    expect(nearPack(1490, packs)?.code).toBe('bag')
    expect(usualKopecks(2100, [])).toBe(0)
  })
  test('the neighbours by size get the subscription label', () => {
    expect(aroundPacks(2100, packs).map((p) => p.code)).toEqual(['bag', 'pouch'])
    expect(aroundPacks(100, packs).map((p) => p.code)).toEqual(['bag'])
    expect(aroundPacks(99999, packs).map((p) => p.code)).toEqual(['vault'])
    expect(aroundPacks(2100, [])).toEqual([])
  })
  test('the yearly month comes from the price list and only when it is on sale', () => {
    const terms = [{ tier: 'PLUS' as const, months: 1, priceKopecks: 29900 }, { tier: 'PLUS' as const, months: 12, priceKopecks: 215300, available: true }]
    expect(yearMonth(terms, 'PLUS')).toBe(17900)
    expect(yearMonth(terms, 'DIAMOND')).toBeNull()
    expect(yearMonth([{ tier: 'PLUS', months: 12, priceKopecks: 215300, available: false }], 'PLUS')).toBeNull()
    expect(yearMonth(undefined, 'PLUS')).toBeNull()
  })
  test('a year is shown against twelve months of the same price list', () => {
    const terms = [{ tier: 'PLUS' as const, months: 1, priceKopecks: 29900 }, { tier: 'PLUS' as const, months: 12, priceKopecks: 215300, discountPct: 40, available: true }, { tier: 'DIAMOND' as const, months: 1, priceKopecks: 53900 }, { tier: 'DIAMOND' as const, months: 12, priceKopecks: 388100 }]
    expect(yearDeal(terms, 'PLUS')).toEqual({ month: 29900, perMonth: 17900, total: 215300, full: 358800, save: 143500, pct: 40 })
    expect(yearDeal(terms, 'DIAMOND')).toEqual({ month: 53900, perMonth: 32300, total: 388100, full: 646800, save: 258700, pct: 40 })
    expect(yearDeal(terms.slice(0, 1), 'PLUS')).toBeNull()
    expect(yearDeal([terms[0]!, { ...terms[1]!, available: false }], 'PLUS')).toBeNull()
    expect(yearDeal([terms[0]!, { ...terms[1]!, priceKopecks: 400000 }], 'PLUS')).toBeNull()
    expect(yearDeal(undefined, 'PLUS')).toBeNull()
  })
  test('the same price is not called a better deal', () => {
    expect(timesCheaper(29300, 17900)).toBe(1.6)
    expect(timesCheaper(29300, 29900)).toBeNull()
    expect(timesCheaper(0, 17900)).toBeNull()
    expect(timesCheaper(29300, null)).toBeNull()
  })
  test('3 000 rubies a month are 1.4 times cheaper in the subscription', () => {
    expect(usualKopecks(3000, packs)).toBe(41900)
    expect(timesCheaper(usualKopecks(3000, packs), 29900)).toBe(1.4)
  })
  test('nine chests in a 28-day season are two a week', () => {
    expect(perWeek(9, 28)).toBe(2)
    expect(perWeek(11, 31)).toBe(2)
    expect(perWeek(1, 28)).toBe(1)
  })
})
