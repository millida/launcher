import { Color } from 'three'
import { inCubic, inQuad, linear, outBack, outCubic, outQuint } from '../clock'
import { at, cols, flick, steps, type Acts, type Kit, type Theme } from './kit'

/** Пламя: сундук падает метеором, замок раскаляется и стекает, крышку срывает столбом огня, угли летят в экран. */
export const flame: Theme = {
  look: { tone: '#ff6a1a', spark: ['#fff0b0', '#ffae2b', '#ff6a1a', '#c2330c'], beam: ['#ffe08a', '#ff7a1f'] },
  rock: '#3d2a28',
  ground: 'lava',
  groundA: '#d8420f',
  groundB: '#ffb43a',
  reach: 0.84,
  key: 1,
  sky: '#ffd9c2',
  sun: '#ffe6cc',
  bang: true,
}

const FIRE = cols(['#fff3b8', '#ffd04a', '#ff9a24', '#f2571a', '#b32a10', '#4a1c18'])
const HOT = cols(['#5a5560', '#7d2f1c', '#d8420f', '#ff8a1f', '#ffd04a', '#fff6cf'])
const EMBER = cols(['#ffe28a', '#ffae2b', '#ff6a1a', '#d8420f'])
/** Метеор летит из дальнего левого угла: хвост виден весь путь. */
const FROM = [-66, 36, -22] as const
const SMOKE = cols(['#2b2023', '#3a2b2c', '#1c1518'])
/** Огонь по кромке открытого сундука: места по кругу. */
const RIM = Array.from({ length: 14 }, (_, i) => {
  const a = (i / 14) * Math.PI * 2
  const k = 5.9 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)))
  return [Math.cos(a) * k, Math.sin(a) * k] as const
})
/** Замок по кубикам: место, ширина, высота и насколько он холоднее середины. */
const LOCK: [number, number, number, number, number][] = [[-1.05, 8.9, 2, 2, 1], [1.05, 8.9, 2, 2, 2], [-1.05, 6.9, 2, 2, 2], [1.05, 6.9, 2, 2, 1], [0, 5.4, 4.2, 1, 2], [0, 7.9, 1.6, 2, 0]]

