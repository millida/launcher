import { expect, test } from 'bun:test'
import { contentsCase, isNightChest } from './nightChest'

test('the chest of the New Year night holds what the «Новогодний» of the shop holds', () => {
  expect(isNightChest({ source: 'NYNIGHT' })).toBe(true)
  expect(contentsCase({ source: 'nynight' })).toBe('newyear')
  expect(contentsCase({ source: 'PASS' }), 'a chest of the pass keeps the contents of a play chest').toBeUndefined()
  expect(contentsCase({ source: 'GIFT', caseId: 'wings' })).toBe('wings')
})
