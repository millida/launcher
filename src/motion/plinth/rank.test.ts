import { expect, test } from 'bun:test'
import { bestNumber, rankOf } from './rank'

test('the first one, the fine ones and the rest', () => {
  expect(rankOf(1)).toBe('first')
  for (const n of [2, 7, 10, 69, 77, 100, 111, 777, 7777, 1000, 1337, 2027, 123, 1234]) expect([n, rankOf(n)]).toEqual([n, 'fine'])
  for (const n of [11, 12, 20, 42, 66, 88, 99, 121, 200, 214, 321, 900, 990, 1221, 2000, 4321, 48213]) expect([n, rankOf(n)]).toEqual([n, 'plain'])
})

test('of the numbers worn the first one stands under the hero, then a fine one, then the earliest', () => {
  expect(bestNumber([])).toBeNull()
  expect(bestNumber([0])).toBeNull()
  expect(bestNumber([214, 48, 990])).toBe(48)
  expect(bestNumber([12, 777, 2222])).toBe(777)
  expect(bestNumber([7, 1, 777])).toBe(1)
})
