import { expect, test } from 'bun:test'
import { shouldShowAfterGame } from './afterGame'

test('after game card: solo only, once a day', () => {
  const now = Date.parse('2026-12-06T12:00:00Z')
  expect(shouldShowAfterGame(null, null, now)).toBe(true)
  expect(shouldShowAfterGame('mc.example.com', null, now)).toBe(false)
  expect(shouldShowAfterGame(null, '2026-12-06', now)).toBe(false)
  expect(shouldShowAfterGame(null, '2026-12-05', now)).toBe(true)
})
