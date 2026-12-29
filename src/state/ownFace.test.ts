import { expect, mock, test } from 'bun:test'

const store = new Map<string, string>([['m-own-face', JSON.stringify({ who: 'я', face: 'лицо с прошлого раза' })]])
globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as unknown as Storage
let who = 'я'
mock.module('./accounts', () => ({ lookOwner: () => who }))
let n = 0
const load = () => import('./ownFace?' + ++n) as Promise<typeof import('./ownFace')>

test('на старте лицо с прошлого раза, пока скин едет; другому аккаунту его не показываем', async () => {
  expect((await load()).useOwnFace.getState().face).toBe('лицо с прошлого раза')
  who = 'другой'
  expect((await load()).useOwnFace.getState().face).toBe('')
  who = 'я'
})

test('в углу лицо последнего надетого скина, даже если прежний дорисовался позже; оно и запоминается', async () => {
  const { noteOwnFace, useOwnFace } = await load()
  let late = (_: string) => {}
  const first = noteOwnFace('a.png', () => new Promise((ok) => (late = ok)))
  await noteOwnFace('b.png', async () => 'лицо b')
  late('лицо a')
  await first
  expect(useOwnFace.getState().face).toBe('лицо b')
  expect((await load()).useOwnFace.getState().face).toBe('лицо b')
})

test('скин не открылся или сняли — лицо снова отдаёт служба голов', async () => {
  const { noteOwnFace, useOwnFace } = await load()
  await noteOwnFace('broken.png', () => Promise.reject(new Error('404')))
  expect(useOwnFace.getState().face).toBe('')
  await noteOwnFace('d.png', async () => 'лицо d')
  await noteOwnFace(null)
  expect(useOwnFace.getState().face).toBe('')
  expect(store.has('m-own-face')).toBe(false)
})

test('вышел из аккаунта сразу на старте: лицо с прошлого раза уходит', async () => {
  store.set('m-own-face', JSON.stringify({ who: 'я', face: 'прежнее' }))
  const { noteOwnFace, useOwnFace } = await load()
  await noteOwnFace(null)
  expect(useOwnFace.getState().face).toBe('')
})
