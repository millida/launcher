import { expect, test } from 'bun:test'
import { caseCut } from './caseTheme'

test('a chest shows the old price only when the service named a higher one', () => {
  expect(caseCut({ price: 1280, priceWas: 1600 })).toEqual({ was: 1600, pct: 20 })
  for (const priceWas of [undefined, 0, 1280, 1000, NaN, Infinity, '1600' as unknown as number]) expect(caseCut({ price: 1280, priceWas })).toBeNull()
  expect(caseCut({ price: 0, priceWas: 1600 })).toBeNull()
})
