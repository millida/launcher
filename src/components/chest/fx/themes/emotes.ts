import { inQuad, linear, outBack, outCubic } from '../clock'
import { at, cols, type Acts, type Kit, type Theme } from './kit'
import { crouch, hops, lull, settle } from './moves'

/** Эмоции: сундук выходит в такт, танцует, на стене скачут столбики громкости; тишина — и на сильную долю крышка. */
export const emotes: Theme = {
  look: { tone: '#ff5fa8', spark: ['#ffd3e7', '#ff5fa8', '#5ee0ff', '#ffd84a'], beam: ['#ffc3de', '#ff5fa8'] },
  rock: '#2f2338',
  ground: 'disco',
  groundA: '#c23a86',
  groundB: '#3fb7d8',
  reach: 0.9,
  key: 1,
  sky: '#e9cfff',
  sun: '#ffe3f1',
  bang: true,
}

const BAR = cols(['#7a3fd0', '#ff5fa8', '#ffd84a', '#5ee0ff'])
const BARS = 13
const LOOP_MS = 454

export function emotesActs(k: Kit): Acts {
  const { st, clock, room, bits } = k
  /** Громкость: на долю — полная, дальше падает; стена и пол живут ею. */
  const s = { loud: 0, base: 0, idle: 0, wide: 1 }
  const hit = (v: number) => {
    s.loud = v
    k.sound({ t: 'beat', k: Math.min(1, 0.5 + v * 0.4) })
  }

  return {
    async arrive(ms) {
      room.level = 0.55
      s.base = 0.12
      void k.roomTo('spread', 0.7, ms)
      await hops(k, ms, {
        from: -40, n: 2, high: 10, roll: 0.22,
        land: (i) => {
          hit(0.6 + i * 0.3)
          room.wave(BAR[1 + i]!, clock.now, 2.5 + i, 0.15, 12, 600)
          k.shake(0.5, 120)
        },
      })
      void k.roomTo('glow', 0.25, 200)
      s.base = 0.22
    },

    async knock(rarity, ms, i, of) {
      const c = k.toneOf(rarity)
      const side = i % 2 ? 1 : -1
      k.tone(rarity)
      k.sound({ t: 'up', rarity })
      hit(0.8 + i * 0.12)
      room.glow = 0.34 + i * 0.07
      room.groundLit = 1.6
      st.slit = 1.4 + i * 0.25
      void k.roomTo('spread', 0.7 + (0.3 * (i + 1)) / of, ms * 0.4)
      room.wave(c, clock.now, 3.5 + i, 0.17, 14, 700)
      bits.emit({ n: 6 + i * 3, at: at(0, 14, 4), around: 6, side: 34, up: 52, colors: [c, BAR[2]!, BAR[3]!], size: [0.7, 1.5], life: [420, 800] })
      const last = i === of - 1
      // Доля: шаг в сторону с наклоном, вторая — обратно; последняя — оборот в прыжке.
      await clock.tween(ms * 0.55, (q) => {
        const h = Math.sin(q * Math.PI)
        st.x = side * h * 5
        st.y = h * (3 + i * 1.6)
        st.roll = side * h * 0.26
        st.squash = 1 + h * 0.12
        st.lid = h * (0.26 + i * 0.08)
        if (last) st.turn = outCubic(q) * Math.PI * 2 * side
      }, linear)
      st.x = st.y = st.roll = st.lid = st.turn = 0
      st.squash = 0.84
      hit(0.5)
      k.shake(0.4 + i * 0.2, 130)
      room.groundLit = 1
      st.slit = 0.7
      await clock.tween(ms * 0.45, (q) => (st.squash = 0.84 + 0.16 * outBack(3)(q)), linear)
    },

    async charge(hush, squash, rank) {
      // Музыка встала: столбики на ноль, свет только на сундуке.
      s.base = 0
      s.wide = 0.3
      void clock.tween(Math.max(80, hush), (q) => (st.roll = Math.sin(q * Math.PI * 4) * 0.07 * (1 - q)), linear)
      await lull(k, hush, 0.1)
      st.roll = 0
      void clock.tween(squash, (q) => (s.base = q * 0.5), inQuad)
      await crouch(k, squash, rank, 0.68)
    },

    strike() {
      s.wide = 1
      hit(1.6)
    },

    open() {
      settle(k, 0.9)
      s.base = 0.3
      s.idle = 1
      void clock.tween(420, (q) => (st.turn = (outCubic(q) - 1) * Math.PI * 2), linear)
    },

    async close(ms) {
      s.idle = 0
      st.roll = 0
      hit(0.5)
      await k.num('lid', 0, ms, inQuad)
    },

    frame(ms, now) {
      s.loud *= Math.max(0, 1 - ms * 0.0042)
      if (s.idle > 0) {
        // Вещь показана — вечеринка идёт дальше, но тише и без звука.
        const q = (now % LOOP_MS) / LOOP_MS
        s.loud = Math.max(s.loud, 0.55 * (1 - q))
        st.roll = Math.sin((now / LOOP_MS) * Math.PI) * 0.05
      }
      const beat = Math.floor(now / 90)
      for (let i = 0; i < BARS; i++) {
        const x = (i - (BARS - 1) / 2) * 9.4
        const own = 0.45 + 0.55 * Math.abs(Math.sin(i * 1.7 + beat * 0.9))
        const h = 3 + (s.base + s.loud) * own * 34 * (Math.abs(i - 6) / 6 < s.wide ? 1 : 0.1)
        const z = -36 + Math.floor((x / 62) ** 2 * 2) * 8
        // Столбик тремя цветами: низ, середина, макушка.
        const cells = Math.max(1, Math.round(h / 4))
        for (let j = 0; j < cells; j += 2) {
          const tall = Math.min(2, cells - j)
          k.air.box(x, j * 4 + tall * 2 - 0.4, z, 6.6, tall * 4 - 0.8, 2, BAR[j < 4 ? 0 : j < 8 ? 1 : 2]!)
        }
      }
    },
  }
}
