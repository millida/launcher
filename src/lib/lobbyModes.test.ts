import { describe, expect, test } from 'bun:test'
import type { Profile } from '../ipc/commands'
import type { LobbyMode } from '../state/lobbyMode'
import { modeName, pickList, recentBuilds } from './lobbyModes'

const build = (name: string): LobbyMode => ({ kind: 'build', name })
const server: LobbyMode = { kind: 'server', slug: 'mineland', name: 'Mineland', ip: 'mc.mineland.net', logo: null, banner: null, versions: [], licensed: false }
const newest: LobbyMode = { kind: 'version', version: '26.2' }
const names = (list: LobbyMode[]) => list.map(modeName)

describe('what the lobby can be switched to', () => {
  test('the build played last stands first, never played ones keep their order', () => {
    const profiles = ['Old', 'New', 'Fresh'].map((name) => ({ name }) as Profile)
    expect(names(recentBuilds(profiles, [{ key: 'Old', last: 100 }, { key: 'New', last: 200 }]))).toEqual(['New', 'Old', 'Fresh'])
  })

  // выбрано, свои сборки, прочее -> список
  const cases: [string, LobbyMode | null, LobbyMode[], LobbyMode[], string[]][] = [
    ['a chosen build does not jump out of its place', build('B'), [build('A'), build('B')], [newest], ['A', 'B', 'Minecraft 26.2']],
    ['a server from the catalog is kept on top: it is nowhere else in the list', server, [build('A')], [newest], ['Mineland', 'A', 'Minecraft 26.2']],
    ['a clean version the player already has is not offered twice', null, [build('Minecraft 26.2')], [newest], ['Minecraft 26.2']],
    ['the chosen version is not repeated below', newest, [build('A')], [newest], ['Minecraft 26.2', 'A']],
  ]
  for (const [name, chosen, builds, more, want] of cases) test(name, () => expect(names(pickList(chosen, builds, more))).toEqual(want))
})
