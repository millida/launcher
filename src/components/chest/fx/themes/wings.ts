import { Color } from 'three'
import { inQuad, linear, outBack, outCubic } from '../clock'
import { at, cols, type Acts, type Kit, type Theme } from './kit'
import { crouch, lull, settle } from './moves'

/** Крылья: сундук слетает на живых крыльях, на каждый толчок бьёт ими и взмывает, перед ударом укрывается ими; дальше крылья уходят за спину вещи. */
export const wings: Theme = {
  look: { tone: '#ffe9a8', spark: ['#ffffff', '#ffe9a8', '#ffd45e', '#e3d7bb'], beam: ['#fffdf5', '#ffe9a8'] },
  rock: '#3b4152',
  ground: 'rays',
  groundA: '#d8a63c',
  groundB: '#fff0bf',
  reach: 1,
  key: 1.05,
  sky: '#e6ecff',
  sun: '#fff3d6',
  bang: true,
}

const PLUME = cols(['#ffffff', '#f4ecd9', '#dccfae', '#ffe08a'])
const FEATHER: [number, number, number] = [0.5, 2.6, 0.24]
/** Веер крыла: угол раскрытого пера и длина, сверху вниз. */
const FAN = Array.from({ length: 9 }, (_, i) => ({ a: 1.15 - i * 0.235, long: 17.5 - i * 1.15, z: i * 0.12 }))

