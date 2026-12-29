import { Color } from 'three'
import { inCubic, inQuad, linear, outBack, outCubic } from '../clock'
import { at, cols, flick, type Acts, type Kit, type Theme } from './kit'
import { lull, settle } from './moves'

/** Эффекты убийства: сундук — моб. Его рубят, он краснеет от урона, меч падает сверху и раскалывает крышку; дым смерти и три залпа. */
export const effects: Theme = {
  look: { tone: '#b14dff', spark: ['#ffffff', '#ecd0ff', '#b14dff', '#6a1fc0'], beam: ['#ecd0ff', '#b14dff'] },
  rock: '#332c44',
  ground: 'rune',
  groundA: '#6a1fc0',
  groundB: '#d9a3ff',
  reach: 0.9,
  key: 0.95,
  sky: '#e0d2ff',
  sun: '#f3eaff',
  bang: true,
}

const BLADE = cols(['#f4f8ff', '#b9cbe6', '#7f93b5'])
const HILT = cols(['#ffd45e', '#6b4a24', '#4a3318'])
const POOF = cols(['#ffffff', '#d5d9e2', '#a4abbb'])
const STEEL = cols(['#463c60', '#342c49', '#ecd0ff'])
const CUTS = 13
/** Залпы: когда и где. */
const SALVO = [[60, -24, 42, -14], [330, 22, 50, -18], [620, -4, 60, -20]] as const

