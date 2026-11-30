import { expect, mock, test } from 'bun:test'

type P = { name: string; version: string; fabric: boolean; loader: string; icon: null }
const prof = (name: string): P => ({ name, version: '1.20.1', fabric: false, loader: 'forge', icon: null })

let answers: Array<() => Promise<P[]>> = []

mock.module('../ipc/tauri', () => ({ hasTauri: () => true }))
mock.module('../ipc/commands', () => ({
  listProfiles: () => (answers.shift() ?? (async () => []))(),
  getProfileGroups: async () => ({}),
  protectedBuilds: async () => [],
  listContent: async () => [],
}))
mock.module('../lib/telemetry', () => ({ setInventory: () => {} }))
mock.module('../lib/demo', () => ({ DEMO_USER: false }))

const { useProfiles } = await import('./profiles')

const later = <T,>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms))

test('a list asked before an install does not overwrite the one asked after it', async () => {
  useProfiles.setState({ profiles: [], selected: null })
  answers = [() => later(40, [prof('Arcania')]), () => later(5, [prof('Arcania'), prof('Immortal')])]
  const old = useProfiles.getState().refresh()
  useProfiles.getState().setSelected('Immortal')
  const fresh = useProfiles.getState().refresh()
  await Promise.all([old, fresh])
  expect(useProfiles.getState().profiles.map((p) => p.name)).toEqual(['Arcania', 'Immortal'])
  expect(useProfiles.getState().selected).toBe('Immortal')
})

test('a failed read keeps the list instead of emptying it', async () => {
  useProfiles.setState({ profiles: [prof('Arcania') as never], selected: 'Arcania' })
  answers = [() => Promise.reject(new Error('profiles.json занят'))]
  await useProfiles.getState().refresh()
  expect(useProfiles.getState().profiles.map((p) => p.name)).toEqual(['Arcania'])
})
