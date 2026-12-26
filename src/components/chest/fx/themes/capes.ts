import { inQuad, linear, outBack, outCubic } from '../clock'
import { at, cols, type Acts, type Kit, type Theme } from './kit'
import { bump, crouch, fall, lull, settle } from './moves'

/** Плащи: сундук опускается под бархатом, порывы приподнимают край со светом, ткань затягивается — и её сдёргивает вверх, за спину вещи. */
export const capes: Theme = {
  look: { tone: '#e8344e', spark: ['#ffe3d6', '#ffd45e', '#e23a58', '#8c1530'], beam: ['#ffd9c2', '#ff6a7c'] },
  rock: '#443036',
  ground: 'carpet',
  groundA: '#8c1a30',
  groundB: '#ffd45e',
  reach: 0.96,
  key: 1,
  sky: '#ffe4dc',
  sun: '#ffeedd',
  bang: true,
}

const CLOTH = cols(['#b81f41', '#8c1530', '#e23a58', '#6d0f24'])
const HEM = cols(['#ffd45e', '#e09b22', '#fff9ee'])
const STRIPS = 6
const W = 11
const H = 8

export function capesActs(k: Kit): Acts {
  const { st, clock, room, bits } = k
  /** cover: 1 — накрыт; lift — насколько край поднят ветром; tight — ткань обтянула; back — плащ за вещью. */
  const s = { cover: 1, lift: 0.7, tight: 0, back: 0, wind: 1 }
  const threads = (n: number, up: number) => bits.emit({ n, at: at(0, 10, 4), around: 9, side: 30, up, g: 60, drag: 1.2, flat: [1.5, 0.16, 0.9], size: [0.9, 1.7], life: [700, 1300], colors: [...CLOTH.slice(0, 3), HEM[0]!] })

  return {
    async arrive(ms) {
      room.level = 0.75
      k.sound({ t: 'gust', k: 0.5, ms })
      void k.roomTo('spread', 0.8, ms)
      // Ткань парусит, пока летит, и опадает на касании.
      await fall(k, ms, {
        from: 58, squash: 0.82, shake: 0.6,
        air: (q) => (s.lift = 0.9 - q * 0.2),
        land: () => {
          k.sound({ t: 'poof', k: 0.5 })
          room.wave(CLOTH[2]!, clock.now, 3, 0.12, 18, 800)
          void clock.tween(ms * 0.42, (q) => (s.lift = 0.7 * (1 - q)), outBack(2))
        },
      })
      void k.roomTo('glow', 0.2, 200)
    },

    async knock(rarity, ms, i, of) {
      k.sound({ t: 'gust', k: 0.5 + i * 0.12, ms: ms * 0.8 })
      s.wind = 2.4
      await bump(k, rarity, ms, i, of, {
        high: 2 + i * 0.6, lid: 0.3 + i * 0.05, roll: 0.05,
        hit: () => threads(4 + i * 2, 40),
        // Порыв поднимает подол: виден сундук и свет из щели.
        mid: (q) => (s.lift = Math.sin(q * Math.PI) * (0.75 + i * 0.12)),
        rest: () => ((s.lift = 0), (s.wind = 1)),
      })
    },

    async charge(hush, squash, rank) {
      s.wind = 0.2
      void clock.tween(Math.max(90, hush) + squash * 0.6, (q) => (s.tight = q), outCubic)
      await lull(k, hush)
      await crouch(k, squash, rank, 0.76)
    },

    strike() {
      s.tight = 0
      s.lift = 1.5
      s.wind = 3
      k.sound({ t: 'gust', k: 1, ms: 600 })
      threads(24, 76)
    },

    open() {
      settle(k)
      // Бархат сдёрнуло: вверх, назад и там развернулся плащом.
      void clock.tween(200, (q) => (s.cover = 1 - q), inQuad)
      void clock.tween(560, (q) => (s.back = q), outBack(1.1))
      void clock.tween(1200, (q) => (s.wind = 3 - 2 * q), linear)
    },

    async close(ms) {
      const from = s.back
      await clock.tween(ms, (q) => ((s.back = from * (1 - q)), (st.lid = 1.86 * (1 - q))), inQuad)
    },

    frame(_ms, now) {
      const { skin, air } = k
      const t = now / 1000
      if (s.cover > 0.02) {
        const rise = (1 - s.cover) * 30
        const top = 17.4 + s.lift * 5 + rise
        const span = 17.4 - s.tight * 1.6
        skin.box(0, top, 0, span, 0.9, span, CLOTH[0]!)
        skin.box(0, top + 0.7, 0, 5, 0.7, 5, HEM[0]!, 0.785)
        for (let side = 0; side < 4; side++) {
          const turn = (side * Math.PI) / 2
          const sx = Math.sin(turn)
          const cx = Math.cos(turn)
          for (let i = 0; i < STRIPS; i++) {
            const along = (i - (STRIPS - 1) / 2) * (span / STRIPS)
            const flap = Math.sin(t * 7 * s.wind + i * 1.3 + side) * 0.12 * s.wind
            // Полотнище из двух звеньев: верхнее почти висит, нижнее взлетает.
            const a1 = 0.06 + s.lift * 0.7 + flap * 0.5 - s.tight * 0.1
            const a2 = 0.1 + s.lift * 1.25 + flap - s.tight * 0.2
            const h1 = 8.4
            const h2 = 7.6
            const o1 = span / 2 + Math.sin(a1) * h1 * 0.5
            const y1 = top - Math.cos(a1) * h1 * 0.5
            const o2 = span / 2 + Math.sin(a1) * h1 + Math.sin(a2) * h2 * 0.5
            const y2 = top - Math.cos(a1) * h1 - Math.cos(a2) * h2 * 0.5
            const w = span / STRIPS + 0.1
            const c = CLOTH[(i + side) % 2]!
            skin.box(sx * o1 + cx * along, y1, cx * o1 - sx * along, w, h1, 0.8, c, turn, 0, -a1)
            skin.box(sx * o2 + cx * along, y2, cx * o2 - sx * along, w, h2, 0.8, i % 2 ? CLOTH[0]! : CLOTH[2]!, turn, 0, -a2)
            const o3 = o2 + Math.sin(a2) * h2 * 0.5
            const y3 = y2 - Math.cos(a2) * h2 * 0.5
            skin.box(sx * o3 + cx * along, y3, cx * o3 - sx * along, w, 1.1, 1, HEM[i % 2]!, turn, 0, -a2)
          }
        }
      }
      if (s.back > 0.02) {
        const b = Math.min(1.1, s.back)
        const cy = 14 + 36 * b
        for (let i = 0; i < W; i++)
          for (let j = 0; j < H; j++) {
            const u = (i - (W - 1) / 2) * 4 * b
            // Книзу шире и ходит волной.
            const v = j / (H - 1)
            const wave = Math.sin(t * 3.4 * s.wind + i * 0.7 + j * 0.8) * (0.4 + v * 2)
            const edge = i === 0 || i === W - 1 || j === H - 1
            air.box(u * (0.78 + v * 0.34), cy - j * 4.6 * b, -7 + wave, 4.4 * (0.78 + v * 0.34) * b, 4.8 * b, 1, edge ? HEM[(i + j) % 2]! : j === 0 ? HEM[2]! : CLOTH[wave > 0.6 ? 2 : wave < -0.6 ? 3 : i % 2]!, 0, u * -0.004 * v)
          }
      }
    },
  }
}
