import { afterEach, describe, expect, test } from 'bun:test'
import { Bytes } from './bytes'
import { grab, nameOf, PART, type Shelf } from './shelf'

const SIZE = PART * 2 + 700
const file = Uint8Array.from({ length: SIZE }, (_, i) => (i * 7 + (i >> 11)) % 251)
const real = globalThis.fetch
const URL_ = 'https://cdn.millida.net/t/chest-reels/s1/end.7248b63107-s.mp4'
function serve(drop = Infinity) {
  const asked: string[] = []
  globalThis.fetch = (async (_: string, o: RequestInit = {}) => {
    const r = (o.headers as Record<string, string> | undefined)?.Range ?? '', from = r ? +r.slice(6, -1) : 0
    asked.push(r)
    let at = from
    return new Response(new ReadableStream({ pull(c) { return at - from >= drop ? c.error(new Error('обрыв')) : at >= SIZE ? c.close() : c.enqueue(file.slice(at, (at += 100_000))) } }), { status: from ? 206 : 200 })
  }) as unknown as typeof fetch
  return asked
}
function memory() {
  const parts = new Map<string, Uint8Array>()
  const shelf: Shelf = { take: async (name, n) => parts.get(name + n) ?? null, put: async (name, _, n, p) => void parts.set(name + n, p) }
  return { parts, shelf }
}
const rest = () => new Promise((ok) => setTimeout(ok, 5))
afterEach(() => void (globalThis.fetch = real))

describe('ролики на диске', () => {
  test('храним только имена с отпечатком', () => {
    expect(nameOf(URL_)).toBe('end.7248b63107-s.mp4')
    expect(nameOf('https://cdn.millida.net/x/end.7248b63107.json?a=1')).toBe('')
    expect(nameOf('/s2/portal.48b7fe6fbc.ogg')).toBe('portal.48b7fe6fbc.ogg')
    expect(nameOf('/reel/end-s.mp4')).toBe('')
  })
  test('второй раз сеть не трогаем', async () => {
    const asked = serve(), { parts, shelf } = memory()
    await new Bytes(URL_, SIZE, 0, shelf).reach(SIZE)
    await rest()
    expect([...parts.values()].map((p) => p.length)).toEqual([PART, PART, 700])
    const b = new Bytes(URL_, SIZE, 0, shelf)
    await b.reach(SIZE)
    expect(b.data).toEqual(file)
    expect(asked).toEqual([''])
  })
  test('недокачанный продолжается с последнего целого куска', async () => {
    const asked = serve(), { shelf } = memory(), a = new Bytes(URL_, SIZE, 0, shelf)
    a.hold(PART + 100)
    await a.reach(PART + 100)
    await rest()
    a.drop()
    const b = new Bytes(URL_, SIZE, 0, shelf)
    await b.reach(SIZE)
    expect(b.data).toEqual(file)
    expect(asked).toEqual(['', `bytes=${PART}-`])
  })
  test('на витрине с диска берём только вход, остальное — когда открыли', async () => {
    serve()
    const { shelf } = memory()
    await new Bytes(URL_, SIZE, 0, shelf).reach(SIZE)
    await rest()
    const asked = serve(), b = new Bytes(URL_, SIZE, 0, shelf)
    b.hold(1000)
    await b.reach(1000)
    await rest()
    expect(b.have).toBe(PART)
    b.free()
    await b.reach(SIZE)
    expect(b.data).toEqual(file)
    expect(asked).toEqual([])
  })
  test('диск не отвечает или врёт размером — едем с сети', async () => {
    for (const shelf of [{ take: async () => null, put: async () => { throw new Error('нет места') } }, { take: async () => new Uint8Array(5), put: async () => {} }] as Shelf[]) {
      serve()
      const b = new Bytes(URL_, SIZE, 0, shelf)
      await b.reach(SIZE)
      expect(b.data).toEqual(file)
    }
  })
  test('указатель и звук: один раз с сети, дальше с диска', async () => {
    const asked = serve(), { shelf } = memory(), url = URL_.replace('-s.mp4', '.ogg')
    expect(new Uint8Array(await grab(url, 1000, shelf))).toEqual(file)
    await rest()
    expect(new Uint8Array(await grab(url, 1000, shelf))).toEqual(file)
    expect(asked.length).toBe(1)
  })
})
