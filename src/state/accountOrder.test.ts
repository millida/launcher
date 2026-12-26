import { expect, test } from 'bun:test'

const store = new Map<string, string>()
;(globalThis as Record<string, unknown>).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
const { dropPin, orderAccounts } = await import('./accountOrder')

const list = ['a', 'b', 'c', 'd'].map((id) => ({ id }))
const ids = (l: { id: string }[]) => l.map((x) => x.id).join('')

test('закреплённые первыми и по своему порядку, дальше последние игравшие, дальше как добавляли', () => {
  expect(ids(orderAccounts(list, { pins: ['d', 'нет такого', 'b'], used: { c: 5 } }))).toBe('dbca')
  expect(ids(orderAccounts(list, { pins: [], used: {} }))).toBe('abcd')
  expect(ids(orderAccounts(list, { pins: [], used: { b: 1, d: 9 } }))).toBe('dbac')
})

test('перетащили: встаёт на место, а дальше закреплённых — последним из них', () => {
  expect(dropPin(['a', 'b'], 'c', 0)).toEqual(['c', 'a', 'b'])
  expect(dropPin(['a', 'b'], 'a', 1)).toEqual(['b', 'a'])
  expect(dropPin(['a'], 'c', 7)).toEqual(['a', 'c'])
})
