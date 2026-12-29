import { Vector3 } from 'three'
import { inCubic, inQuad, linear, outBack, outCubic } from '../clock'
import { at, clamp, cols, flick, steps, type Acts, type Kit, type Theme } from './kit'

/** Тьма: свет гаснет, сундук поднимается из тени, щупальца лезут из щели, на стенах открываются глаза; крышка беззвучно распадается. */
export const dark: Theme = {
  look: { tone: '#7a35ff', spark: ['#e2c9ff', '#9d5cff', '#5a22b8', '#1c1230'], beam: ['#c99bff', '#7a35ff'] },
  rock: '#2a2540',
  ground: 'void',
  groundA: '#3a1580',
  groundB: '#9d5cff',
  reach: 0.78,
  key: 0.62,
  sky: '#b9a8ff',
  sun: '#d6c8ff',
  bang: false,
}

const INK = cols(['#0d0918', '#2a1e4a', '#3f2d72', '#5b40a2'])
const TIP = cols(['#8b46ff', '#c99bff'])
const EYE = cols(['#b06bff', '#f3e6ff', '#0a0512'])
/** Щупальца из щели: откуда по кругу, фаза, длина. */
const ARMS = [-2.55, -1.95, -1.3, 0, 1.3, 1.95, 2.55].map((a, i) => ({ s: Math.sin(a), c: Math.cos(a), ph: i * 1.7, long: 0.8 + flick(i, 2) * 0.45 }))
const LINKS = 13
/** Корона вокруг вещи: только сзади и с боков, лицо вещи открыто. */
const CROWN = [3.2, 3.95, 5.45, 6.2].map((a, i) => ({ c: Math.cos(a), s: Math.sin(a), ph: i * 2.1, long: [0.85, 1.15, 1.15, 0.8][i]!, wide: i === 3 ? 0.62 : 1 }))
/** Глаза в темноте: место на стене и размер. */
const EYES = [[-33, 30, 3.6], [31, 24, 4.2], [-46, 14, 3], [44, 40, 3.2], [-20, 42, 3], [18, 44, 3.4], [-42, 46, 2.6], [47, 10, 2.8], [-26, 12, 2.6], [30, 54, 3], [-10, 56, 2.8], [8, 32, 2.4]] as const
const LID_AT = new Vector3(0, 11, 0)

