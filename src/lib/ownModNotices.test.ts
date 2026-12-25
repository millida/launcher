import { beforeEach, expect, mock, test } from 'bun:test'

const heard = new Map<string, (n: never) => void>()
const toasts: string[] = []
const sent: Array<[string, Record<string, unknown> | undefined]> = []

// Настоящие модули остаются под подменой: соседние тесты берут из них другое.
const events = await import('../ipc/events')
const commands = await import('../ipc/commands')
const ui = await import('../state/ui')
const telemetry = await import('./telemetry')
mock.module('../ipc/events', () => ({ ...events, on: (name: string, run: (n: never) => void) => (heard.set(name, run), Promise.resolve(() => heard.delete(name))) }))
mock.module('../ipc/commands', () => ({ ...commands, loadProfileSettings: (p: string) => (p === 'Авалория' ? Promise.resolve({ catalogPackSlug: 'avaloria' }) : Promise.reject(new Error('no settings'))) }))
mock.module('../state/ui', () => ({ ...ui, showToast: (msg: string) => void toasts.push(msg) }))
mock.module('./telemetry', () => ({ ...telemetry, track: (type: string, data?: Record<string, unknown>) => void sent.push([type, data]) }))
const { watchOwnMod } = await import('./ownModNotices')

const back = async (n: { profile: string; version: string; tell: boolean }) => {
  heard.get('own-mod-returned')?.(n as never)
  await new Promise((r) => setTimeout(r, 0))
}

beforeEach(() => {
  toasts.length = 0
  sent.length = 0
  watchOwnMod()
})

test('мод вернулся: одна строка вошедшему игроку, сборка каталога в статистике — по слагу', async () => {
  await back({ profile: 'Авалория', version: '0.3.35', tell: true })
  expect(toasts).toEqual(['Millida снова включён'])
  expect(sent).toEqual([['perf', { what: 'own_mod_returned', ver: '0.3.35', build: 'catalog:avaloria' }]])
})

test('без входа в Millida строки нет, а отметка есть; имя своей сборки в неё не попадает', async () => {
  await back({ profile: 'Сборка Васи', version: '0.3.35', tell: false })
  expect(toasts).toEqual([])
  expect(sent.length).toBe(1)
  expect(sent[0]?.[1]?.build).toMatch(/^custom:[0-9a-f]{8}$/)
})
