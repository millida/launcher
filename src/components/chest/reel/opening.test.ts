import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { Film } from './film'
import type { Pack } from './pack'

/** Anything of the page: every property is there, every call answers with the same kind of thing. */
const thing = (own: Record<string, unknown> = {}): never => new Proxy(function () {} as never, {
  get: (_, k) => (k in own ? own[k as string] : k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : k === 'getAnimations' ? () => [] : (own[k as string] = thing())),
  set: (_, k, v) => ((own[k as string] = v), true),
  apply: () => thing(),
}) as never
const was: Record<string, unknown> = {}
beforeAll(() => {
  const g = globalThis as Record<string, unknown>
  for (const k of ['document', 'Image', 'navigator']) was[k] = g[k]
  g.document = { createElement: () => thing({ style: {}, clientWidth: 1600, clientHeight: 1000, toDataURL: () => '', isConnected: false }) }
  g.Image = class { style: Record<string, string> = {}; src = ''; alt = ''; complete = true; onerror = null; decode = () => Promise.resolve() }
  Object.defineProperty(g, 'navigator', { value: {}, configurable: true, writable: true })
})
afterAll(() => {
  for (const [k, v] of Object.entries(was)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true })
})

const SEGS = ([['intro', 30], ['wait0', 60, 1], ['hit1', 30], ['wait1', 60, 1], ['hit2', 30], ['wait2', 60, 1], ['charge', 120], ['boom', 240], ['rest', 120, 1]] as const)
const pack = (): Pack => {
  let from = 0
  const segs = SEGS.map(([name, count, loop]) => ({ name, count, loop: !!loop, from: (from += count) - count }))
  return { v: 2, id: 'newyear.test', fps: 60, segs, named: 3, tall: 3, focus: [0.5], poster: 'p.jpg', cuts: [], track: { from: segs[7]!.from + 60, rate: 60, rows: [[]], lights: [] } } as unknown as Pack
}
/** A film that has come in full and draws at once. */
const reel = (over: Partial<Film> = {}): Film & { cuts: string[] } => {
  const cuts: string[] = []
  return { cuts, canvas: { style: {}, remove() {} }, live: true, drawn: 0, lost: false, prime() {}, has: () => true, cut: (n: string) => void cuts.push(n), tick: () => ({ seg: pack().segs.find((s) => s.name === cuts[cuts.length - 1])!, t: 0 }), dispose() {}, ...over } as never
}

describe('the chest stands there before its film', () => {
  test('without the film it trembles, and the prize is not promised', async () => {
    const { Cover } = await import('./cover')
    const c = new Cover(pack(), 'a', 'b', 'c')
    c.cut('wait0', 0)
    expect(c.tick(5000).seg.name).toBe('wait0')
    expect(['hit1', 'charge', 'boom', 'rest'].map((n) => c.has(n))).toEqual([false, false, false, false])
  })
  test('the film has not come: the end opens without it, in the same time', async () => {
    const { Cover } = await import('./cover')
    const c = new Cover(pack(), 'a', 'b', 'c')
    c.settle()
    expect(['charge', 'boom', 'rest'].map((n) => c.has(n))).toEqual([false, true, true])
    c.cut('boom', 1000)
    expect(c.tick(4000)).toMatchObject({ seg: { name: 'boom' }, t: 3 })
    expect(c.tick(5100).seg.name).toBe('rest')
  })
  test('the film comes under the blows from its own loop', async () => {
    const { Cover } = await import('./cover')
    const c = new Cover(pack(), 'a', 'b', 'c'), f = reel()
    c.cut('wait0', 0)
    c.tick(100)
    c.give(f)
    c.tick(120)
    expect(f.cuts).toEqual(['wait0'])
    expect(c.has('charge')).toBe(true)
  })
  test('the film breaks in the middle of the burst: the picture goes on from the same place', async () => {
    const { Cover } = await import('./cover')
    let bad = false
    const boom = pack().segs[7]!, c = new Cover(pack(), 'a', 'b', 'c'), f = reel({ tick: (now) => { if (bad) throw new Error('decoder'); return { seg: boom, t: now / 1000 } } })
    c.give(f)
    c.cut('boom', 0)
    c.tick(1000)
    bad = true
    const at = c.tick(1100)
    expect(at.seg.name).toBe('boom')
    expect(at.t).toBeCloseTo(1.1, 2)
    expect(c.has('rest')).toBe(true)
  })
})

