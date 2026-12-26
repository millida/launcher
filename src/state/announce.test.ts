import { afterAll, beforeEach, expect, mock, test } from 'bun:test'

const disk = new Map<string, string>()
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k) },
  window: globalThis,
  document: { hidden: false, addEventListener() {}, removeEventListener() {} },
  Image: class { src = '' },
})
let answer: () => Promise<unknown> = async () => ({ now: new Date().toISOString(), items: [] })
let asked = 0
mock.module('../lib/api', () => ({ api: (path: string) => (asked++, expect(path).toBe('/launcher/announcements'), answer()) }))
mock.module('../lib/festive', () => ({ festiveNow: () => Date.now() }))
mock.module('../i18n', () => ({ getLocale: () => 'ru', useI18n: { subscribe: () => () => {} } }))
const { closeAnnounce, nightAhead, startAnnounce, useAnnounce } = await import('./announce')

const iso = (ms: number) => new Date(Date.now() + ms).toISOString()
const promo = (id: string, from = -1000, to = 60_000) => ({ id, kind: 'promo', from: iso(from), to: iso(to), title: { ru: id } })
const settle = () => new Promise((ok) => setTimeout(ok, 20))
let stop = () => {}
beforeEach(() => {
  stop()
  disk.clear()
  asked = 0
  useAnnounce.setState({ cur: null })
})
afterAll(() => stop())

test('the window comes with the answer, a closed one does not come back after a restart', async () => {
  answer = async () => ({ now: new Date().toISOString(), items: [promo('a')] })
  stop = startAnnounce()
  await settle()
  expect(useAnnounce.getState().cur?.id).toBe('a')
  closeAnnounce()
  stop()
  stop = startAnnounce()
  await settle()
  expect(useAnnounce.getState().cur).toBeNull()
})
test('no network: the list of the last visit is shown', async () => {
  disk.set('m-announce', JSON.stringify({ now: iso(-3_600_000), items: [promo('saved')] }))
  answer = () => Promise.reject(new Error('offline'))
  stop = startAnnounce()
  expect(useAnnounce.getState().cur?.id).toBe('saved')
  await settle()
  expect(useAnnounce.getState().cur?.id).toBe('saved')
})
test('the start comes while the launcher is open: the window appears by itself, without a new request', async () => {
  answer = async () => ({ now: new Date().toISOString(), items: [promo('soon', 150)] })
  stop = startAnnounce()
  await settle()
  expect(useAnnounce.getState().cur).toBeNull()
  await new Promise((ok) => setTimeout(ok, 550))
  expect(useAnnounce.getState().cur?.id).toBe('soon')
  expect(asked).toBe(1)
})
test('the lobby knows the night ahead', async () => {
  answer = async () => ({ now: new Date().toISOString(), items: [promo('a'), { id: 'ny', kind: 'newyear', from: iso(3_600_000), to: iso(7_200_000) }] })
  stop = startAnnounce()
  await settle()
  expect(nightAhead()?.id).toBe('ny')
})
