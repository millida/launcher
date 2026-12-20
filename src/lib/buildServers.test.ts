import { beforeEach, describe, expect, mock, test } from 'bun:test'
import { readFileSync } from 'node:fs'

const DAMAGED = 'EOF while parsing a list at line 1 column 2'
let damaged = false
const toasts: Array<[string, string | undefined]> = []

const commands = await import('../ipc/commands')
mock.module('../ipc/commands', () => ({
  ...commands,
  addServer: async () => {
    if (damaged) throw DAMAGED
    return []
  },
  removeServer: async () => {
    if (damaged) throw DAMAGED
    return []
  },
}))
const ui = await import('../state/ui')
mock.module('../state/ui', () => ({
  ...ui,
  showToast: (text: string, kind?: string) => void toasts.push([text, kind]),
}))

const { addBuildServer, removeBuildServer } = await import('./buildServers')

beforeEach(() => {
  toasts.length = 0
})

describe('server list actions of a build', () => {
  const cases: Array<[string, () => Promise<boolean>, boolean, boolean, string]> = [
    ['add, file readable', () => addBuildServer('Pack', 'Mine', 'mc.example.net'), false, true, 'a saved server needs no error'],
    ['add, file damaged', () => addBuildServer('Pack', 'Mine', 'mc.example.net'), true, false, '«Добавить» used to do nothing: the player must see the core reason'],
    ['remove, file readable', () => removeBuildServer('Pack', 'mc.example.net'), false, true, 'a removed server needs no error'],
    ['remove, file damaged', () => removeBuildServer('Pack', 'mc.example.net'), true, false, '«Убрать сервер» used to do nothing: the player must see the core reason'],
  ]
  for (const [name, run, broken, ok, why] of cases) {
    test(name, async () => {
      damaged = broken
      expect(await run(), why).toBe(ok)
      expect(toasts.map(([, kind]) => kind), why).toEqual(broken ? ['error'] : [])
      if (broken) expect(toasts[0][0], 'the toast carries what the core said, as the other build actions do').toContain(DAMAGED)
    })
  }

  test('the build page goes through these actions', () => {
    const page = readFileSync(new URL('../modals/InstancePage.tsx', import.meta.url), 'utf8')
    expect(page).toContain('void removeBuildServer(profile!, s2.ip)')
    expect(page).toContain('void addBuildServer(profile!, wsName.trim() || ip, ip)')
  })
})