describe('the opening from the first blow to the name', () => {
  /** Plays a whole opening by frames of 60 Hz; the hand presses three times a second. */
  async function play({ way, film, thing: late = 0 }: { way: boolean; film: Film; thing?: number }) {
    const { Act } = await import('./act')
    const p = pack(), log: { at: number; what: string }[] = [], live = { full: false, shine: 0, prize: null as unknown, rehearse() {} }
    let now = 1000, seg = 'wait0', from = now, clock = now, lit = 0, bring = (_: unknown) => {}
    const prize = { place() {}, lit: (k: number) => (lit = k), tick() {}, dispose() {} }
    const go = (n: string, skip = 0) => ((seg = n), (from = clock - (skip * 1000) / 60), log.push({ at: now, what: n }), act?.seen(n, now))
    let act: InstanceType<typeof Act> | null = null
    act = new Act({
      p, film, box: { clientWidth: 1600, clientHeight: 1000 } as never, layer: { append() {} } as never, audio: null, volume: 0, picture: () => undefined, live: () => live as never, prize: new Promise((ok) => (bring = ok as never)),
      sure: () => true, go, mute() {}, shade() {}, fall: (e) => log.push({ at: now, what: 'упал ' + e.message }), named: () => log.push({ at: now, what: live.prize !== prize ? 'имя без вещи' : lit < 1 ? 'имя в тени' : 'имя' }),
    }, { of: 8, rank: () => 4, thing: async () => null, weak: true, way }, now)
    for (let i = 0; i < 1500 && !(act.given && act.still); i++) {
      now += 1000 / 60
      clock += (1000 / 60) * act.speed
      if (now - 1000 >= late * 1000) bring(prize), await Promise.resolve(), await Promise.resolve()
      if (i % 20 === 5) act.press(now)
      let s = p.segs.find((x) => x.name === seg)!, t = (clock - from) / 1000
      if (!s.loop && t >= s.count / 60) (from += (s.count * 1000) / 60), (seg = p.segs[p.segs.indexOf(s) + 1]!.name), log.push({ at: now, what: seg }), act.seen(seg, now), (s = p.segs.find((x) => x.name === seg)!), (t = 0)
      act.before(now, 1 / 60)
    }
    log.push({ at: now, what: act.given && act.still && !act.speed ? 'фон встал' : 'не закончилось' })
    act.dispose()
    return log
  }
  const at = (log: { at: number; what: string }[], what: string) => log.find((x) => x.what === what)?.at ?? NaN
  const told = (log: { at: number; what: string }[]) => log.map((x) => x.what).filter((x) => !/^(wait|rest)/.test(x))

  test('the chest goes its own way, whole, and only then bursts', async () => {
    const log = await play({ way: true, film: reel() })
    expect(told(log)).toEqual(['hit1', 'hit2', 'charge', 'boom', 'имя', 'фон встал'])
    expect(at(log, 'boom') - at(log, 'charge')).toBeGreaterThan(1800)
  })
  test('without a way of its own it bursts right after the last blow', async () => {
    expect(told(await play({ way: false, film: reel() }))).toEqual(['hit1', 'hit2', 'boom', 'имя', 'фон встал'])
  })
  test('the name comes with the thing in its colour, and the blows wait for a thing that is late', async () => {
    expect(told(await play({ way: true, film: reel(), thing: 3.4 })).filter((x) => /имя/.test(x))).toEqual(['имя'])
  })
  test('the film never comes: the blows still end with the prize', async () => {
    const { Cover } = await import('./cover')
    expect(told(await play({ way: true, film: new Cover(pack(), 'a', 'b', 'c') }))).toEqual(['boom', 'имя', 'фон встал'])
  })
})
