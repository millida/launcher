import { expect, test } from 'bun:test'
import { undressed } from './figureMood'

test('cold only when the last thing is gone', () => {
  expect(undressed(['a', 'b'], [])).toBe(true)
  expect(undressed(['a', 'b'], ['a'])).toBe(false)
  expect(undressed([], [])).toBe(false)
  expect(undressed([], ['a'])).toBe(false)
})
