import { expect, test } from 'bun:test'
import { storyFirst } from './chest'

test('a film with a playing hero is told only where he is ready in time', () => {
  const film = (body: unknown, first: string) => ({ track: { body }, segs: [{ name: first }] }) as never
  expect(storyFirst(film({}, 'intro'), false, false)).toBe(true)
  expect(storyFirst(film({}, 'intro'), false, true)).toBe(false) // a weak machine: straight to the blows
  expect(storyFirst(film({}, 'intro'), true, false)).toBe(false) // the second chest in a minute
  expect(storyFirst(film(undefined, 'intro'), false, false)).toBe(false)
  expect(storyFirst(film({}, 'wait0'), false, false)).toBe(false)
})
