import { inCubic, inQuad, linear, outBack, outCubic, outQuint } from '../clock'
import { at, cols, flick, type Acts, type Kit, type Theme } from './kit'

/** Мифический: небо трескается, луч бьёт в пол, сундук падает по нему с высоты; молнии поднимают его в воздух, и удар — это второе падение. */
export const mythic: Theme = {
  look: { tone: '#ff3d63', spark: ['#fff4d6', '#ffd36a', '#ff5c7c', '#b0163a'], beam: ['#fff0c2', '#ffb0a0'] },
  rock: '#30344e',
  ground: 'sky',
  groundA: '#ff3d63',
  groundB: '#fff0c2',
  reach: 0.88,
  key: 1.05,
  sky: '#d9dcff',
  sun: '#fff1da',
  bang: true,
}

const STONE = cols(['#4b5068', '#6d7390', '#343850', '#8d93ad'])
const GEM = cols(['#ffe6ea', '#ff8296', '#ff2d55', '#a30f35'])
const GOLD = cols(['#fff4d6', '#ffd36a', '#e8a93a'])
const TAIL = cols(['#fff8e6', '#ffd36a', '#ff6a5c', '#ff2d55', '#7a0a24'])
const ORBIT = 9

export function mythicActs(k: Kit): Acts {
  const { st, clock, room, bits } = k
  const s = { tail: 0, ring: 0, spin: 1, wide: 1, hero: 0 }
  let rise = 0
  let turn = 0

  const crater = (n: number, power: number) => {
    bits.emit({ n, at: at(0, 0.8, 0), around: 10, side: 56, up: 84, g: 200, colors: STONE, size: [1.6, 3.6], life: [900, 1700] })
    room.wave(GOLD[0]!, clock.now, power, 0.19, 18, 1100)
    room.wave(GEM[2]!, clock.now + 90, power * 0.8, 0.17, 12, 1100)
  }

  return {
    async arrive(ms) {
      room.level = 0.3
      st.y = 160
      s.tail = 1
      k.sound({ t: 'thunder', k: 0.6 })
      // Трещина сверху вниз, за ней луч.
      void k.roomTo('spread', 0.5, ms * 0.3)
      await clock.wait(ms * 0.16)
      k.beam(mythic.look, 0.5)
      room.wave(GOLD[0]!, clock.now, 2, 0.14, 10, 500)
      await clock.tween(ms * 0.48, (q) => ((st.y = 160 * (1 - q)), (st.squash = 1.16)), inQuad)
      // Приземление: пол поднимается кольцом, камни в воздух.
      s.tail = 0
      st.y = 0
      st.squash = 0.52
      st.lid = 0.14
      st.slit = 1.6
      room.level = 1.3
      k.sound({ t: 'slam', rank: 3 })
      crater(26, 9)
      k.shake(2.6, 420)
      k.punch(0.09)
      k.flare(40, GOLD[0]!, 6)
      k.beam(null)
      clock.freeze(60)
      await clock.wait(1)
      void k.roomTo('level', 0.7, 260)
      void k.roomTo('glow', 0.22, 300)
      void k.num('lid', 0, 160, inQuad)
      void clock.tween(420, (q) => (s.ring = q), outBack(1.6))
      await k.num('squash', 1, ms * 0.36, outBack(3.2))
    },

    async knock(rarity, ms, i, of) {
      const c = k.toneOf(rarity)
      // Молния бьёт в сундук, каждая поднимает его выше.
      k.bolt('#ffffff')
      room.level = 1.5
      k.sound({ t: 'thunder', k: 0.35 + i * 0.12 })
      k.sound({ t: 'up', rarity })
      st.squash = 0.86
      k.tone(rarity)
      k.flare(22 + i * 5, c, 16 + rise)
      k.shake(0.6 + i * 0.35, 200)
      room.wave(c, clock.now, 4 + i, 0.16, 14, 800)
      bits.emit({ n: 12 + i * 5, at: at(0, 15 + rise, 3), around: 6, side: 40, up: 46 + i * 6, colors: [c, GOLD[0]!, GOLD[1]!], size: [0.7, 1.6], life: [460, 900] })
      void k.roomTo('spread', 0.5 + (0.5 * (i + 1)) / of, ms * 0.5)
      await clock.wait(50)
      k.boltOff()
      room.level = 0.5
      await clock.wait(34)
      k.bolt('#ffffff')
      room.level = 1.2
      await clock.wait(50)
      k.boltOff()
      void k.roomTo('level', 0.55, ms * 0.4)
      room.glow = 0.22 + i * 0.05
      st.slit = 1.5 + i * 0.3
      s.spin = 1.4 + i * 0.7
      const from = rise
      rise = ((i + 1) / of) * 8
      await clock.tween(ms - 134, (q) => {
        const e = outBack(1.8)(q)
        st.y = from + (rise - from) * e
        st.squash = 0.86 + 0.14 * outBack(3)(Math.min(1, q * 1.8))
        st.lid = Math.sin(q * Math.PI) * (0.16 + i * 0.07)
        st.roll = Math.sin(q * Math.PI * 2) * 0.07 * (i % 2 ? -1 : 1)
      }, linear)
      st.lid = st.roll = 0
      st.slit = 0.7
    },

    async charge(hush, squash, rank) {
      // Замер в высшей точке: небо чернеет, кристаллы сжимаются к сундуку.
      const from = st.y
      const top = 10
      if (hush) {
        void k.roomTo('groundLit', 0.12, hush * 0.6)
        void k.roomTo('glow', 0.04, hush * 0.6)
        void clock.tween(hush, (q) => ((st.y = from + (top - from) * q), (s.wide = 1 - q * 0.45), (s.spin = 2.4 + q * 5)), outCubic)
        await k.roomTo('level', 0.12, hush)
      }
      k.sound({ t: 'charge', ms: squash })
      const start = st.y
      void k.num('heat', 2.4, squash * 0.7, linear)
      // Подъём на вдохе и падение камнем: удар об пол и есть взрыв.
      await clock.tween(squash, (q) => {
        const up = Math.max(start, 7)
        st.y = q < 0.68 ? start + (up + 3.5 - start) * outCubic(q / 0.68) : (up + 3.5) * (1 - inCubic((q - 0.68) / 0.32))
        st.squash = q < 0.68 ? 1 + q * 0.12 : 1.18
        st.jitter = q < 0.68 ? q * (0.3 + rank * 0.1) : 0
      }, linear)
      rise = 0
    },

    strike(rank, tone) {
      st.y = 0
      st.squash = 0.6
      st.lid = 0.7
      room.groundLit = 1.6
      room.spread = 1
      s.wide = 1
      k.flare(44 + rank * 5, tone, 10)
      crater(22 + rank * 3, 8 + rank)
      k.sound({ t: 'thunder', k: 1 })
    },

    open(_rank, _tone) {
      void clock.tween(560, (q) => ((s.hero = q), (s.spin = 6 - 5 * q)), outQuint)
      void k.roomTo('groundLit', 0.7, 700)
      void k.num('heat', 1.2, 600)
    },

    async close(ms) {
      room.groundLit = 1
      const from = s.hero
      s.spin = 1.4
      void clock.tween(ms, (q) => (s.hero = from * (1 - q)))
      await k.num('lid', 0, ms, inQuad)
    },

    frame(ms, now) {
      const { air } = k
      const beat = Math.floor(now / 60)
      turn += (ms / 1000) * s.spin
      if (s.tail > 0 && st.y > 1)
        for (let i = 0; i < 24; i++) {
          const q = i / 24
          const w = (10 - q * 8) * (0.7 + flick(i, beat) * 0.5)
          air.box((flick(i, beat + 3) - 0.5) * (7 - q * 5), st.y + 18 + q * 60, (flick(i, beat + 9) - 0.5) * 6, w * 0.5, 6 + (1 - q) * 4, w * 0.5, TAIL[Math.min(4, Math.floor(q * 5))]!)
        }
      if (s.ring > 0.02)
        // Кристаллы ходят кругом: сначала у сундука, после удара — у вещи.
        for (let i = 0; i < ORBIT; i++) {
          const a = turn + (i / ORBIT) * Math.PI * 2
          const far = (15.5 * s.wide + s.hero * 4) * s.ring
          // У вещи кристаллы ходят только позади: лицо открыто.
          const y = 9 + st.y + Math.sin(turn * 1.3 + i * 1.9) * 3.2 + s.hero * (19 + Math.sin(a) * -7)
          const x = Math.cos(a) * far
          const z = Math.sin(a) * far * (0.8 - 0.5 * s.hero) - s.hero * 5
          const h = 2.6 + flick(i, 4) * 1.2
          // Кристалл — тот же ромб, что на замке: грань к зрителю, светлая середина.
          air.box(x, y, z, h, h, 1.8, GEM[3]!, 0, 0.785)
          air.box(x, y, z + 0.2, h * 0.72, h * 0.72, 1.9, GEM[2]!, 0, 0.785)
          air.box(x - h * 0.12, y + h * 0.12, z + 0.4, h * 0.3, h * 0.3, 2, GEM[0]!, 0, 0.785)
        }
    },
  }
}
