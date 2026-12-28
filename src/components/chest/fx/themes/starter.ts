import { Color } from 'three'
import { inCubic, inQuad, linear, outBack, outCubic } from '../clock'
import { at, cols, flick, type Acts, type Kit, type Theme } from './kit'
import { lull, settle } from './moves'

/** Стартовый: первый день выживания. Блоки складываются в сундук, факелы загораются, кирка бьёт — её голова дорожает со ступенью; в конце встаёт квадратное солнце. */
export const starter: Theme = {
  look: { tone: '#ffd98a', spark: ['#fff3d2', '#d6b074', '#9a7140', '#7fd45c'], beam: ['#fff3d2', '#ffd98a'] },
  rock: '#4d5560',
  ground: 'grass',
  groundA: '#2f6a24',
  groundB: '#79c94f',
  reach: 1,
  key: 1.05,
  sky: '#e4efff',
  sun: '#fff0d0',
  bang: true,
}

const OAK = cols(['#c49a5c', '#9a7140', '#6b4a24'])
const TORCH = cols(['#fff3b8', '#ffd04a', '#ff8a1f'])
const SUN = cols(['#fff6cf', '#ffe066', '#ffb83d'])
const CHIP = cols(['#d6b074', '#9a7140', '#6b4a24'])

export function starterActs(k: Kit): Acts {
  const { st, clock, room, bits } = k
  const s = { build: 0, fire: 0, pick: 0, swing: -1.1, sun: 0 }
  const head = new Color('#d0d5da')
  const chips = (n: number, up: number) => bits.emit({ n, at: at(3, 14, 5), around: 3, side: 34, up, g: 170, size: [0.8, 1.9], life: [500, 1000], colors: CHIP })
  /** Замах и удар: рука сверху справа. */
  const hit = async (ms: number, deep: number) => {
    const from = s.swing
    await clock.tween(ms * 0.55, (q) => (s.swing = from + (-1.35 - from) * q), outCubic)
    await clock.tween(ms * 0.45, (q) => (s.swing = -1.35 + (1.35 + deep) * q), inCubic)
  }

  return {
    async arrive(ms) {
      st.gone = 1
      room.level = 0.6
      void k.roomTo('spread', 0.8, ms)
      // Восемь досок по одной — и щелчок верстака.
      let placed = 0
      await clock.tween(ms * 0.6, (q) => {
        s.build = q * 8.99
        for (; placed < Math.floor(s.build); placed++) k.sound({ t: 'pop', k: 0.6 + placed * 0.06 })
      }, linear)
      s.build = 0
      st.gone = st.y = 0
      st.squash = 1.2
      st.heat = 1.9
      k.sound({ t: 'pop', k: 1.5 })
      k.flare(18, SUN[0]!, 9)
      chips(10, 40)
      s.fire = 1
      s.pick = 1
      k.shake(0.5, 140)
      room.wave(SUN[1]!, clock.now, 3, 0.14, 14, 700)
      void k.num('heat', 1, 260)
      void k.roomTo('level', 0.9, 200)
      void k.roomTo('glow', 0.25, 200)
      await k.num('squash', 1, ms * 0.4, outBack(3))
    },

    async knock(rarity, ms, i, of) {
      const c = k.toneOf(rarity)
      await hit(ms * 0.42, 0.1)
      k.sound({ t: 'hit', i, last: i === of - 1 })
      k.sound({ t: 'up', rarity })
      k.tone(rarity)
      // Кирка перековалась в цвет ступени.
      head.copy(c).lerp(SUN[0]!, 0.25)
      chips(9 + i * 3, 46)
      bits.emit({ n: 6 + i * 2, at: at(3, 15, 6), around: 2, side: 30, up: 34, colors: [c, SUN[0]!], size: [0.6, 1.2], life: [320, 640] })
      room.glow = 0.34 + i * 0.07
      room.groundLit = 1.4
      st.slit = 1.4 + i * 0.25
      void k.roomTo('spread', 0.8 + (0.2 * (i + 1)) / of, ms * 0.4)
      room.wave(c, clock.now, 3 + i, 0.14, 14, 700)
      clock.freeze(34)
      k.shake(0.5 + i * 0.25, 150)
      await clock.tween(ms * 0.44, (q) => {
        const h = Math.sin(q * Math.PI)
        st.squash = 0.84 + 0.16 * outBack(2.6)(q)
        st.lid = h * (0.2 + i * 0.09)
        st.roll = -h * 0.07
        s.swing = 0.1 - h * 0.35
      }, linear)
      st.lid = st.roll = 0
      st.slit = 0.7
      room.groundLit = 1
      await clock.wait(ms * 0.14)
    },

    async charge(hush, squash, rank) {
      // Факелы пригнулись, кирка пошла на самый большой замах.
      s.fire = 0.4
      await lull(k, hush, 0.16)
      k.sound({ t: 'charge', ms: squash })
      void clock.tween(squash, (q) => ((st.jitter = q * (0.2 + rank * 0.08)), (st.squash = 1 - q * 0.2)), inQuad)
      const from = s.swing
      await clock.tween(squash * 0.7, (q) => (s.swing = from + (-1.9 - from) * q), outCubic)
      await clock.tween(squash * 0.3, (q) => (s.swing = -1.9 + 2.1 * q), inCubic)
    },

    strike(rank, c) {
      s.fire = 1.4
      s.pick = 0
      // Кирка отслужила: сломалась в крошку.
      chips(16, 80)
      bits.emit({ n: 10 + rank * 2, at: at(5, 18, 6), around: 4, side: 50, up: 60, colors: [c, head.clone(), CHIP[1]!], size: [0.9, 1.9], life: [600, 1100] })
      k.sound({ t: 'hit', i: 2, last: true })
    },

    open() {
      settle(k, 1)
      s.fire = 1
      void clock.tween(1100, (q) => (s.sun = q), outCubic)
    },

    async close(ms) {
      s.pick = 1
      s.swing = -1.1
      await k.num('lid', 0, ms, inQuad)
    },

    frame(_ms, now) {
      const { air, skin } = k
      const beat = Math.floor(now / 90)
      for (let i = 0; i < Math.min(8, Math.floor(s.build)); i++) {
        // Блок ставится с хлопком: чуть больше и садится.
        const age = Math.min(1, (s.build - i - 1) * 1.4)
        const w = 7.6 * (1.2 - 0.2 * outCubic(Math.max(0, age)))
        const x = (i % 2 ? 1 : -1) * 3.8
        const z = (i % 4 < 2 ? -1 : 1) * 3.8
        const y = i < 4 ? 3.9 : 11.7
        skin.box(x, y, z, w, w, w, OAK[(i + (i >> 1)) % 2]!)
        skin.box(x, y, z, w + 0.2, 0.9, w + 0.2, OAK[2]!)
      }
      // Факелы на стене.
      for (let e = -1; e <= 1; e += 2) {
        const x = e * 27
        air.box(x, 23, -28, 2, 9, 2, OAK[2]!, 0, 0, 0.3)
        if (s.fire > 0) {
          const h = (2.4 + flick(e + 2, beat) * 1.6) * s.fire
          air.box(x, 28.4, -26.4, 2.6, 2.6, 2.6, TORCH[1]!)
          air.box(x, 29.4 + h * 0.5, -26.4, 2 - flick(e + 3, beat) * 0.6, h, 2, TORCH[2]!)
          air.box(x, 28.8 + h * 0.3, -25.6, 1.2, h * 0.7, 1.4, TORCH[0]!)
        }
      }
      if (s.pick > 0) {
        // Кирка вокруг кисти: рукоять и голова скобой.
        const px = 17
        const py = 13
        const a = 1.45 - s.swing * -0.95
        const put = (r: number, off: number, w: number, h: number, c: Color, lean = 0) => {
          const ca = Math.cos(a)
          const sa = Math.sin(a)
          air.box(px - sa * r - ca * off, py + ca * r - sa * off, 7, w, h, 1.7, c, 0, a + lean)
        }
        put(6.5, 0, 1.7, 14, OAK[1]!)
        put(13.4, 0, 6, 2.3, head)
        put(12.6, 3.9, 3.4, 2.1, head, 0.45)
        put(12.6, -3.9, 3.4, 2.1, head, -0.45)
      }
      if (s.sun > 0.02) {
        const y = -8 + s.sun * 52
        const x = -41
        const w = 17
        air.box(x, y, -30, w + 6, w + 6, 0.8, SUN[2]!)
        air.box(x, y, -29.4, w, w, 0.8, SUN[1]!)
        air.box(x, y, -28.8, w - 7, w - 7, 0.8, SUN[0]!)
      }
    },
  }
}
