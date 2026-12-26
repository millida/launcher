import { expect, test } from 'bun:test'
import { stampSkin } from './skinStamp'

const by = 'https://api.millida.net/v2/heads/skin/Kirpich'
const serve = (body: number[], ok = true) => (async () => ({ ok, arrayBuffer: async () => new Uint8Array(body).buffer })) as unknown as typeof fetch

test('сменил скин по нику — адрес для снимков другой, тот же скин — прежний', async () => {
  const a = await stampSkin(by, serve([1, 2, 3]))
  expect(a.startsWith(by + '#')).toBe(true)
  expect(await stampSkin(by, serve([1, 2, 3]))).toBe(a)
  expect(await stampSkin(by, serve([1, 2, 4]))).not.toBe(a)
})

test('у скина со своим адресом и у скина из сборки адрес не меняется', async () => {
  for (const url of ['https://cdn.millida.net/skins/9f2c.png', '/skins/heroes/010.png', 'data:image/png;base64,AA']) expect(await stampSkin(url, serve([1]))).toBe(url)
})

test('нет связи или скина — адрес как есть', async () => {
  expect(await stampSkin(by, serve([], false))).toBe(by)
  expect(await stampSkin(by, (async () => { throw new Error('offline') }) as unknown as typeof fetch)).toBe(by)
})
