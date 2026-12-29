import { beforeEach, expect, mock, test } from 'bun:test'

const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
} as Storage

const setCalls: boolean[] = []
let refuse = false
mock.module('../ipc/tauri', () => ({ hasTauri: () => true }))
mock.module('../ipc/commands', () => ({
  autostartState: async () => false,
  autostartSet: async (on: boolean) => {
    setCalls.push(on)
    if (refuse) throw new Error('Access is denied. (os error 5)')
    return on
  },
}))
const prefs = new Map<string, string>()
mock.module('./prefs', () => ({ writePref: (k: string, v: string) => void prefs.set(k, v) }))
const { autostartForNewcomer, setAutostart } = await import('./autostart')

beforeEach(() => {
  store.clear()
  prefs.clear()
  setCalls.length = 0
  refuse = false
})

test('новичку автозапуск включён сразу, второй раз систему не трогаем', async () => {
  await autostartForNewcomer()
  await autostartForNewcomer()
  expect(setCalls).toEqual([true])
  expect(store.get('m-autostart')).toBe('1')
  expect(prefs.get('m-autostart-note'), 'о первом старте с системой ядро должно сказать').toBe('due')
})

test('кто ответил «Не нужно», выключил сам или уже включил, у того ничего не меняется', async () => {
  for (const was of ['0', '1']) {
    store.set('m-autostart', was)
    await autostartForNewcomer()
    expect(store.get('m-autostart')).toBe(was)
  }
  await setAutostart(false)
  setCalls.length = 0
  await autostartForNewcomer()
  expect(setCalls).toEqual([])
})

test('система отказала: больше не пробуем', async () => {
  refuse = true
  await autostartForNewcomer().catch(() => {})
  expect(store.get('m-autostart')).toBe('0')
  expect(prefs.size).toBe(0)
  refuse = false
  await autostartForNewcomer()
  expect(setCalls).toEqual([true])
})