export function effectsActs(k: Kit): Acts {
  const { st, clock, room, bits } = k
  const s = { cut: 0, side: 1, sword: 0, drop: 0, halves: 0 }
  const tone = new Color('#b14dff')
  const crit = (n: number, c: Color) => bits.emit({ n, at: at(0, 12, 7), around: 4, side: 40, up: 40, g: 110, colors: [c, POOF[0]!], flat: [1, 1, 0.35], size: [0.8, 1.7], life: [420, 820] })
  const salvo = (x: number, y: number, z: number, c: Color[]) => {
    if (clock.hurry) return
    k.sound({ t: 'pop', k: 1.8 })
    k.sound({ t: 'poof', k: 0.45 })
    const n = 26
    for (let i = 0; i < n; i++) {
      // Точки ровно по сфере: залп круглый, а не клочьями.
      const v = 1 - ((i + 0.5) / n) * 2
      const r = Math.sqrt(1 - v * v)
      const a = i * 2.4
      const p = 34 + (i % 2) * 14
      bits.one(x, y, z, Math.cos(a) * r * p, v * p, Math.sin(a) * r * p * 0.5, 1.9 - (i % 2) * 0.6, 620 + (i % 3) * 140, c[i % c.length]!, 24, 1.5, 0, 3)
    }
  }

  return {
    async arrive(ms) {
      room.level = 0.7
      // Моб появляется на арене: круг рисуется, сундук встаёт из пола.
      void k.roomTo('spread', 0.75, ms * 0.7)
      k.sound({ t: 'void', ms: ms * 0.7, up: true })
      st.gone = 1
      await clock.wait(ms * 0.24)
      st.gone = 0
      st.y = -17
      st.heat = 2
      void k.num('heat', 1, ms * 0.6)
      await clock.tween(ms * 0.4, (q) => ((st.y = -17 + 22 * q), (st.turn = (1 - q) * -2)), outCubic)
      await clock.tween(ms * 0.14, (q) => (st.y = 5 * (1 - q)), inQuad)
      st.turn = 0
      st.squash = 0.8
      k.sound({ t: 'slam', rank: 0 })
      k.shake(0.8, 180)
      room.wave(tone, clock.now, 3.5, 0.15, 14, 800)
      void k.roomTo('glow', 0.25, 200)
      await k.num('squash', 1, ms * 0.22, outBack(3))
    },

    async knock(rarity, ms, i, of) {
      const c = k.toneOf(rarity)
      s.side = i % 2 ? -1 : 1
      k.sound({ t: 'slash', k: 0.6 + i * 0.12 })
      // Порез: дуга проходит за 110 мс, на середине — урон.
      void clock.tween(ms * 0.4, (q) => (s.cut = q), linear).then(() => (s.cut = 0))
      await clock.wait(ms * 0.17)
      tone.copy(c)
      k.tone(rarity)
      k.sound({ t: 'up', rarity })
      crit(8 + i * 4, c)
      st.heat = 3
      void k.num('heat', 1, ms * 0.5)
      room.glow = 0.34 + i * 0.07
      room.groundLit = 1.6
      st.slit = 1.4 + i * 0.25
      void k.roomTo('spread', 0.75 + (0.25 * (i + 1)) / of, ms * 0.4)
      room.wave(c, clock.now, 3.5 + i, 0.17, 14, 700)
      clock.freeze(36)
      k.shake(0.6 + i * 0.3, 170)
      const way = -s.side
      // Отдача: отскочил вбок и назад, приземлился.
      await clock.tween(ms * 0.5, (q) => {
        const h = Math.sin(q * Math.PI)
        st.x = way * h * (3 + i)
        st.y = h * (3 + i)
        st.roll = way * h * -0.2
        st.lid = h * (0.26 + i * 0.09)
        st.squash = 0.9 + q * 0.1
      }, linear)
      st.x = st.y = st.roll = st.lid = 0
      st.squash = 0.87
      st.slit = 0.7
      room.groundLit = 1
      await k.num('squash', 1, ms * 0.28, outBack(2.6))
    },

    async charge(hush, squash, rank) {
      // Меч сгущается над сундуком, замирает — и падает.
      s.drop = 0
      void clock.tween(Math.max(120, hush), (q) => (s.sword = q), outBack(1.4))
      await lull(k, hush)
      k.sound({ t: 'charge', ms: squash })
      void clock.tween(squash, (q) => (st.jitter = q * (0.22 + rank * 0.1)), inCubic)
      await clock.tween(squash, (q) => ((s.drop = q < 0.62 ? -outCubic(q / 0.62) * 0.35 : -0.35 + 1.35 * inQuad((q - 0.62) / 0.38)), (st.squash = 1 - q * 0.18)), linear)
      k.sound({ t: 'slash', k: 1 })
    },

    strike(rank, c) {
      tone.copy(c)
      st.lidOff = 1
      s.drop = 1
      s.halves = 0.02
      st.heat = 2.4
      crit(10 + rank * 3, c)
    },

    open(_rank, c) {
      settle(k)
      void clock.tween(720, (q) => (s.halves = 0.02 + q), linear).then(() => (s.halves = 0))
      void clock.tween(240, (q) => (s.sword = 1 - q), inQuad)
      // Дым смерти моба.
      bits.emit({ n: 20, at: at(0, 9, 0), around: 9, tall: 10, side: 16, up: 26, g: -14, drag: 1.4, size: [1.6, 3], life: [600, 1200], colors: POOF })
      const cs = [c.clone(), c.clone().lerp(POOF[0]!, 0.6), POOF[0]!]
      for (const [ms, x, y, z] of SALVO) void clock.wait(ms).then(() => salvo(x, y, z, cs))
    },

    async close(ms) {
      st.lidOff = 0
      st.lidUp = 24
      await clock.tween(ms, (q) => ((st.lidUp = 24 * (1 - q)), (st.lid = 0)), inQuad)
      st.lidUp = 0
    },

    frame(_ms, now) {
      const { air, skin } = k
      if (s.cut > 0)
        // Серп: светится голова, хвост тоньше и темнее.
        for (let i = 0; i < CUTS; i++) {
          const q = i / (CUTS - 1)
          const lag = s.cut * 1.5 - q * 0.8
          if (lag < 0 || lag > 0.75) continue
          const a = 2.5 - q * 3.5
          const r = 15
          const w = Math.sin(q * Math.PI) * 4.6 * (1 - lag) + 0.6
          air.box(s.side * Math.cos(a) * r, 9 + Math.sin(a) * r * 0.86, 13, w, 5, 0.9, lag < 0.3 ? POOF[0]! : lag < 0.5 ? STEEL[2]! : tone, 0, s.side * (a - 0) )
        }
      if (s.sword > 0.02) {
        const y = 25 - s.drop * 14
        const g = s.sword
        const glint = Math.floor(now / 60) % 5
        air.box(0, y + 7, 1, 2.8 * g, 17, 0.9, BLADE[1]!)
        air.box(-0.7, y + 7, 1.3, 1.2 * g, 17, 0.8, glint ? BLADE[0]! : tone)
        air.box(0, y - 2, 1, 1.8 * g, 2.4, 0.9, BLADE[2]!, 0, 0.785)
        air.box(0, y + 16, 1, 9 * g, 1.8, 1.8, HILT[0]!)
        air.box(0, y + 19.6, 1, 1.7 * g, 5.6, 1.7, HILT[1]!)
        air.box(0, y + 23, 1, 2.4 * g, 2, 2.4, HILT[0]!)
      }
      if (s.halves > 0)
        // Половины крышки падают в стороны.
        for (let e = -1; e <= 1; e += 2) {
          const q = s.halves
          const x = e * (3.6 + q * 24)
          const y = Math.max(3.5, 12 + q * 34 - q * q * 60)
          const a = -e * Math.min(1.57, q * 2.6)
          skin.box(x, y, 0, 6.9, 7.8, 14, STEEL[0]!, 0, a)
          skin.box(x - e * 3.3 * Math.cos(a), y - e * 3.3 * Math.sin(a), 0, 0.7, 7.8, 14.2, STEEL[2]!, 0, a)
          skin.box(x + flick(e + 2, 1) * 0.2, y, 7.2, 5, 5.6, 0.6, STEEL[1]!, 0, a)
        }
    },
  }
}
