import { expect, test } from 'bun:test'
import type { Rules } from '../../lib/rubies'

globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {}, key: () => null, length: 0 } as Storage
const { commonCoins } = await import('./caseContents')
const rules = (item: object) => ({ chests: { items: [{ tier: 'COMMON', title: '', chances: [], ...item }], pityAfter: 50 } }) as unknown as Pick<Rules, 'chests'>

test('сундук за игру показывает числа службы, а не таблицу сборки', () => {
  expect(commonCoins(rules({ shards: { min: 7, max: 21 }, rubies: null }))).toEqual([{ kind: 'shards', min: 7, max: 21, always: true }])
  expect(commonCoins(rules({ shards: { min: 7, max: 21 }, rubies: { pct: 4, min: 1, max: 3 } }))).toEqual([{ kind: 'shards', min: 7, max: 21, always: true }, { kind: 'rubies', min: 1, max: 3, always: false }])
})

test('старая служба или нет связи — таблица сборки', () => {
  expect(commonCoins(null)).toEqual([{ kind: 'shards', min: 5, max: 10, always: true }])
})
