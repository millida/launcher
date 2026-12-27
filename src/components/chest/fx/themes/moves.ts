import type { Color } from 'three'
import type { Rarity } from '../../../../lib/rubies'
import { inCubic, inQuad, linear, outBack, outCubic } from '../clock'
import { KNOCK_STOP_MS } from '../plan'
import type { Kit } from './kit'

/** Общие движения сундуков. Ритм у всех один — у темы своё то, что происходит на касании, в воздухе и в тишине. */
export async function fall(k: Kit, ms: number, o: { from: number; squash?: number; shake?: number; air?: (q: number) => void; land?: () => void }) {
  const { st, clock } = k
  st.y = o.from
  await clock.tween(ms * 0.58, (q) => ((st.y = o.from * (1 - q)), o.air?.(q)), inQuad)
  st.y = 0
  st.squash = o.squash ?? 0.68
  k.shake(o.shake ?? 0.9, 220)
  o.land?.()
  await k.num('squash', 1, ms * 0.42, outBack(3))
}

/** Прыжки к месту слева: шаг, шаг, на месте. */
export async function hops(k: Kit, ms: number, o: { from: number; n: number; high: number; roll: number; land: (i: number) => void }) {
  const { st, clock } = k
  const one = ms / o.n
  st.y = 0
  for (let i = 0; i < o.n; i++) {
    const a = o.from * (1 - i / o.n)
    const b = o.from * (1 - (i + 1) / o.n)
    await clock.tween(one * 0.72, (q) => {
      const h = Math.sin(q * Math.PI)
      st.x = a + (b - a) * q
      st.y = h * o.high
      st.roll = h * o.roll * (i % 2 ? 1 : -1)
      st.squash = 1 + h * 0.12
    }, linear)
    st.y = st.roll = 0
    st.squash = 0.8
    o.land(i)
    await k.num('squash', 1, one * 0.28, outBack(2.6))
  }
  st.x = 0
}

/** Толчок изнутри: присел — в воздухе своё — встал. Цвет щели и комнаты поднимается на ступень редкости. */
export async function bump(k: Kit, rarity: Rarity, ms: number, i: number, of: number, o: { high: number; lid?: number; roll?: number; hit: (c: Color) => void; mid?: (q: number) => void; rest?: () => void }) {
  const { st, clock, room } = k
  const c = k.toneOf(rarity)
  await k.num('squash', 0.87, ms * 0.26, outCubic)
  o.hit(c)
  k.sound({ t: 'up', rarity })
  k.tone(rarity)
  room.glow = 0.32 + i * 0.08
  room.groundLit = 1.4
  st.slit = 1.35 + i * 0.25
  void k.roomTo('spread', 0.55 + (0.45 * (i + 1)) / of, ms * 0.6)
  const side = i % 2 ? 1 : -1
  await clock.tween(ms * 0.52, (q) => {
    const h = Math.sin(q * Math.PI)
    st.y = h * o.high
    st.squash = 1 + h * 0.09
    st.roll = side * h * (o.roll ?? 0.08)
    st.lid = h * (o.lid ?? 0.3 + i * 0.08)
    o.mid?.(q)
  }, linear)
  st.y = st.roll = st.lid = 0
  st.squash = 0.86
  room.wave(c, clock.now, 3 + i, 0.14, 14, 800)
  k.shake(0.35 + i * 0.25, 160)
  clock.freeze(KNOCK_STOP_MS)
  st.slit = 0.6
  room.groundLit = 1
  room.glow *= 0.75
  o.rest?.()
  await k.num('squash', 1, ms * 0.22, outBack(2.4))
}

/** Тишина: гаснет комната, потом земля. */
export async function lull(k: Kit, ms: number, level = 0.12) {
  if (!ms) return
  void k.roomTo('groundLit', 0.12, ms * 0.7)
  void k.roomTo('glow', 0.05, ms * 0.6)
  await k.roomTo('level', level, ms)
}

/** Замах: приседание и дрожь, что растёт к удару. */
export async function crouch(k: Kit, ms: number, rank: number, to = 0.73) {
  const { st, clock } = k
  k.sound({ t: 'charge', ms })
  void clock.tween(ms, (q) => (st.jitter = q * (0.22 + rank * 0.1)), inCubic)
  void k.num('heat', 2, ms, linear)
  await k.num('squash', to, ms, outCubic)
}

/** После удара: земля горит, сундук остывает. */
export function settle(k: Kit, lit = 0.8) {
  k.room.groundLit = 1.4
  k.room.spread = 1
  void k.roomTo('groundLit', lit, 900)
  void k.num('heat', 1.15, 700)
}
