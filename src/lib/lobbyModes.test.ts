import { expect, test } from 'bun:test'
import type { Profile } from '../ipc/commands'
import { modeName, recentBuilds } from './lobbyModes'

test('the build played last stands first, never played ones keep their order', () => {
  const profiles = ['Old', 'New', 'Fresh'].map((name) => ({ name }) as Profile)
  expect(recentBuilds(profiles, [{ key: 'Old', last: 100 }, { key: 'New', last: 200 }]).map(modeName)).toEqual(['New', 'Old', 'Fresh'])
})
