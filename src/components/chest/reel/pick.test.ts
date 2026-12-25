import { describe, expect, test } from 'bun:test'
import { IDLE_S, lag, Patience, pick } from './pick'
import type { Cut, Pack } from './pack'

/** Раскадровка «Крыльев»: секунды кусков и вес каждого ролика как у настоящих. */
const SEGS: [string, number, boolean][] = [['intro', 3.2, false], ['wait0', 2.2, true], ['hit1', 1.1, false], ['wait1', 2.2, true], ['hit2', 1.1, false], ['wait2', 2.2, true], ['charge', 2.8, false], ['boom', 4.3, false], ['rest', 3, true]]
const FPS = 10
let from = 0
const segs = SEGS.map(([name, s, loop]) => ({ name, count: Math.round(s * FPS), from: (from += Math.round(s * FPS)) - Math.round(s * FPS), loop }))
const cut = (w: number, mb: number): Cut => {
  const one = (mb * 1e6) / from
  return { src: w + '.mp4', w, h: w, codec: 'avc1', desc: '', off: Array.from({ length: from }, (_, i) => i * one), len: Array.from({ length: from }, () => one), pts: [], keys: [] }
}
const ways = [cut(2560, 16.9), cut(1280, 7.5), cut(854, 2.5)].map((c) => ({ cut: c }))
const pack = { fps: FPS, segs, cuts: ways.map((w) => w.cut) } as unknown as Pack
const mbit = (n: number) => n * 125_000
const at = (n: number, seconds: number) => {
  const got = pick(pack, ways, () => mbit(n) * seconds, mbit(n))!
  return [got.way.cut.w, got.lag <= IDLE_S] as const
}

describe('какой ролик пустить на этой связи', () => {
  test('быстрая связь и ещё не мерили — самый чёткий', () => {
    expect(at(20, 3)).toEqual([2560, true])
    expect(pick(pack, ways, () => 0, 0)!.way.cut.w).toBe(2560)
  })
  test('5 Мбит — лёгкий, без остановок', () => {
    expect(at(5, 3)).toEqual([1280, true])
    expect(at(5, 0)[1]).toBe(true)
  })
  test('2 Мбит — самый лёгкий, и ждать меньше пяти секунд даже с пустыми руками', () => {
    expect(at(2, 0)).toEqual([854, true])
    expect(at(2, 3)).toEqual([854, true])
  })
  test('совсем медленно — не успевает никто, значит, сразу приз', () => {
    expect(at(0.5, 0)[1]).toBe(false)
  })
  test('большой уже почти весь здесь — доигрываем его', () => {
    const got = pick(pack, ways, (c) => (c.w === 2560 ? 15.5e6 : 0), mbit(2))!
    expect(got.way.cut.w).toBe(2560)
  })
  test('чем больше уже приехало, тем меньше ждать; с последнего удара — весь остаток нужен раньше', () => {
    const light = ways[1]!.cut
    expect(lag(pack, light, 3e6, mbit(2))).toBeLessThan(lag(pack, light, 1e6, mbit(2)))
    expect(lag(pack, light, 1e6, mbit(2), 'charge')).toBeGreaterThan(lag(pack, light, 1e6, mbit(2)))
  })
})

describe('сколько можно ждать впустую', () => {
  const DT = 1 / 60
  /** Сколько секунд терпели, пока `frame` отдаёт кадр на экране. */
  const held = (p: Patience, frame: (s: number) => number, most = 60) => {
    for (let n = 1; n * DT < most; n++) if (p.see(frame(n * DT), DT)) return n * DT
    return Infinity
  }
  test('ролик идёт, хоть и рывками, — не вмешиваемся', () => {
    expect(held(new Patience(), (s) => Math.floor(s * 30))).toBe(Infinity)
    expect(held(new Patience(), (s) => Math.floor(s * 5))).toBe(Infinity)
  })
  test('ролик встал — приз чуть позже пяти секунд', () => {
    const s = held(new Patience(), () => 1)
    expect(s).toBeGreaterThan(IDLE_S)
    expect(s).toBeLessThan(IDLE_S + 0.5)
  })
  test('ждали до первого кадра — в середине ждём меньше', () => {
    expect(held(new Patience(4), (s) => Math.min(120, Math.floor(s * 60)))).toBeLessThan(2 + 1 + 0.5)
  })
  test('ожидание удара и вставшая картинка — один счёт', () => {
    const p = new Patience()
    expect(p.wait(4.9)).toBe(false)
    expect(held(p, () => 1)).toBeLessThan(0.5)
  })
})
