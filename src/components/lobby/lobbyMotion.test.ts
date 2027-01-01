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

test('the figure of the lobby says that the launch scene is playing', async () => {
  const figure = await Bun.file(new URL('./LobbyCharacter.tsx', import.meta.url)).text()
  expect(figure, 'without it the portal froze in the air as soon as the game process appeared').toContain('lobbyMotion(!shop && lite, playing, acting, charAnim)')
})
