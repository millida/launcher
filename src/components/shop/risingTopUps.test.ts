import { expect, test } from 'bun:test'
import type { FragmentCard, ItemRef } from '../../lib/rubies'

globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {}, key: () => null, length: 0 } as Storage
const { riseOf } = await import('./risingTopUps')
const NOW = Date.parse('2027-01-08T12:00:00Z')
const AT = '2027-01-09T21:00:00.000Z'
const card = (code: string, over: Partial<FragmentCard>): FragmentCard => ({ item: { code, name: code, slot: 'HAT', rarity: 'COMMON', preview: null } as ItemRef, have: 14, need: 15, topUp: 10, ...over })

test('в окне только вещи, чья докупка подорожает, первой — где теряют больше', () => {
  const rise = riseOf([card('EARMUFFS', { topUpNext: 40, topUpNextAt: AT }), card('PLAIN', {}), card('CAPE', { have: 175, need: 200, topUp: 1130, topUpNext: 2250, topUpNextAt: AT })], NOW)
  expect(rise?.at).toBe(AT)
  expect(rise?.items.map((x) => [x.card.item.code, x.missing, x.now, x.next])).toEqual([['CAPE', 25, 1130, 2250], ['EARMUFFS', 1, 10, 40]])
})

test('нет полей, срок прошёл, цена не выросла, докупить нельзя — показывать нечего', () => {
  expect(riseOf(undefined, NOW)).toBeNull()
  expect(riseOf([card('A', {})], NOW)).toBeNull()
  expect(riseOf([card('A', { topUpNext: 40, topUpNextAt: '2027-01-07T21:00:00.000Z' })], NOW)).toBeNull()
  expect(riseOf([card('A', { topUpNext: 10, topUpNextAt: AT })], NOW)).toBeNull()
  expect(riseOf([card('A', { topUpNext: 40, topUpNextAt: AT, buyable: false })], NOW)).toBeNull()
})
