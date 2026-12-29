import { beforeEach, expect, mock, test } from 'bun:test'
import type { FoundInstance } from '../ipc/commands'

const prefs = new Map<string, string>()
const toasts: string[] = []
const asked: string[] = []
let found: () => Promise<FoundInstance[]> = async () => []
let profiles: { name: string }[] = []
mock.module('../ipc/tauri', () => ({ hasTauri: () => true }))
mock.module('../ipc/commands', () => ({
  scanImports: () => found(),
  moveInstance: async (path: string) => {
    asked.push('move ' + path)
    if (path.includes('busy')) throw new Error('Prism открыт')
    return { profile: { name: 'whole ' + path } }
  },
  importInstance: async (path: string, name: string) => {
    asked.push('copy ' + path)
    if (path.includes('broken')) throw new Error('нет файлов')
    return { profile: { name }, left_behind: [] }
  },
}))
mock.module('../lib/prefs', () => ({ readPref: (k: string, or: string) => prefs.get(k) ?? or, writePref: (k: string, v: string) => void prefs.set(k, v) }))
mock.module('../lib/telemetry', () => ({ track: () => {} }))
mock.module('../lib/importTrack', () => ({ trackImportFailure: () => {} }))
mock.module('../lib/autostart', () => ({ autostartForNewcomer: async () => {} }))
mock.module('./firstFriend', () => ({ settleFirstFriend: async () => {} }))
mock.module('../lib/heroSkin', () => ({ wearHero: async () => false }))
mock.module('./profiles', () => ({ useProfiles: { getState: () => ({ profiles, refresh: async () => {} }) } }))
mock.module('./ui', () => ({ showToast: (m: string) => void toasts.push(m) }))
const it = (path: string, more: Partial<FoundInstance> = {}): FoundInstance => ({ name: path, version: '1.20.1', loader: 'forge', path, source: 'TLauncher', ...more })

let n = 0
const load = () => import('./firstStart?' + ++n) as Promise<typeof import('./firstStart')>
beforeEach(() => {
  prefs.clear()
  toasts.length = asked.length = 0
  profiles = []
})

test('нашли — перенос, не нашли — сразу версии', async () => {
  found = async () => [it('/a')]
  const a = await load()
  await a.openFirstStart()
  expect(a.useFirstStart.getState().phase).toBe('move')
  found = async () => []
  const b = await load()
  await b.openFirstStart()
  expect(b.useFirstStart.getState().phase).toBe('play')
})

test('диск сломался или всё уже перенесено — экрана переноса нет', async () => {
  found = () => Promise.reject(new Error('диск'))
  const a = await load()
  await a.openFirstStart()
  expect(a.useFirstStart.getState().phase).toBe('play')
  found = async () => [it('/a', { name: 'Моя' })]
  profiles = [{ name: 'Моя' }]
  const b = await load()
  await b.openFirstStart()
  expect(b.useFirstStart.getState().phase).toBe('play')
})

test('«Перенести всё»: Prism целиком, занятый и чужие копией, сбой не останавливает остальных', async () => {
  found = async () => [it('/prism', { movable: true }), it('/busy', { movable: true }), it('/broken'), it('/tl')]
  const m = await load()
  await m.openFirstStart()
  await m.moveAll()
  const s = m.useFirstStart.getState()
  expect(asked).toEqual(['move /prism', 'move /busy', 'copy /busy', 'copy /broken', 'copy /tl'])
  expect(s.moved).toEqual(['whole /prism', '/busy', '/tl'])
  expect(Object.values(s.marks)).toEqual(['done', 'done', 'fail', 'done'])
  expect(toasts).toHaveLength(1)
  expect(s.phase).toBe('play')
})

test('человек ушёл дальше во время переноса: перенос доходит сам, экран назад не возвращается', async () => {
  found = async () => [it('/a')]
  const m = await load()
  await m.openFirstStart()
  let ready = (_: { name: string; left: string[] }) => {}
  const run = m.moveAll(() => new Promise((ok) => (ready = ok)))
  m.goPlay()
  m.finishFirstStart()
  ready({ name: 'a', left: [] })
  await run
  expect(m.useFirstStart.getState()).toMatchObject({ phase: 'off', moved: ['a'], moving: false })
  expect(prefs.get('m-onb-done')).toBe('1')
})
