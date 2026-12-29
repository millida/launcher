import { expect, test } from 'bun:test'
import { clockText } from './clock'

test('the countdown never shows a minus and rounds up to the second it will fire', () => {
  expect(clockText(2 * 3_600_000 + 5 * 60_000 + 9_000)).toBe('02:05:09')
  expect(clockText(400)).toBe('00:00:01')
  expect(clockText(-5)).toBe('00:00:00')
})
