import { Color } from 'three'
import { inQuad, linear, outBack, outCubic } from '../clock'
import { at, cols, flick, type Acts, type Kit, type Theme } from './kit'
import { bump, crouch, fall, lull, settle } from './moves'

/** Новогодний: сундук ныряет в сугроб, по бокам растут ёлки — ярус за толчок, гирлянда загорается огонёк за огоньком; в конце звёзды на макушках и снежинка за вещью. */
export const newyear: Theme = {
  look: { tone: '#ff5c5c', spark: ['#ffffff', '#d6ecff', '#ffd84a', '#c92e36'], beam: ['#ffffff', '#ffb8b0'] },
  rock: '#33475e',
  ground: 'snow',
  groundA: '#5f7ea6',
  groundB: '#cfe2f7',
  reach: 1,
  key: 1.05,
  sky: '#dcebff',
  sun: '#fff2dc',
  bang: true,
}

const FIR = cols(['#1f6b3a', '#2b8a4b', '#17512c', '#6b4a24'])
const SNOW = cols(['#ffffff', '#d6ecff', '#a9cbee'])
const BULB = cols(['#ffd84a', '#5ee0ff', '#7df06a', '#ff8cc3', '#ff5c5c'])
const DARK = new Color('#3a4358')
const TIERS = 5
/** Гирлянда по кругу сундука: провисает между углами. */
const STRING = Array.from({ length: 18 }, (_, i) => {
  const a = (i / 18) * Math.PI * 2
  const r = 8.3 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)))
  return { x: Math.cos(a) * r, z: Math.sin(a) * r, y: 9.4 - Math.abs(Math.sin(a * 6)) * 1.8 }
})

