import { expect, test } from 'bun:test'
import { lobbyMotion } from './lobbyMotion'

test('the portal finishes its scene when the game process appears', () => {
  expect(lobbyMotion(true, true, true, true)).toEqual({ paused: false, cap: 20 })
  expect(lobbyMotion(true, true, false, true).paused).toBe(true)
})

test('the lite lobby keeps moving at a limited rate before the game starts', () => {
  expect(lobbyMotion(true, false, false, true)).toEqual({ paused: false, cap: 15 })
  expect(lobbyMotion(true, false, false, false).paused).toBe(true)
  expect(lobbyMotion(false, true, false, true).paused).toBe(false)
})
