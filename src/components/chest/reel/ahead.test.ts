import { afterEach, describe, expect, test } from 'bun:test'
import { fill } from './ahead'
import { PART, type Shelf } from './shelf'

const SIZE = PART * 2 + 700, NAME = 'newyear.aa6d84cd9c-s.mp4'
const file = Uint8Array.from({ length: SIZE }, (_, i) => (i * 7 + (i >> 11)) % 251)
const real = globalThis.fetch
afterEach(() => void (globalThis.fetch = real))
function net(say: (from: number) => Response | null = () => null) {
  const asked: number[] = []
  globalThis.fetch = (async (_: string, o: RequestInit) => {
    o.signal?.throwIfAborted()
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec((o.headers as Record<string, string>).Range!)!
    asked.push(+a!)
    return say(+a!) ?? new Response(file.slice(+a!, +b! + 1), { status: 206 })
  }) as unknown as typeof fetch
  return asked
}
function memory(room = Infinity) {
  const parts: Uint8Array[] = []
  const shelf: Shelf = { take: async (_, n) => parts[n] ?? null, put: async (_, __, n, p) => void (n < room && (parts[n] = p)) }
  return { parts, shelf, have: async () => new Map([[NAME, parts.reduce((s, p) => s + p.length, 0)]]) }
}
const go = (m: ReturnType<typeof memory>, stop = new AbortController().signal) => fill('https://cdn/' + NAME, NAME, SIZE, stop, 0, m.shelf, m.have)

describe('a film ahead of its day', () => {
  test('all of it lies on the disk, byte for byte', async () => {
    const asked = net(), m = memory()
    expect(await go(m)).toBe(true)
    expect(asked).toEqual([0, PART, PART * 2])
    expect(Buffer.concat(m.parts).equals(Buffer.from(file))).toBe(true)
    expect(await go(m)).toBe(true)
    expect(asked.length).toBe(3)
  })
  test('goes on from where it stopped', async () => {
    let broken = true
    const asked = net((from) => { if (broken && from === PART) throw new Error('no line'); return null }), m = memory()
    await expect(go(m)).rejects.toThrow('no line')
    broken = false
    expect(await go(m)).toBe(true)
    expect(asked).toEqual([0, PART, PART, PART * 2])
  })
  test('a full disk is not asked for ever', async () => {
    const asked = net(), m = memory(1)
    expect(await go(m)).toBe(false)
    expect(asked.length).toBe(2)
  })
  test('a server that sends the whole file instead of a piece is left alone', async () => {
    const asked = net(() => new Response(file, { status: 200 }))
    expect(await go(memory())).toBe(false)
    expect(asked.length).toBe(1)
  })
})
