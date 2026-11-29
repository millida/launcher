import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from 'bun:test'

const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
  configurable: true,
})

let core: () => Promise<unknown> = () => Promise.resolve({ verdict: 'up' })
let asked = 0
const entered: number[] = []
const logins: string[] = []

mock.module('../ipc/tauri', () => ({
  hasTauri: () => false,
  tauri: () => ({
    core: {
      invoke: (cmd: string) => {
        if (cmd !== 'api_reachability') return Promise.reject(new Error('not in this test'))
        asked++
        return core()
      },
    },
  }),
}))
mock.module('./session', () => ({
  enterApp: () => void entered.push(Date.now()),
  showLogin: (reason: string) => void logins.push(reason),
}))

const { checkOfflineEntry, enterWithoutSignIn, useOfflineEntryState } = await import('./offlineEntry')
const { useAccounts } = await import('../state/accounts')

const T0 = Date.parse('2026-11-28T12:00:00Z')

beforeEach(() => {
  useOfflineEntryState.setState({ verdict: null, at: 0, checking: false, offlineSession: false })
  useAccounts.setState({ list: [], active: '' })
  entered.length = 0
  logins.length = 0
  asked = 0
  store.clear()
  setSystemTime(T0)
})

afterEach(() => setSystemTime())

const offlineRows = () => useAccounts.getState().list.filter((a) => a.kind === 'offline')

describe('вход без входа держится только на ответе ядра в этом запуске', () => {
  const refusals: Array<[string, () => Promise<unknown>]> = [
    ['the core reached Millida', () => Promise.resolve({ verdict: 'up' })],
    ['an old core without the command', () => Promise.reject(new Error('command api_reachability not found'))],
    ['the command failed', () => Promise.reject(new Error('ipc timed out'))],
  ]
  for (const [why, answer] of refusals) {
    test('нет обхода: ' + why, async () => {
      core = answer
      store.set('m-offline-entry', 'down')
      const refused = await enterWithoutSignIn({ nick: 'Steve' })
      expect(refused, why).toBe('Войди в аккаунт Millida — это нужно один раз')
      expect(entered, 'the lobby opened without a sign-in while Millida was reachable').toEqual([])
      expect(offlineRows(), 'no account may be created on a refused bypass').toEqual([])
      expect(useOfflineEntryState.getState().offlineSession).toBe(false)
    })
  }

  test('Millida недоступна: офлайн-ник пускает в лобби', async () => {
    core = () => Promise.resolve({ verdict: 'down' })
    expect(await checkOfflineEntry()).toBe('down')
    expect(await enterWithoutSignIn({ nick: 'Steve' })).toBeNull()
    expect(entered.length).toBe(1)
    expect(offlineRows().map((a) => a.nick)).toEqual(['Steve'])
    expect(useOfflineEntryState.getState().offlineSession).toBe(true)
    expect(asked, 'a fresh verdict is not asked twice').toBe(1)
  })

  test('сохранённая лицензия пускает в лобби и становится активной', async () => {
    core = () => Promise.resolve({ verdict: 'offline' })
    const licence = useAccounts.getState().add({ nick: 'Notch', kind: 'microsoft' })
    useAccounts.getState().add({ nick: 'Alex', kind: 'offline' })
    await checkOfflineEntry()
    expect(await enterWithoutSignIn({ accountId: licence.id })).toBeNull()
    expect(useAccounts.getState().active).toBe(licence.id)
    expect(entered.length).toBe(1)
  })

  test('кривой ник не пускает и при упавшей Millida', async () => {
    core = () => Promise.resolve({ verdict: 'down' })
    await checkOfflineEntry()
    for (const nick of ['', 'ab', 'Стив', 'name with space', 'x'.repeat(17)]) {
      expect(await enterWithoutSignIn({ nick }), nick).toBe('Ник: латиница, цифры и _, от 3 до 16 символов')
    }
    expect(entered).toEqual([])
  })

  test('чужой id вместо лицензии не пускает', async () => {
    core = () => Promise.resolve({ verdict: 'down' })
    const offline = useAccounts.getState().add({ nick: 'Alex', kind: 'offline' })
    await checkOfflineEntry()
    expect(await enterWithoutSignIn({ accountId: offline.id })).toBe('Лицензия не найдена — выбери другую или введи ник')
    expect(entered).toEqual([])
  })

  test('устаревший «down» перепроверяется: Millida вернулась — обхода нет', async () => {
    core = () => Promise.resolve({ verdict: 'down' })
    await checkOfflineEntry()
    core = () => Promise.resolve({ verdict: 'up' })
    setSystemTime(T0 + 31_000)
    expect(await enterWithoutSignIn({ nick: 'Steve' })).toBe('Войди в аккаунт Millida — это нужно один раз')
    expect(asked, 'the old verdict was trusted without asking the core again').toBe(2)
    expect(entered).toEqual([])
  })
})
