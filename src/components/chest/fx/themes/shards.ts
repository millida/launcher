import { Color } from 'three'
import { inQuad, linear, outBack } from '../clock'
import { at, cols, flick, type Acts, type Kit, type Theme } from './kit'
import { bump, crouch, lull, settle } from './moves'

/** Осколочный: сундук замурован в кристалл. Каждый толчок откалывает глыбы, последние разлетаются, а за вещью вырастает корона из кристаллов. */
export const shards: Theme = {
  look: { tone: '#4fd6c4', spark: ['#ffffff', '#b8fff0', '#4fd6c4', '#12606b'], beam: ['#e8fffa', '#4fd6c4'] },
  rock: '#26404a',
  ground: 'facet',
  groundA: '#1f9a9a',
  groundB: '#b8fff0',
  reach: 0.94,
  key: 1,
  sky: '#d2f4f6',
  sun: '#f0fffb',
  bang: true,
}

const ICE = cols(['#d8fff6', '#6fe3d2', '#2faeab', '#14707a'])
/** Глыбы вокруг сундука: первыми отлетают передние верхние. */
const ROCKS = Array.from({ length: 18 }, (_, i) => {
  const a = (i * 2.4) % 6.283
  const far = 6.5 + flick(i, 1) * 5
  return { x: Math.cos(a) * far, z: Math.sin(a) * far, h: 13 + flick(i, 2) * 11, w: 4.4 + flick(i, 3) * 2.6, rz: -Math.cos(a) * (0.16 + flick(i, 4) * 0.3), rx: Math.sin(a) * (0.12 + flick(i, 5) * 0.26), ry: flick(i, 6) * 1.5, wait: flick(i, 7) * 0.4 }
})
const CROWN = [-2, -1, 0, 1, 2].flatMap((c) => [{ a: c * 0.36, long: 46 - Math.abs(c) * 7, w: 6.4 - Math.abs(c) * 0.7, z: -16 }, { a: c * 0.36 + 0.17, long: 30 - Math.abs(c) * 4, w: 4.4, z: -12 }])

export function shardsActs(k: Kit): Acts {
  const { st, clock, room, bits } = k
  const s = { grow: 0, left: ROCKS.length, glow: 0, crown: 0 }
  const tip = new Color('#d8fff6')
  const chips = (n: number, side: number, up: number, y = 10) => bits.emit({ n, at: at(0, y, 4), around: 9, tall: 8, side, up, g: 150, flat: [0.6, 1.7, 0.6], size: [1.1, 2.6], life: [600, 1300], colors: ICE })

  return {
    async arrive(ms) {
      room.level = 0.6
      void k.roomTo('spread', 0.8, ms * 0.9)
      k.sound({ t: 'glass', k: 0.5 })
      // Кристаллы пробивают пол, сундук выходит вместе с ними.
      st.y = -18
      void clock.tween(ms * 0.86, (q) => (s.grow = q), linear)
      await clock.wait(ms * 0.24)
      k.shake(0.7, ms * 0.6)
      await clock.tween(ms * 0.5, (q) => (st.y = -18 * (1 - q)), outBack(1.3))
      st.y = 0
      k.sound({ t: 'glass', k: 0.7 })
      room.wave(ICE[1]!, clock.now, 3, 0.14, 14, 800)
      void k.roomTo('glow', 0.25, 200)
      await clock.wait(ms * 0.24)
    },

    async knock(rarity, ms, i, of) {
      await bump(k, rarity, ms, i, of, {
        high: 1.6 + i * 0.6, lid: 0.16 + i * 0.07, roll: 0.05,
        hit: (c) => {
          // Треснуло: часть глыб откололась, остальные загорелись ступенью.
          s.left = Math.round(ROCKS.length * (1 - (i + 1) / (of + 0.7)))
          s.glow = 1
          tip.copy(c).lerp(ICE[0]!, 0.35)
          k.sound({ t: 'glass', k: 0.7 + i * 0.1 })
          chips(9 + i * 3, 46, 50)
        },
        rest: () => (s.glow = 0.5),
      })
    },

    async charge(hush, squash, rank) {
      s.glow = 0
      await lull(k, hush, 0.14)
      void clock.tween(squash, (q) => (s.glow = q * 1.2), linear)
      await crouch(k, squash, rank)
    },

    strike(rank, c) {
      s.left = 0
      s.grow = 0
      tip.copy(c).lerp(ICE[0]!, 0.45)
      k.sound({ t: 'glass', k: 1 })
      chips(26 + rank * 5, 74, 70, 12)
      // Осколки к зрителю.
      bits.emit({ n: 7, at: at(0, 14, 8), around: 6, side: 26, up: 40, fore: 84, g: 80, flat: [0.6, 1.8, 0.6], size: [1.2, 2.2], life: [420, 640], colors: ICE })
    },

    open() {
      settle(k)
      void clock.tween(620, (q) => (s.crown = q), outBack(1.25))
    },

    async close(ms) {
      const from = s.crown
      await clock.tween(ms, (q) => ((s.crown = from * (1 - q)), (st.lid = 1.86 * (1 - q))), inQuad)
    },

    frame(_ms, now) {
      const { air, skin } = k
      const shiver = s.glow > 1 ? (Math.floor(now / 30) % 2 ? 0.2 : -0.2) : 0
      if (s.grow > 0)
        for (let i = 0; i < s.left; i++) {
          const r = ROCKS[i]!
          const q = outBack(1.6)(Math.min(1, Math.max(0, (s.grow - r.wait) / 0.5)))
          if (q <= 0) continue
          const h = r.h * q
          const c = ICE[1 + (i % 3)]!
          skin.box(r.x + shiver, h * 0.5 - 1, r.z, r.w, h, r.w, c, r.ry, r.rz, r.rx)
          // Светлая грань и остриё.
          skin.box(r.x - r.rz * h * 0.5 + shiver, h - 0.6, r.z + r.rx * h * 0.5, r.w * 0.66, r.w * 0.66, r.w * 0.66, s.glow > 0.3 ? tip : ICE[0]!, r.ry + 0.785, r.rz + 0.785, r.rx)
        }
      if (s.crown > 0.02)
        for (let i = 0; i < CROWN.length; i++) {
          const c = CROWN[i]!
          const long = c.long * s.crown
          const x = -Math.sin(c.a) * -long * 0.5
          const y = Math.cos(c.a) * long * 0.5 - 2
          air.box(x + c.a * 9, y, c.z, c.w, long, c.w, ICE[i % 2 ? 3 : 2]!, 0.4, -c.a)
          air.box(x + c.a * 9 - c.w * 0.3, y, c.z + c.w * 0.36, c.w * 0.3, long * 0.94, c.w * 0.4, ICE[1]!, 0.4, -c.a)
          const top = long - 2
          air.box(Math.sin(c.a) * top + c.a * 9, Math.cos(c.a) * top, c.z, c.w * 0.74, c.w * 0.74, c.w * 0.74, tip, 0.4, -c.a + 0.785)
        }
    },
  }
}
