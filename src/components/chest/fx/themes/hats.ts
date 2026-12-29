import { inQuad, linear, outBack, outCubic } from '../clock'
import { at, cols, steps, type Acts, type Kit, type Theme } from './kit'
import { bump, crouch, lull, settle } from './moves'

/** Шапки: фокусник. Палочка стучит по полу — сундук из дыма; стучит по крышке — свет меняет ступень; крышка делает сальто, вылетают платки. */
export const hats: Theme = {
  look: { tone: '#4ade80', spark: ['#ffffff', '#fff3c2', '#4ade80', '#17803f'], beam: ['#e6ffef', '#4ade80'] },
  rock: '#2f3a40',
  ground: 'stage',
  groundA: '#1f7a48',
  groundB: '#fff3c2',
  reach: 0.86,
  key: 1,
  sky: '#dff5ea',
  sun: '#fff8e6',
  bang: true,
}

const WAND = cols(['#14171d', '#ffffff', '#3a4350'])
const SMOKE = cols(['#e8f5ee', '#b9cfc6', '#7f958d'])
const SILK = cols(['#e23a58', '#ffd84a', '#4ade80', '#5ee0ff', '#ffffff'])
const STAR = cols(['#fff3c2', '#ffd84a'])

export function hatsActs(k: Kit): Acts {
  const { st, clock, room, bits } = k
  /** Палочка: где кончик, наклон; silk — платки; star — звезда удара. */
  const s = { wand: 0, tipX: 0, tipY: 0, tilt: 0, silk: 0, star: 0, spin: 0 }
  const poof = (n: number, y: number) => bits.emit({ n, at: at(0, y, 0), around: 9, tall: 10, side: 34, up: 26, g: -8, drag: 2.4, size: [2.2, 4.4], life: [420, 900], colors: SMOKE })
  /** Взмах и касание в точке (0, y): звезда на кончике. */
  const tap = async (ms: number, y: number) => {
    await clock.tween(ms * 0.62, (q) => ((s.tilt = 0.9 - Math.sin(q * Math.PI * 0.5) * 1.5 + q * q * 0.9), (s.tipY = y + (1 - q) * 9 + Math.sin(q * Math.PI) * 5)), linear)
    s.tipY = y
    s.star = 1
    void clock.tween(260, (q) => (s.star = 1 - q))
  }

  return {
    async arrive(ms) {
      st.gone = 1
      room.level = 0.5
      s.wand = 1
      void k.roomTo('spread', 0.55, ms * 0.6)
      await tap(ms * 0.62, 2)
      k.sound({ t: 'pop', k: 1.4 })
      k.sound({ t: 'poof', k: 0.8 })
      poof(26, 8)
      k.flare(24, STAR[0]!, 8)
      st.gone = st.y = 0
      st.squash = 1.3
      room.level = 1
      room.wave(SILK[2]!, clock.now, 3, 0.15, 14, 800)
      k.shake(0.5, 160)
      void k.roomTo('glow', 0.25, 200)
      void k.roomTo('spread', 0.8, 300)
      void clock.tween(ms * 0.3, (q) => (s.tipY = 2 + q * 24))
      await k.num('squash', 1, ms * 0.4, outBack(3))
    },

    async knock(rarity, ms, i, of) {
      const swing = ms * 0.34
      await tap(swing, 17)
      k.sound({ t: 'pop', k: 1.1 + i * 0.16 })
      await bump(k, rarity, ms - swing, i, of, {
        high: 3 + i * 1.2, roll: 0.1,
        hit: (c) => bits.emit({ n: 8 + i * 4, at: at(0, 17, 3), around: 3, side: 34, up: 44, g: 70, flat: [1, 1, 0.3], size: [0.9, 1.7], life: [420, 900], colors: [c, STAR[0]!, STAR[1]!] }),
        mid: (q) => (s.tipY = 17 + Math.sin(q * Math.PI) * 7),
      })
    },

    async charge(hush, squash, rank) {
      // Палочка кружит над крышкой, дым втягивается, свет сходится в круг сцены.
      const all = Math.max(60, hush) + squash
      void clock.tween(all, (q) => ((s.spin = q * Math.PI * (4 + rank)), (s.tipY = 22 + Math.sin(q * Math.PI) * 5), (s.tilt = 0.4)), inQuad)
      void k.roomTo('spread', 0.2, hush || 80)
      await lull(k, hush, 0.1)
      await crouch(k, squash, rank)
      s.spin = 0
    },

    strike(rank) {
      s.star = 1
      s.wand = 0
      k.sound({ t: 'poof', k: 1 })
      poof(16 + rank * 3, 12)
    },

    open(rank) {
      settle(k)
      s.star = 0
      // Сальто крышки: подскочила, перевернулась и легла открытой.
      void clock.tween(520, (q) => ((st.lidUp = Math.sin(q * Math.PI) * 24), (st.lidTurn = q * Math.PI * 2)), linear).then(() => (st.lidUp = st.lidTurn = 0))
      void clock.tween(760, (q) => (s.silk = q), outCubic)
      bits.emit({ n: 10 + rank * 3, at: at(0, 12, 0), around: 4, side: 46, up: 86, g: 90, flat: [1, 1, 0.3], size: [1, 1.8], life: [800, 1400], colors: STAR })
    },

    async close(ms) {
      const from = s.silk
      s.wand = 1
      s.tipY = 24
      await clock.tween(ms, (q) => ((s.silk = from * (1 - q)), (st.lid = 1.86 * (1 - q))), inQuad)
    },

    frame(_ms, now) {
      const { air } = k
      const t = now / 1000
      if (s.wand > 0) {
        const x = 1.5 + Math.sin(s.spin) * 9
        const z = 5 + Math.cos(s.spin) * 4
        const a = s.tilt - 0.7
        const dx = Math.sin(-a)
        const dy = Math.cos(a)
        // Чёрная палочка с белыми концами, кончик внизу.
        air.box(x + dx * 1, s.tipY + dy * 1, z, 1.5, 2.6, 1.5, WAND[1]!, 0, a)
        air.box(x + dx * 8.4, s.tipY + dy * 8.4, z, 1.4, 12.4, 1.4, WAND[0]!, 0, a)
        air.box(x + dx * 15.8, s.tipY + dy * 15.8, z, 1.5, 2.6, 1.5, WAND[1]!, 0, a)
      }
      if (s.star > 0) {
        const w = steps(s.star, 4) * 9
        const x = 1.5
        const y = s.tipY - 0.5
        air.box(x, y, 8, w, w * 0.2, 0.8, STAR[0]!)
        air.box(x, y, 8, w * 0.2, w, 0.8, STAR[0]!)
        air.box(x, y, 8, w * 0.42, w * 0.42, 0.9, STAR[1]!, 0, 0.785)
      }
      // Платки: связанной дугой из сундука в обе стороны, за вещью.
      if (s.silk > 0.02)
        for (let side = -1; side <= 1; side += 2)
          for (let i = 0; i < 12; i++) {
            const q = ((i + 1) / 12) * s.silk
            const x = side * (4 + q * 27)
            const y = 10 + Math.sin(q * 2.5) * 34 + Math.sin(t * 3 + i * 0.8) * 1.2
            const a = side * (1.15 - q * 2.1)
            air.box(x, y, -7 - (i % 2), 4.6, 4.6, 0.7, SILK[(i + (side > 0 ? 2 : 0)) % 5]!, Math.sin(t * 2.4 + i) * 0.5, a + 0.785)
            air.box(x - side * 1.5, y - 1.6, -6.6 - (i % 2), 1.3, 1.3, 1, SILK[(i + 1 + (side > 0 ? 2 : 0)) % 5]!, 0, a)
          }
    },
  }
}