export function flameActs(k: Kit): Acts {
  const { st, clock, room, bits } = k
  const s = { tail: 0, heat: 0, melt: 0, jet: 0, rim: 0, pillar: 0, embers: 0 }
  const lock = k.bone('lock')
  let spit = 0

  const crackle = (n: number, up: number, side = 34) => bits.emit({ n, at: at(0, 9, 5), around: 6, side, up, g: 120, size: [0.6, 1.5], life: [420, 1000], colors: EMBER })

  return {
    async arrive(ms) {
      s.tail = 1
      st.heat = 1.6
      room.level = 0.35
      k.sound({ t: 'fire', k: 0.5, ms: ms + 200 })
      await clock.tween(ms * 0.56, (q) => {
        st.x = FROM[0] * (1 - q)
        st.y = FROM[1] * (1 - q)
        st.z = FROM[2] * (1 - q)
        st.roll = (1 - q) * -0.7
        // Пол светлеет раньше удара: огонь уже близко.
        room.glow = q * q * 0.7
      }, (q) => q ** 1.35)
      st.x = st.y = st.z = st.roll = 0
      st.squash = 0.62
      s.tail = 0
      st.slit = 1.6
      st.lid = 0.18
      room.level = 1.1
      room.wave(EMBER[2]!, clock.now, 7, 0.17, 14, 800)
      k.flare(34, EMBER[1]!, 5)
      k.sound({ t: 'slam', rank: 1 })
      k.shake(1.8, 300)
      k.punch(0.06)
      crackle(30, 78, 50)
      bits.emit({ n: 12, at: at(4, 0.8, 0), around: 9, side: 48, up: 60, g: 190, colors: SMOKE, size: [1.4, 2.8], life: [700, 1200] })
      void k.roomTo('level', 0.75, 260)
      void k.roomTo('glow', 0.35, 360)
      void k.roomTo('spread', 0.5, 300)
      void k.num('lid', 0, 170, inQuad)
      void k.num('heat', 0.9, 400)
      await k.num('squash', 1, ms * 0.44, outBack(3))
    },

    async knock(rarity, ms, i, of) {
      const c = k.toneOf(rarity)
      await k.num('squash', 0.86, ms * 0.26, outCubic)
      k.sound({ t: 'hit', i, last: false })
      k.sound({ t: 'up', rarity })
      k.sound({ t: 'fire', k: 0.35 + i * 0.12, ms: 260 })
      k.tone(rarity)
      room.glow = 0.3 + i * 0.07
      st.slit = 1.4 + i * 0.25
      s.heat = (i + 1) / (of + 0.6)
      s.jet = 1
      void k.roomTo('spread', 0.6 + (0.4 * (i + 1)) / of, ms * 0.6)
      room.groundLit = 1.5
      crackle(10 + i * 5, 56 + i * 8)
      bits.emit({ n: 7, at: at(0, 10, 6), around: 4, side: 24, up: 40 + i * 8, colors: [c, new Color(1, 1, 1)], size: [0.7, 1.4], life: [420, 820] })
      // Крышку выбивает паром: она стучит, сундук почти не прыгает — он тяжёлый.
      await clock.tween(ms * 0.52, (q) => {
        const hop = Math.abs(Math.sin(q * Math.PI * 2)) * (1 - q * 0.45)
        st.lid = hop * (0.3 + i * 0.09)
        st.y = hop * (1.4 + i * 0.5)
        st.squash = 1 + hop * 0.07
        st.roll = Math.sin(q * Math.PI * 2) * 0.05
        s.jet = 1 - q
      })
      st.y = st.roll = st.lid = s.jet = 0
      st.squash = 0.88
      room.wave(c, clock.now, 3 + i, 0.14, 14, 800)
      k.shake(0.35 + i * 0.25, 160)
      st.slit = 0.6
      room.groundLit = 1
      room.glow *= 0.75
      await k.num('squash', 1, ms * 0.22, outBack(2.4))
    },

    async charge(hush, squash, rank) {
      const cold = s.heat
      void clock.tween(Math.max(90, hush || squash * 0.5), (q) => (s.heat = cold + (1 - cold) * q))
      if (hush) {
        // Огонь уходит внутрь: пол гаснет, сундук накаляется добела.
        void k.roomTo('groundLit', 0.12, hush * 0.7)
        void k.roomTo('glow', 0.05, hush * 0.6)
        void k.num('heat', 2.6, hush + squash, linear)
        await k.roomTo('level', 0.12, hush)
      } else void k.num('heat', 2, squash, linear)
      k.sound({ t: 'charge', ms: squash })
      // Замок стекает.
      void clock.tween(squash, (q) => (s.melt = q), inQuad)
      void clock.tween(squash, (q) => (st.jitter = q * (0.25 + rank * 0.12)), inCubic)
      await k.num('squash', 0.72, squash, outCubic)
    },

    strike(rank) {
      st.lid = 0.5
      st.lidUp = 2.5
      st.heat = 1.5
      s.melt = 1
      s.pillar = 0.35
      room.groundLit = 1.4
      room.spread = 1
      k.sound({ t: 'fire', k: 1, ms: 900 })
      crackle(14 + rank * 4, 90, 60)
    },

    open(rank) {
      // Крышку срывает и уносит вверх кувырком.
      void clock.tween(620, (q) => ((st.lidUp = 2.5 + 92 * q), (st.lidTurn = q * 9), (st.lidRoll = q * 1.6), (st.lidBack = q * 26)), outCubic).then(() => (st.lidOff = 1))
      void clock.tween(150, (q) => (s.pillar = 0.35 + 0.65 * q), outQuint).then(() => clock.tween(900, (q) => (s.pillar = 1 - q), inQuad))
      void clock.tween(260, (q) => (s.rim = q), outBack(2))
      void k.num('heat', 1.1, 700)
      void k.roomTo('groundLit', 0.9, 900)
      s.embers = 1
      // Угли в экран.
      bits.emit({ n: 7 + rank * 3, at: at(0, 14, 10), around: 7, side: 30, up: 46, fore: 92, g: 60, size: [0.7, 1.5], life: [420, 640], colors: EMBER })
      bits.emit({ n: 12, at: at(0, 16, -4), around: 6, side: 26, up: 70, g: 40, drag: 1.4, size: [1.6, 3], life: [700, 1300], colors: SMOKE })
    },

    async close(ms) {
      // Крышка возвращается сверху и захлопывает огонь.
      s.pillar = s.embers = s.melt = s.heat = 0
      st.lidOff = st.lidTurn = st.lidRoll = st.lidBack = st.lid = 0
      await clock.tween(ms, (q) => ((st.lidUp = 60 * (1 - q)), (s.rim = 1 - q)), inQuad)
      st.lidUp = s.rim = 0
    },

    frame(ms, now) {
      const beat = Math.floor(now / 70)
      const { air, skin } = k
      if (lock) lock.visible = s.heat <= 0
      if (s.heat > 0 && s.melt < 1) {
        // Замок из кубиков поверх нарисованного: цвет железа по нагреву, капли ползут вниз.
        const h = steps(s.heat, 5) * 5
        for (let i = 0; i < LOCK.length; i++) {
          const [x, y, w, t, cool] = LOCK[i]!
          const run = s.melt * (3 + flick(i, 1) * 5)
          const y1 = Math.max(0.4, y - run)
          skin.box(x, y1, cool ? 8.2 : 8.6, w * (1 - s.melt * 0.3), t * (1 - s.melt * 0.45), 2, HOT[Math.min(5, Math.max(0, Math.floor(h) + 1 - cool))]!)
        }
        if (s.melt > 0.05 && beat % 2) skin.box(((beat % 3) - 1) * 1.4, 3 - (beat % 4) * 0.6, 8.4, 0.9, 1.4, 0.9, HOT[4]!)
      }
      if (s.tail > 0)
        // Хвост метеора: огонь к голове, дым к концу.
        for (let i = 0; i < 34; i++) {
          const q = i / 34
          const w = (11 - q * 8) * (0.65 + flick(i, beat) * 0.55)
          const far = 4 + q * 46
          const loose = 9 - q * 6
          air.box(st.x - 0.84 * far + (flick(i, beat + 3) - 0.5) * loose, st.y + 9 + 0.46 * far + (flick(i, beat + 5) - 0.5) * loose, st.z - 0.28 * far + (flick(i, beat + 9) - 0.5) * loose, w * 0.6, w * 0.6, w * 0.6, FIRE[Math.min(5, Math.floor(q * 5 + flick(i, beat) * 1.4))]!, i)
        }
      if (s.jet > 0)
        for (let i = 0; i < 9; i++) {
          const x = -6 + i * 1.5
          const h = (2 + flick(i, beat) * 7) * steps(s.jet, 4)
          skin.box(x, 8.6 + h / 2, 7.4 + h * 0.3, 1.3, h, 1.3, FIRE[1 + (i % 3)]!)
        }
      if (s.rim > 0)
        for (let i = 0; i < RIM.length; i++) {
          const [x, z] = RIM[i]!
          const h = (2.4 + flick(i, beat) * 4.6) * s.rim
          skin.box(x, 8 + h * 0.3, z, 2.2, h * 0.6, 2.2, FIRE[3]!)
          skin.box(x * 0.97, 8 + h * 0.7, z * 0.97, 1.5, h * 0.5, 1.5, FIRE[2]!)
          skin.box(x * 0.94, 8 + h * 1.05, z * 0.94, 0.9, h * 0.35, 0.9, FIRE[1]!)
        }
      if (s.pillar > 0.02) {
        // Столб: ядро белое и ровное, снаружи рвутся языки от жёлтого к дыму.
        const t = now / 1000
        const wide = steps(s.pillar, 5)
        for (let i = 0; i < 9; i++) {
          const w = 5.2 * wide * (0.85 + flick(i, beat) * 0.3) * (1 - i * 0.05)
          air.box((flick(i, beat + 2) - 0.5) * 1.2, 11 + i * 7, -3, w, 7.6, w, FIRE[i < 2 ? 0 : 1]!, i * 0.3)
        }
        for (let c = 0; c < 9; c++)
          for (let i = 0; i < 9; i++) {
            const q = (i / 9 + t * 1.7 + flick(c, 7)) % 1
            const a = c * 0.698 + q * 2.6 + t * 1.6
            const far = 3.4 + q * 6.5 + flick(c, 3) * 1.6
            const w = (4.2 - q * 2.6) * wide * (0.6 + flick(i + c * 9, beat) * 0.7)
            air.box(Math.cos(a) * far, 9 + q * 62, Math.sin(a) * far * 0.8 - 3, w, w * 2.1, w, FIRE[Math.min(5, 2 + Math.floor(q * 3 + flick(c, i) * 1.2 + (1 - s.pillar)))]!, a)
          }
      }
      if (s.embers > 0 && (spit -= ms) < 0) {
        spit = 110
        bits.emit({ n: 1, at: at(0, 10, 0), around: 8, side: 7, up: 26, g: -8, drag: 0.5, size: [0.6, 1.1], life: [1300, 2300], colors: EMBER })
      }
    },
  }
}
