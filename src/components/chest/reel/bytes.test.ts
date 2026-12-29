import { afterEach, describe, expect, test } from 'bun:test'
import { Bytes } from './bytes'

const file = Uint8Array.from({ length: 1000 }, (_, i) => i % 251)
const real = globalThis.fetch
/** Сервер: отдаёт кусками по 100 байт; `drop` — сколько байт отдаст до обрыва, `range` — понимает ли середину. */
function serve({ drop = Infinity, range = true, dead = 0 } = {}) {
  const asked: string[] = []
  let n = 0
  globalThis.fetch = (async (_: string, o: RequestInit = {}) => {
    const r = (o.headers as Record<string, string> | undefined)?.Range ?? ''
    asked.push(r)
    if (dead && ++n > dead) throw new Error('нет сети')
    const from = range && r ? +r.slice(6, -1) : 0
    let at = from
    return new Response(
      new ReadableStream({
        pull(c) {
          if (at - from >= drop) return c.error(new Error('обрыв'))
          if (at >= file.length) return c.close()
          c.enqueue(file.slice(at, (at += 100)))
        },
      }),
      { status: from ? 206 : 200 },
    )
  }) as unknown as typeof fetch
  return asked
}
afterEach(() => void (globalThis.fetch = real))

describe('ролик по частям', () => {
  test('начало готово раньше целого', async () => {
    serve()
    const b = new Bytes('x', 1000)
    await b.reach(150)
    expect(b.have).toBeLessThan(1000)
    await b.reach(1000)
    expect(b.data).toEqual(file)
  })
  test('обрыв продолжается с того же места', async () => {
    const asked = serve({ drop: 300 })
    const b = new Bytes('x', 1000)
    await b.reach(1000)
    expect(b.data).toEqual(file)
    expect(asked.slice(0, 2)).toEqual(['', 'bytes=300-'])
  })
  test('середина файла; сервер без Range отдаёт то же самое', async () => {
    for (const range of [true, false]) {
      serve({ range })
      const b = new Bytes('x', 1000, 640)
      await b.reach(1000)
      expect(b.data.slice(640)).toEqual(file.slice(640))
    }
  })
  test('связь пропала совсем — ждущие узнают', async () => {
    serve({ drop: 200, dead: 1 })
    const b = new Bytes('x', 1000)
    await b.reach(200)
    await expect(b.reach(1000)).rejects.toThrow()
    expect(b.lost).toBe(true)
  }, 12000)
  test('связи нет несколько секунд — ролик доезжает с того же места', async () => {
    const asked = serve({ drop: 300, dead: 1 }), t0 = Date.now(), off = globalThis.fetch
    const b = new Bytes('x', 1000)
    setTimeout(() => (serve(), (asked.length = 0)), 4500)
    await b.reach(1000)
    expect(off).not.toBe(globalThis.fetch)
    expect(b.data).toEqual(file)
    expect(Date.now() - t0).toBeGreaterThan(4000)
  }, 12000)
  test('бросили, попросили снова и опять бросили — ни одна загрузка не едет', async () => {
    let live = 0
    globalThis.fetch = (async (_: string, o: RequestInit = {}) => {
      live++
      o.signal!.addEventListener('abort', () => live--)
      return new Response(new ReadableStream({ pull: async (c) => (await new Promise((ok) => setTimeout(ok, 5)), o.signal!.aborted ? c.error(new Error('abort')) : c.enqueue(new Uint8Array(1))) }), { status: 206 })
    }) as unknown as typeof fetch
    const b = new Bytes('x', 1000)
    await new Promise((ok) => setTimeout(ok, 20))
    b.drop()
    b.free()
    b.drop()
    await new Promise((ok) => setTimeout(ok, 900))
    const have = b.have
    await new Promise((ok) => setTimeout(ok, 60))
    expect([live, b.have - have, b.lost]).toEqual([0, 0, false])
  })
  test('витрина качает только начало', async () => {
    serve()
    const b = new Bytes('x', 1000)
    b.hold(250)
    await b.reach(250)
    await new Promise((ok) => setTimeout(ok, 30))
    expect(b.have).toBe(300)
    b.free()
    await b.reach(1000)
    expect(b.have).toBe(1000)
  })
  test('брошенный файл не ошибка и продолжается с того же байта', async () => {
    const asked = serve({ drop: 300 })
    const b = new Bytes('x', 1000)
    await b.reach(200)
    b.drop()
    await new Promise((ok) => setTimeout(ok, 20))
    const had = b.have
    expect(b.lost).toBe(false)
    expect(had).toBeLessThan(1000)
    b.free()
    await b.reach(1000)
    expect(b.data).toEqual(file)
    expect(asked).toContain(`bytes=${had}-`)
  })
})