export function newyearActs(k: Kit): Acts {
  const { st, clock, room, bits } = k
  const s = { tree: 0.2, lit: 0, star: 0, snow: 1, flake: 0 }
  const tone = new Color('#ffd84a')
  let drift = 0
  const powder = (n: number, side: number, up: number, y = 1) => bits.emit({ n, at: at(0, y, 0), around: 10, side, up, g: 110, colors: SNOW, size: [1, 2.6], life: [600, 1200] })
  const grow = (to: number, ms: number) => {
    const from = s.tree
    void clock.tween(ms, (q) => (s.tree = from + (to - from) * q), outBack(1.8))
  }

  return {
    async arrive(ms) {
      room.level = 0.85
      void k.roomTo('spread', 0.7, ms * 0.8)
      k.sound({ t: 'bells' })
      grow(0.4, ms)
      await fall(k, ms, {
        from: 72, squash: 0.62, shake: 1.1,
        air: (q) => (st.turn = (1 - q) * 1.4),
        land: () => {
          st.turn = 0
          k.sound({ t: 'poof', k: 0.8 })
          k.sound({ t: 'slam', rank: 0 })
          powder(34, 60, 62)
          room.wave(SNOW[0]!, clock.now, 4.5, 0.14, 18, 900)
        },
      })
      void k.roomTo('glow', 0.22, 200)
      s.lit = 0.25
    },

    async knock(rarity, ms, i, of) {
      k.sound({ t: 'bells' })
      await bump(k, rarity, ms, i, of, {
        high: 3 + i * 1.1, roll: 0.09,
        hit: (c) => {
          tone.copy(c)
          s.lit = 0.25 + (0.75 * (i + 1)) / of
          grow(0.4 + (0.6 * (i + 1)) / of, ms * 0.6)
          powder(9 + i * 3, 40, 44, 15)
        },
      })
    },

    async charge(hush, squash, rank) {
      // Огоньки гаснут по одному, снег замирает.
      const from = s.lit
      s.snow = 0
      void clock.tween(Math.max(80, hush), (q) => (s.lit = from * (1 - q)), linear)
      await lull(k, hush, 0.16)
      await crouch(k, squash, rank)
    },

    strike(rank, c) {
      tone.copy(c)
      s.lit = 1
      s.tree = 1
      s.star = 1.6
      // Шапку снега с крышки — вверх и в экран.
      powder(20 + rank * 3, 66, 86, 15)
      bits.emit({ n: 8, at: at(0, 17, 8), around: 6, side: 24, up: 40, fore: 80, g: 80, size: [0.9, 1.9], life: [420, 640], colors: SNOW })
    },

    open() {
      settle(k, 0.9)
      s.snow = 1
      k.sound({ t: 'bells' })
      void clock.tween(500, (q) => (s.star = 1.6 - 0.6 * q))
      void clock.tween(760, (q) => (s.flake = q), outCubic)
    },

    async close(ms) {
      const from = s.flake
      await clock.tween(ms, (q) => ((s.flake = from * (1 - q)), (st.lid = 1.86 * (1 - q))), inQuad)
    },

    frame(ms, now) {
      const { air, skin } = k
      const blink = Math.floor(now / 260)
      for (let i = 0; i < STRING.length; i++) {
        const b = STRING[i]!
        const on = i / STRING.length < s.lit
        skin.box(b.x, b.y, b.z, 1.5, 1.7, 1.5, on ? ((i + blink) % 3 ? tone : BULB[i % 5]!) : DARK)
      }
      // Ёлки по краям кадра: ярусы вырастают по очереди.
      for (let e = -1; e <= 1; e += 2) {
        const x = e * 37
        const z = -16
        air.box(x, 3, z, 4, 8, 4, FIR[3]!)
        for (let j = 0; j < TIERS; j++) {
          const q = Math.min(1.15, Math.max(0, s.tree * TIERS - j))
          if (q <= 0) continue
          const w = (24 - j * 4.4) * q
          const y = 8 + j * 7
          air.box(x, y, z, w, 5.2, w, FIR[j % 2]!)
          air.box(x, y - 3.2, z, w * 0.82, 1.6, w * 0.82, FIR[2]!)
          air.box(x, y + 3, z, w * 0.94, 1, w * 0.94, SNOW[j % 2]!)
          for (let b = -1; b <= 1; b++) air.box(x + b * w * 0.34, y - 0.6 + (b ? 0 : -1), z + w * 0.5 + 0.5, 1.8, 1.8, 1.8, s.lit > 0.1 && (blink + j + b + 3) % 3 ? BULB[(j * 2 + b + 5) % 5]! : DARK)
        }
        if (s.star > 0) {
          const w = 4.6 * s.star
          const y = 47
          air.box(x, y, z + 2, w, w * 0.34, 1.6, BULB[0]!)
          air.box(x, y, z + 2, w * 0.34, w, 1.6, BULB[0]!)
          air.box(x, y, z + 2, w * 0.6, w * 0.6, 1.8, BULB[0]!, 0, 0.785)
        }
      }
      // Снежинка за вещью: шесть лучей с ветками.
      if (s.flake > 0.02) {
        const turn = now / 5200
        for (let i = 0; i < 6; i++) {
          const a = turn + (i / 6) * Math.PI * 2
          const c = Math.cos(a)
          const d = Math.sin(a)
          const long = 25 * s.flake
          air.box(c * long * 0.5, 31 + d * long * 0.5, -9, long, 1.7, 1, SNOW[1]!, 0, a)
          for (let j = 1; j <= 2; j++)
            for (let e = -1; e <= 1; e += 2) {
              const r = long * (0.36 + j * 0.24)
              const b = a + e * 0.9
              const l = (9 - j * 2) * s.flake
              air.box(c * r + Math.cos(b) * l * 0.5, 31 + d * r + Math.sin(b) * l * 0.5, -9, l, 1.4, 1, SNOW[0]!, 0, b)
            }
        }
      }
      if (s.snow > 0 && (drift -= ms) < 0) {
        drift = 60
        const r = k.rnd()
        bits.one((r - 0.5) * 110, 58, -26 + k.rnd() * 60, (flick(3, r * 9) - 0.5) * 8, -13 - r * 6, 0, 0.8 + k.rnd() * 0.7, 4200, SNOW[Math.floor(r * 2)]!, 0.5, 0, 0, 1)
      }
    },
  }
}