export function wingsActs(k: Kit): Acts {
  const { st, clock, room, bits } = k
  const s = { spread: 1, flap: 0, hug: 0, hero: 0, big: 1 }
  const tip = new Color('#ffe08a')
  const lock = k.bone('lock')
  const molt = (n: number, y: number, side = 26, up = 26) => bits.emit({ n, at: at(0, y, 2), around: 12, side, up, g: 26, drag: 1.5, swirl: 0.6, flat: FEATHER, size: [1.1, 1.9], life: [1300, 2300], colors: PLUME })
  /** Один взмах: крылья вниз — тело вверх. */
  const beat = (ms: number, amp: number) => clock.tween(ms, (q) => (s.flap = Math.sin(q * Math.PI * 2) * amp), linear)

  return {
    async arrive(ms) {
      room.level = 0.8
      void clock.tween(ms * 0.8, (q) => (s.flap = Math.sin(q * Math.PI * 5) * 0.55), linear)
      k.sound({ t: 'gust', k: 0.5, ms: ms * 0.5 })
      await clock.tween(ms * 0.74, (q) => {
        const e = 1 - outCubic(q)
        st.y = 62 * e
        st.x = -44 * e
        st.roll = -0.5 * e
        st.turn = -1.2 * e
      }, linear)
      st.x = st.y = st.roll = st.turn = 0
      st.squash = 0.84
      room.wave(PLUME[3]!, clock.now, 3, 0.13, 16, 800)
      k.sound({ t: 'poof', k: 0.4 })
      molt(9, 8)
      void k.roomTo('spread', 0.55, 260)
      void k.roomTo('glow', 0.22, 300)
      void clock.tween(ms * 0.26, (q) => (s.spread = 1 - 0.55 * q), outCubic)
      await k.num('squash', 1, ms * 0.26, outBack(2.4))
    },

    async knock(rarity, ms, i, of) {
      const c = k.toneOf(rarity)
      tip.copy(c)
      s.spread = 0.8
      void beat(ms * 0.8, 0.75)
      await clock.tween(ms * 0.22, (q) => (st.squash = 1 - 0.12 * q), outCubic)
      k.sound({ t: 'gust', k: 0.6 + i * 0.12, ms: ms * 0.7 })
      k.sound({ t: 'up', rarity })
      k.tone(rarity)
      room.glow = 0.3 + i * 0.07
      room.groundLit = 1.5
      st.slit = 1.3 + i * 0.25
      void k.roomTo('spread', 0.6 + (0.4 * (i + 1)) / of, ms * 0.5)
      // Ветер от взмаха: волна по полу от сундука.
      room.wave(c, clock.now, 3 + i, 0.18, 22, 700)
      molt(5 + i * 3, 9 + st.y, 44, 20)
      const high = 6 + i * 2.6
      await clock.tween(ms * 0.62, (q) => {
        const h = q < 0.55 ? outCubic(q / 0.55) : 1 - inQuad((q - 0.55) / 0.45)
        st.y = high * h
        st.squash = 1 + 0.06 * h
        st.lid = h * (0.24 + i * 0.08)
        st.roll = Math.sin(q * Math.PI * 2) * 0.05
      }, linear)
      st.y = st.lid = st.roll = 0
      room.groundLit = 1
      st.slit = 0.6
      st.squash = 0.88
      k.shake(0.3 + i * 0.2, 150)
      await k.num('squash', 1, ms * 0.16, outBack(2.4))
    },

    async charge(hush, squash, rank) {
      // Крылья смыкаются впереди: сундук прячется, свет пробивается между перьями.
      const from = s.spread
      void clock.tween(Math.max(120, hush), (q) => ((s.hug = q), (s.spread = from + (0.2 - from) * q)), outCubic)
      await lull(k, hush)
      st.slit = 1.4
      await crouch(k, squash, rank, 0.8)
    },

    strike(rank) {
      s.hug = 0
      s.spread = 1.12
      s.flap = 0.35
      k.sound({ t: 'gust', k: 1, ms: 700 })
      molt(20 + rank * 4, 13, 70, 62)
    },

    open() {
      settle(k)
      s.big = 1
      void clock.tween(520, (q) => (s.hero = q), outBack(1.15))
      void clock.tween(1500, (q) => (s.flap = Math.sin(q * Math.PI * 3) * 0.4 * (1 - q)), linear)
    },

    async close(ms) {
      const from = s.hero
      void clock.tween(ms, (q) => (s.hero = from * (1 - q)))
      s.spread = 0.6
      await k.num('lid', 0, ms, inQuad)
    },

    frame(_ms, now) {
      if (lock) lock.visible = false
      const { air } = k
      const h = s.hero
      const breath = Math.sin(now / 420) * 0.05
      const rx = st.x
      const ry = (st.y + 9.5) * (1 - h) + 29 * h
      const rz = -1.5 * (1 - h) + 3 * h
      const size = (1 + 0.62 * h) * s.big
      for (let side = -1; side <= 1; side += 2)
        for (let layer = 0; layer < 2; layer++)
          for (let i = layer; i < FAN.length - layer; i++) {
            const f = FAN[i]!
            const long = f.long * (layer ? 0.52 : 1) * size
            // Сложенное перо висит вдоль бока, раскрытое — в своём месте веера.
            const a = -1.25 + (f.a + 1.25) * s.spread + (s.flap + breath) * (1.1 - i * 0.05)
            const mid = long * 0.5 + 5.2 * size * (1 - 0.35 * h)
            const inX = Math.cos(a) * mid
            // Обнять себя: поворот крыла вперёд вокруг корня.
            const wrap = s.hug * 1.32
            air.box(
              rx + side * inX * Math.cos(wrap),
              ry + Math.sin(a) * mid,
              rz + inX * Math.sin(wrap) + s.hug * 6 + layer * 0.9 + f.z,
              long, (layer ? 2.5 : 2.9) * size, 0.9,
              layer ? (i % 2 ? PLUME[3]! : PLUME[1]!) : i > 5 ? PLUME[2]! : PLUME[i % 2]!,
              -side * wrap, side * a,
            )
            // Кончики длинных перьев — в цвет ступени.
            if (!layer && i < 6) {
              const end = mid + long * 0.42
              air.box(rx + side * Math.cos(a) * end * Math.cos(wrap), ry + Math.sin(a) * end, rz + Math.cos(a) * end * Math.sin(wrap) + s.hug * 6 + f.z + 0.3, long * 0.17, 3 * size, 1, tip, -side * wrap, side * a)
            }
          }
    },
  }
}
