import { expect, test } from 'bun:test'
import { invalidateSharedGet, sharedGet } from './api'

const later = <T,>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms))

test('два одинаковых запроса хостинга в пути — один вызов', async () => {
  let calls = 0
  const run = () => (calls++, later(10, 'ok'))
  const [a, b] = await Promise.all([sharedGet('/hosting/servers/me', '|', run), sharedGet('/hosting/servers/me', '|', run)])
  expect([a, b, calls]).toEqual(['ok', 'ok', 1])
  await sharedGet('/hosting/servers/me', '|', run)
  expect(calls).toBe(2)
})

test('чужие адреса не склеиваются', async () => {
  let calls = 0
  const run = () => (calls++, later(5, 'x'))
  await Promise.all([sharedGet('/catalog/packs', '|', run), sharedGet('/catalog/packs', '|', run)])
  expect(calls).toBe(2)
})

test('отказ не залипает', async () => {
  let n = 0
  const run = () => (++n === 1 ? Promise.reject(new Error('boom')) : later(1, 'ok'))
  await expect(sharedGet('/vds/me/machines', '|', run)).rejects.toThrow('boom')
  expect(await sharedGet('/vds/me/machines', '|', run)).toBe('ok')
})

// address -> do two identical reads in flight share one request. A catch-up after a reconnect fires several listeners
// of one address in the same tick, and a fixed-rate poll would stack requests on a hung one.
const joined: Array<[string, boolean, string]> = [
  ['/launcher/plus', true, 'PLUS status is asked by the sidebar, the shop and the Plus screen at once'],
  ['/rubies/daily?streak=2', true, 'every daily widget reloads at the reset second'],
  ['/catalog/packs', false, 'a read opened by hand is not a background route'],
]

test.each(joined)('sharedGet(%p) joins a read in flight -> %p: %s', async (path, want, why) => {
  let calls = 0
  const run = () => (calls++, later(5, { n: 1 }))
  await Promise.all([sharedGet(path, '|', run), sharedGet(path, '|', run)])
  expect(calls === 1, why).toBe(want)
})

test('каждый, кто дождался общего ответа, получает свою копию', async () => {
  const run = () => later(5, { items: [1, 2] })
  const [a, b] = await Promise.all([sharedGet('/cosmetics/owned', '|', run), sharedGet('/cosmetics/owned', '|', run)])
  a.items.push(3)
  expect(b.items, 'one screen editing its answer must not change what another screen got').toEqual([1, 2])
})

test('a reward invalidates the old read without its completion evicting the new one', async () => {
  const path = '/rubies/shards'
  let finish!: (n: number) => void
  const first = sharedGet(path, '|', () => new Promise<number>((resolve) => { finish = resolve }), false)
  invalidateSharedGet(path)
  let complete!: (n: number) => void
  const next = sharedGet(path, '|', () => new Promise<number>((resolve) => { complete = resolve }), false)
  finish(12)
  expect(await first).toBe(12)
  const joined = sharedGet(path, '|', async () => 99, false)
  complete(14)
  expect(await Promise.all([next, joined])).toEqual([14, 14])
})