export function darkActs(k: Kit): Acts {
  const { st, clock, room, bits } = k
  const s = { arms: 0, crown: 0, eyes: 0, motes: 0, watch: 0, fury: 0 }
  const tip = TIP[0]!.clone()
  let dust = 0
  const p = new Vector3()

  const lub = async (ms: number, amp: number) => {
    k.sound({ t: 'heart' })
    await clock.tween(ms, (q) => {
      const a = q < 0.4 ? Math.sin((q / 0.4) * Math.PI) : q < 0.8 ? Math.sin(((q - 0.4) / 0.4) * Math.PI) * 0.6 : 0
      st.squash = 1 + a * amp
      st.lid = a * 0.1 + 0.05
    })
  }

  return {
    async arrive(ms) {
      room.level = 0.12
      room.spread = 0
      st.y = -20
      st.key = 0.1
      st.heat = 0
      s.eyes = 0.2
      k.sound({ t: 'void', ms: ms + 300, up: true })
      void k.roomTo('spread', 1, ms * 0.7)
      await clock.wait(ms * 0.24)
      void k.num('heat', 1, ms * 0.7)
      void k.num('key', dark.key, ms * 0.76)
      void k.roomTo('level', 0.55, ms * 0.7)
      s.motes = 1
      await clock.tween(ms * 0.56, (q) => (st.y = -20 + 21.5 * q), outCubic)
      await k.num('y', 0, ms * 0.2, inQuad)
      room.wave(INK[3]!, clock.now, 2.5, 0.1, 16, 800)
    },

    async knock(rarity, ms, i, of) {
      const c = k.toneOf(rarity)
      // Свет пропадает рывком, а когда возвращается — тьма уже ближе.
      room.level = 0.02
      room.glow = 0
      room.groundLit = 0.1
      st.key = 0.04
      st.slit = 0
      st.heat = 0.3
      s.eyes = Math.min(1, 0.35 + ((i + 1) / of) * 0.65)
      s.watch = i % 2 ? 1 : -1
      await clock.wait(ms * 0.24)
      k.tone(rarity)
      tip.copy(c)
      k.sound({ t: 'up', rarity })
      room.level = 0.22
      room.groundLit = 1
      st.key = dark.key + 0.3
      st.heat = 1.6
      st.slit = 1.8 + i * 0.3
      room.glow = 0.12 + i * 0.05
      room.wave(c, clock.now, 4 + i, 0.15, 10, 800)
      k.shake(0.4 + i * 0.3, 180)
      const from = s.arms
      const to = (i + 1) / of
      void clock.tween(ms * 0.55, (q) => (s.arms = from + (to - from) * q), outBack(1.6))
      bits.emit({ n: 8 + i * 4, at: at(0, 9, 4), around: 7, side: 26, up: 34, g: -10, drag: 1.2, colors: [c, INK[2]!, INK[3]!], size: [0.7, 1.7], life: [600, 1200] })
      await lub(ms * 0.76, 0.08 + i * 0.03)
      st.slit = 1
    },

    async charge(hush, squash, rank) {
      // Всё закрывается разом: ни глаз, ни щупалец, ни звука.
      s.eyes = 0
      const from = s.arms
      void clock.tween(110, (q) => (s.arms = from * (1 - q)), inQuad)
      st.lid = 0
      st.slit = 0
      k.sound({ t: 'void', ms: hush + squash, up: false })
      if (hush) {
        void k.roomTo('spread', 0.32, hush + squash)
        void k.num('key', 0.12, hush * 0.5)
        void k.roomTo('glow', 0, hush * 0.4)
        await k.roomTo('level', 0.03, hush)
      }
      void clock.tween(squash, (q) => (st.jitter = q * (0.16 + rank * 0.06)), inCubic)
      void k.num('heat', 2.4, squash, linear)
      // Сундук сжимается в себя, а не приседает.
      await k.num('squash', 0.8, squash, inCubic)
    },

    strike(_rank, tone) {
      // Все глаза разом открыты, в щели — одна светлая линия, вокруг чернота.
      st.squash = 1.14
      st.y = 0.6
      st.lid = 0.1
      st.slit = 2.4
      st.key = 0.3
      st.heat = 2.6
      room.level = 0.05
      room.glow = 0
      room.spread = 1
      s.eyes = s.fury = 1
      s.watch = 0
      tip.copy(tone)
      k.sound({ t: 'heart' })
    },

    open(rank, tone) {
      // Крышка — кубиками вверх, по своей форме, без звука взрыва.
      st.lidOff = 1
      const a = -0.42
      for (let x = 0; x < 7; x++)
        for (let y = 0; y < 4; y++)
          for (let z = 0; z < 7; z++) {
            if (x > 0 && x < 6 && z > 0 && z < 6 && y < 3) continue
            const lx = (x - 3) * 2
            const lz = (z - 3) * 2
            const wx = lx * Math.cos(a) + lz * Math.sin(a)
            const wz = -lx * Math.sin(a) + lz * Math.cos(a)
            const r = k.rnd()
            bits.one(wx, 9 + y * 2, wz, wx * (3 + r * 7), 14 + r * 46 + y * 7, wz * (2 + r * 4), 2 - r * 0.6, 260 + r * 420, r > 0.84 ? tone : r > 0.66 ? TIP[0]! : INK[1 + (Math.floor(r * 40) % 3)]!, -26, 0.9, 1.4, (r - 0.5) * 6)
          }
      room.wave(tone, clock.now, 7 + rank, 0.19, 9, 900)
      k.flare(24 + rank * 4, tone, 12)
      void clock.tween(520, (q) => (s.crown = q), outBack(1.2))
      void k.num('heat', 1.3, 600)
      void k.num('key', 0.95, 260)
      // Комната остаётся тёмной: светит только то, что вырвалось из сундука.
      room.glow = 0.55
      void k.roomTo('glow', 0.34, 900)
      void k.roomTo('level', 0.4, 900)
      void clock.tween(900, () => {}).then(() => (s.fury = 0))
      s.motes = 2
    },

    async close(ms) {
      // Крышка собирается обратно из тьмы.
      const from = s.crown
      for (let i = 0; i < 26; i++) {
        const a = k.rnd() * Math.PI * 2
        bits.send(at(Math.cos(a) * 20, 6 + k.rnd() * 24, Math.sin(a) * 16), LID_AT, ms * (0.5 + k.rnd() * 0.5), 1.8, INK[1 + (i % 3)]!)
      }
      await clock.tween(ms, (q) => (s.crown = from * (1 - q)), inQuad)
      s.crown = s.arms = 0
      s.eyes = 0.3
      st.lidOff = st.lid = 0
    },

    frame(ms, now) {
      const { air, skin } = k
      const t = now / 1000
      // Щупальца из щели: сначала наружу, потом вверх, концы — в цвет редкости.
      for (let i = 0; i < ARMS.length; i++) {
        const a = ARMS[i]!
        const grow = s.arms * a.long
        if (grow > 0.03)
          for (let j = 0; j < LINKS; j++) {
            const q = j / LINKS
            if (q > grow) break
            const out = 7 + Math.sin(q * 2.3) * 7.5
            const sway = Math.sin(t * 2.6 + a.ph + q * 5) * q * 3.4
            const w = 2.7 - q * 1.6
            skin.box(a.s * out + a.c * sway, 8.6 - Math.sin(q * 3) * 1.6 * (1 - q) + q * q * 17, a.c * out - a.s * sway, w, w, w, j > LINKS * grow - 4 ? tip : INK[1 + (j % 3)]!, a.ph + q * 2)
          }
      }
      if (s.crown > 0.03)
        for (let i = 0; i < CROWN.length; i++) {
          const a = CROWN[i]!
          for (let j = 0; j < LINKS + 4; j++) {
            const q = j / (LINKS + 4)
            if (q > s.crown) break
            const out = (4 + Math.sin(q * 2.5) * 17) * a.wide
            const sway = Math.sin(t * 1.7 + a.ph + q * 5) * q * 3
            const w = 4.6 - q * 3.2
            air.box(a.c * out + sway, 6 + q * 30 * a.long, a.s * out * 0.7 - 3, w, w, w, j > LINKS ? tip : INK[1 + (j % 3)]!, 0.3, a.c * q)
          }
        }
      // Глаза: смотрят на сундук, моргают вразнобой; на ударе распахнуты и горят редкостью.
      for (let i = 0; i < EYES.length; i++) {
        const [x, y, w0] = EYES[i]!
        const awake = clamp(s.eyes * EYES.length * 1.05 - i)
        // Вещь названа: за подписью никто не смотрит.
        if (awake <= 0 || (s.crown > 0.5 && x > 4 && y < 48)) continue
        const w = w0 * (1 + s.fury * 0.35)
        const h = steps(awake, 3) * (!s.fury && flick(i, Math.floor(now / 190 + i * 3)) > 0.93 ? 0.15 : 1)
        const z = -35 + Math.floor((x / 62) ** 2 * 2) * 8
        const look = s.watch * 0.25 - Math.sign(x) * 0.2
        const lit = s.fury ? tip : EYE[0]!
        for (let e = -1; e <= 1; e += 2) {
          const ex = x + e * w * 1.15
          const lean = e * -0.24
          // Глаз из трёх рядов: середина шире, внутри щель зрачка.
          air.box(ex, y, z, w * 1.7, w * 0.62 * h, 0.8, lit, 0, lean)
          air.box(ex, y, z + 0.1, w * 1.1, w * 1.16 * h, 0.8, lit, 0, lean)
          air.box(ex + look * w, y, z + 0.6, w * 0.34, w * 1.0 * h, 0.8, EYE[2]!, 0, lean)
        }
      }
      if (s.motes > 0 && (dust -= ms) < 0) {
        dust = 150 / s.motes
        p.set((k.rnd() - 0.5) * 60, 2, (k.rnd() - 0.3) * 30)
        bits.emit({ n: 1, at: p, around: 6, side: 3, up: 11, g: -4, swirl: 0.35, size: [0.5, 1], life: [1600, 2600], colors: [TIP[0]!, INK[3]!] })
      }
    },
  }
}
