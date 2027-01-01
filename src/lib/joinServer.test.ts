import { expect, test } from 'bun:test'

const storage = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage ??= {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => void storage.set(key, value),
  removeItem: (key: string) => void storage.delete(key),
}
Object.defineProperty(globalThis, '__HAS_BUNDLED_MUSIC__', { value: false, configurable: true })
Object.defineProperty(globalThis, '__BUNDLED_VIDEOS__', { value: [], configurable: true })

const { buildForServer } = await import('./joinServer')
const { useProfiles } = await import('../state/profiles')
const { useBuildPicker } = await import('../state/buildPicker')
const { useConfirm } = await import('../state/confirm')
const { useLobby } = await import('../state/lobbyMode')
const { useUi } = await import('../state/ui')

const vanilla = { name: 'Minecraft 26.3', version: '26.3', fabric: false, loader: 'vanilla' }
const forge = { name: 'Forge 1.20.1', version: '1.20.1', fabric: false, loader: 'forge' }
const cases = [
  { selected: forge.name, lobbyBuild: null, expectsPicker: true },
  { selected: vanilla.name, lobbyBuild: forge.name, expectsPicker: true },
  { selected: vanilla.name, lobbyBuild: null, expectsPicker: false },
]

for (const { selected, lobbyBuild, expectsPicker } of cases) {
  test(`server with no version and active build ${selected}, lobby build ${lobbyBuild ?? 'none'}`, async () => {
    const previous = useProfiles.getState()
    const previousLobby = useLobby.getState().picked
    const previousScreen = useUi.getState().screen
    useProfiles.setState({ profiles: [vanilla, forge], selected })
    useUi.setState({ screen: 'play' })
    useLobby.setState({ picked: lobbyBuild ? { kind: 'build', name: lobbyBuild } : null })
    const join = buildForServer({ ip: 'example.com', name: 'Example server' }, [])
    try {
      expect(useBuildPicker.getState().open, 'the player chooses explicitly if the launch would use another build').toBe(expectsPicker)
      expect(useConfirm.getState().open, 'confirming is enough when the fallback is the active build').toBe(!expectsPicker)
      if (expectsPicker) useBuildPicker.getState().choose(vanilla.name)
      else useConfirm.getState().close('yes')
      expect(await join).toBe(vanilla.name)
    } finally {
      if (useBuildPicker.getState().open) useBuildPicker.getState().choose(null)
      if (useConfirm.getState().open) useConfirm.getState().close('dismiss')
      useProfiles.setState({ profiles: previous.profiles, selected: previous.selected })
      useUi.setState({ screen: previousScreen })
      useLobby.setState({ picked: previousLobby })
    }
  })
}
