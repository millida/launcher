import { beforeEach, expect, mock, test } from 'bun:test'

const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
} as Storage

const prefs = new Map<string, string>()
const asked: string[] = []
const joined: unknown[][] = []
let held: string | null = null
let answer = true

mock.module('../ipc/tauri', () => ({ hasTauri: () => true }))
mock.module('./prefs', () => ({ readPref: (k: string, d: string) => prefs.get(k) ?? d, writePref: (k: string, v: string) => void prefs.set(k, v) }))
mock.module('./api', () => ({
  api: async (path: string) => {
    asked.push(path)
    if (path.includes('invite-held')) return { code: held }
    return { name: 'Мир Славы', address: 'slava.example.org', version: '1.21.11', status: 'RUNNING', playersOnline: 3, owner: { nickname: 'Slava' } }
  },
}))
mock.module('./joinServer', () => ({ quickJoin: async (...a: unknown[]) => void joined.push(a) }))
mock.module('./telemetry', () => ({ track: () => {} }))
mock.module('../state/playStats', () => ({ rememberServerName: () => {} }))
mock.module('../state/confirm', () => ({ uiConfirm: async () => answer }))

const load = async () => (await import('./heldInvite?' + Math.random())) as typeof import('./heldInvite')

beforeEach(() => {
  prefs.clear()
  asked.length = 0
  joined.length = 0
  held = null
  answer = true
})

test('система называется так же, как её пишет страница приглашения', async () => {
  const { systemOf } = await load()
  expect([systemOf('Win32'), systemOf('MacIntel'), systemOf('Linux x86_64')]).toEqual(['windows', 'macos', 'linux'])
})

test('видно, кто и куда зовёт; спящий сервер не говорит, что там играют', async () => {
  const { inviteWords } = await load()
  expect(inviteWords({ name: 'Мир Славы', owner: { nickname: 'Slava' }, status: 'RUNNING', playersOnline: 3 })).toEqual({ title: 'Slava зовёт к себе', text: '«Мир Славы» · 3 играют' })
  expect(inviteWords({ name: 'Мир Славы', owner: null, status: 'SLEEPING', playersOnline: 3 })).toEqual({ title: 'Тебя зовут на сервер', text: '«Мир Славы»' })
})

test('приглашение нашлось — одно нажатие ведёт на сервер друга с его версией', async () => {
  held = 'abc12'
  await (await load()).askHeldInvite()
  expect(joined).toEqual([['slava.example.org', 'Мир Славы', false, ['1.21.11']]])
  expect(prefs.get('m-held-invite')).toBe('')
})

test('никто не звал — ничего не спрашиваем; «Позже» не заводит игру', async () => {
  await (await load()).askHeldInvite()
  expect(asked).toHaveLength(1)
  held = 'abc12'
  answer = false
  await (await load()).askHeldInvite()
  expect(joined).toHaveLength(0)
})

test('первый запуск оборвало обновление — код уже у нас, второй раз служба его не отдаст', async () => {
  prefs.set('m-held-invite', 'abc12')
  await (await load()).askHeldInvite()
  expect(asked.some((p) => p.includes('invite-held'))).toBe(false)
  expect(joined).toHaveLength(1)
})
