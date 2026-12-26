import { Color } from 'three'
import { inQuad, outBack, outCubic } from '../clock'
import { at, cols, type Acts, type Kit, type Theme } from './kit'
import { bump, crouch, hops, lull, settle } from './moves'

/** Баннеры: под барабан. Каждый удар разворачивает на стене стяг своей ступени — лестница редкости висит перед глазами; в конце они хлопают разом. */
export const banners: Theme = {
  look: { tone: '#5a94ff', spark: ['#ffffff', '#86b2ff', '#2456bd', '#ffd45e'], beam: ['#dfeaff', '#5a94ff'] },
  rock: '#3c4456',
  ground: 'carpet',
  groundA: '#1f3f8f',
  groundB: '#ffd45e',
  reach: 1,
  key: 1.02,
  sky: '#e2eaff',
  sun: '#fff4df',
  bang: true,
}

const TRIM = cols(['#ffd45e', '#a86a16', '#f4f0e4', '#6d4a27'])
/** Где висят стяги: от середины к краям, по одному на толчок. */
const POST = [-25, 25, -44, 44, -10] as const
const ROWS = 6
const WIDE = 4

export function bannersActs(k: Kit): Acts {
  const { st, clock, room, bits } = k
  const s = { wind: 1 }
  const drop = new Float32Array(POST.length)
  const paint = POST.map(() => new Color('#2456bd'))
  let hung = 0
  const hang = (c: Color, ms: number) => {
    if (hung >= POST.length) return
    const i = hung++
    paint[i]!.copy(c)
    void clock.tween(ms, (q) => (drop[i] = q), outBack(1.3))
  }

  return {
    async arrive(ms) {
      room.level = 0.85
      void k.roomTo('spread', 1, ms)
      // Входит строевым: два шага, на каждый — барабан.
      await hops(k, ms, {
        from: -34, n: 2, high: 7, roll: 0.1,
        land: (i) => {
          k.sound({ t: 'drum', k: 0.7 + i * 0.2 })
          k.shake(0.6, 130)
          room.wave(TRIM[0]!, clock.now, 2.4 + i, 0.14, 12, 600)
        },
      })
      void k.roomTo('glow', 0.25, 200)
    },

    async knock(rarity, ms, i, of) {
      k.sound({ t: 'drum', k: 0.8 + i * 0.08 })
      await bump(k, rarity, ms, i, of, {
        high: 3.4 + i * 1.2, roll: 0.05,
        hit: (c) => {
          k.sound({ t: 'drum', k: 1 })
          k.sound({ t: 'gust', k: 0.4, ms: ms * 0.6 })
          hang(c, ms * 0.7)
          bits.emit({ n: 8 + i * 3, at: at(0, 13, 4), around: 5, side: 30, up: 46, colors: [c, TRIM[0]!, TRIM[2]!], size: [0.7, 1.5], life: [420, 820] })
        },
      })
    },

    async charge(hush, squash, rank) {
      s.wind = 0
      await lull(k, hush, 0.16)
      // Дробь: чаще и чаще.
      const n = Math.max(3, Math.round(squash / 60))
      void (async () => {
        for (let i = 0; i < n; i++) {
          k.sound({ t: 'drum', k: 0.25 + (i / n) * 0.5 })
          await clock.wait((squash / n) * (1.4 - (0.8 * i) / n))
        }
      })()
      await crouch(k, squash, rank)
    },

    strike(rank, c) {
      s.wind = 4
      k.sound({ t: 'drum', k: 1 })
      k.sound({ t: 'gust', k: 1, ms: 700 })
      // Недостающие стяги — сразу все, в цвет вещи.
      while (hung < 2 + Math.min(3, rank)) hang(c, 420)
      bits.emit({ n: 16 + rank * 3, at: at(0, 14, 2), around: 5, side: 50, up: 84, g: 80, drag: 0.8, flat: [0.5, 2.2, 0.16], size: [1, 1.8], life: [900, 1700], colors: [c.clone(), TRIM[0]!, TRIM[2]!] })
    },

    open() {
      settle(k, 0.9)
      void clock.tween(1600, (q) => (s.wind = 4 - 3 * q), outCubic)
    },

    async close(ms) {
      hung = 0
      s.wind = 1
      await clock.tween(ms, (q) => {
        for (let i = 0; i < drop.length; i++) drop[i] = Math.min(drop[i]!, 1 - q)
        st.lid = 1.86 * (1 - q)
      }, inQuad)
    },

    frame(_ms, now) {
      const t = now / 1000
      for (let i = 0; i < POST.length; i++) {
        const q = drop[i]!
        if (q <= 0.01) continue
        const x = POST[i]!
        const z = -34 + Math.floor((x / 62) ** 2 * 2) * 8
        const top = 57
        k.air.box(x, top, z + 1.6, WIDE * 4 + 3, 1.5, 1.5, TRIM[3]!)
        k.air.box(x - WIDE * 2 - 2, top, z + 1.6, 2, 2.4, 2.4, TRIM[0]!)
        k.air.box(x + WIDE * 2 + 2, top, z + 1.6, 2, 2.4, 2.4, TRIM[0]!)
        for (let r = 0; r < ROWS; r++) {
          const y = top - 0.8 - (r + 0.5) * 6 * q
          const sway = Math.sin(t * (1.6 + s.wind * 1.4) + r * 0.8 + i) * (r / ROWS) * (0.7 + s.wind * 0.7)
          // Полотнище цельным рядом, белая полоса, внизу — хвосты.
          if (r === ROWS - 1) {
            for (let e = -1; e <= 1; e += 2) k.air.box(x + e * WIDE * 1.3, y, z + 1 + sway, WIDE * 1.35, 6.1 * q, 0.9, paint[i]!)
            continue
          }
          k.air.box(x, y, z + 1 + sway, WIDE * 4, 6.1 * q, 0.9, paint[i]!)
          if (r === 1) k.air.box(x, y, z + 1.6 + sway, WIDE * 4, 2.2 * q, 0.6, TRIM[2]!)
          if (r === 3) k.air.box(x, y, z + 1.6 + sway, 5.4, 5.4 * q, 0.6, TRIM[0]!, 0, 0.785)
        }
      }
    },
  }
}
