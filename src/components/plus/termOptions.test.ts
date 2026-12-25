import { describe, expect, test } from 'bun:test'
import type { PlusStatus } from '../../lib/gameProfile'
import { nextCharge, startPeriod, termOptions } from './termOptions'

const status = (over: Partial<PlusStatus> = {}) => ({
  active: false, paidUntil: null, canceled: false, priceKopecks: 29900, items: 0, checkout: 'gateway',
  terms: [
    { tier: 'PLUS', months: 1, priceKopecks: 29900, discountPct: 0, available: true, availableFrom: null },
    { tier: 'PLUS', months: 12, priceKopecks: 215300, discountPct: 40, available: true, availableFrom: null },
  ],
  ...over,
}) as PlusStatus

describe('subscription terms', () => {
  test('the year stands first and is chosen for a new buyer', () => {
    expect(termOptions(status(), 'PLUS', true).map((x) => [x.months, x.amount, x.discount])).toEqual([[12, 215300, 40], [1, 29900, 0]])
    expect(startPeriod(status())).toBe(12)
    expect(startPeriod(null)).toBe(12)
  })
  test('an active subscription keeps its own term', () => {
    expect(startPeriod(status({ active: true, months: 1 }))).toBe(1)
    expect(startPeriod(status({ active: true, months: 12 }))).toBe(12)
  })
  test('a foreign price list has no year', () => {
    expect(termOptions(status(), 'PLUS', false, { displayCurrency: 'USD', priceMinor: 399, chargeKopecks: 0 } as never).map((x) => x.months)).toEqual([1])
  })
  test('the next charge falls on the same day, or on the last day of a shorter month', () => {
    expect(nextCharge(12, new Date(2026, 11, 24)).toDateString()).toBe(new Date(2027, 11, 24).toDateString())
    expect(nextCharge(1, new Date(2027, 0, 31)).toDateString()).toBe(new Date(2027, 1, 28).toDateString())
  })
})
