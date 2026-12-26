import { inQuad, linear, outBack, outCubic } from '../clock'
import { at, cols, flick, type Acts, type Kit, type Theme } from './kit'
import { bump, crouch, lull, settle } from './moves'

/** Уют: вечер, тёплые окна, за ними снег. Подарок мягко приземляется, лента разматывается с каждым толчком; крышка хлопает — бумага и ленты вокруг вещи. */
export const cozy: Theme = {
  look: { tone: '#ffb45c', spark: ['#fff9e0', '#ffd98a', '#93e06d', '#f2595a'], beam: ['#fff3d2', '#ffb45c'] },
  rock: '#5a4334',
  ground: 'snow',
  groundA: '#8a4a34',
  groundB: '#c9764a',
  reach: 0.96,
  key: 1.05,
  sky: '#ffe2c4',
  sun: '#ffe9c8',
  bang: true,
}

const WOOD = cols(['#7d5a30', '#5a3b1e'])
const GLOW = cols(['#ffd98a', '#ffc56a', '#fff0c2'])
const SNOW = cols(['#ffffff', '#d6ecff'])
const RIBBON = cols(['#f2595a', '#d5333f', '#a81f2e'])
const PAPER = cols(['#93e06d', '#57ab3c', '#fff9e0', '#f2595a', '#ffd45e'])

export function cozyActs(k: Kit): Acts {
  const { st, clock, room, bits } = k
  const s = { roll: 0, fly: 0, lamp: 1, bounce: 0 }

  return {
    async arrive(ms) {
      room.level = 0.85
      void k.roomTo('spread', 1, ms * 0.8)
      // Две мягкие посадки: коробка лёгкая.
      await clock.tween(ms * 0.42, (q) => ((st.y = 52 * (1 - q)), (st.roll = (1 - q) * 0.25)), inQuad)
      st.roll = 0
      st.squash = 0.74
      k.sound({ t: 'pop', k: 0.6 })
      k.shake(0.4, 120)
      room.wave(GLOW[0]!, clock.now, 2.5, 0.13, 16, 800)
      await clock.tween(ms * 0.34, (q) => ((st.y = Math.sin(q * Math.PI) * 7), (st.squash = 0.74 + 0.32 * outCubic(q))), linear)
      st.y = 0
      st.squash = 0.84
      k.sound({ t: 'pop', k: 0.8 })
      void k.roomTo('glow', 0.3, 200)
      await k.num('squash', 1, ms * 0.24, outBack(3))
    },

    async knock(rarity, ms, i, of) {
      const from = s.roll
      await bump(k, rarity, ms, i, of, {
        high: 4 + i * 1.2, roll: 0.12,
        hit: () => {
          k.sound({ t: 'pop', k: 0.9 + i * 0.15 })
          void clock.tween(ms * 0.6, (q) => (s.roll = from + ((i + 1) / of - from) * q), outCubic)
          bits.emit({ n: 6 + i * 2, at: at(0, 16, 3), around: 5, side: 24, up: 34, g: 60, drag: 1, flat: [1.2, 0.16, 0.8], size: [0.9, 1.6], life: [600, 1100], colors: PAPER })
        },
      })
    },

    async charge(hush, squash, rank) {
      void clock.tween(Math.max(80, hush), (q) => (s.lamp = 1 - q * 0.75))
      // Коробка надувается: вот-вот хлопнет.
      const puff = Math.min(120, hush)
      await lull(k, hush - puff, 0.2)
      if (puff) await clock.tween(puff, (q) => (st.squash = 1 + Math.sin(q * Math.PI) * 0.08), linear)
      await crouch(k, squash, rank, 0.7)
    },

    strike(rank) {
      s.lamp = 1.2
      s.roll = 1
      st.lidUp = 3
      k.sound({ t: 'pop', k: 1.7 })
      // Единственный ящик, где хлопушка к месту: обёрточная бумага.
      bits.emit({ n: 26 + rank * 5, at: at(0, 13, 2), around: 5, side: 62, up: 84, g: 74, drag: 1.1, flat: [1.3, 0.16, 0.9], size: [1, 2], life: [1000, 1900], colors: PAPER })
    },

    open() {
      settle(k, 1)
      s.lamp = 1
      void clock.tween(560, (q) => ((st.lidUp = 3 + 66 * q), (st.lidRoll = q * 1.8), (st.lidBack = q * 24)), outCubic).then(() => (st.lidOff = 1))
      void clock.tween(800, (q) => (s.fly = q), outCubic)
    },

    async close(ms) {
      st.lidOff = st.lidRoll = st.lidBack = st.lid = 0
      const from = s.fly
      await clock.tween(ms, (q) => ((st.lidUp = 46 * (1 - q)), (s.fly = from * (1 - q))), inQuad)
      st.lidUp = 0
      s.roll = 0
    },

    frame(_ms, now) {
      const { air, skin } = k
      const t = now / 1000
      const warm = GLOW[flick(1, Math.floor(now / 170)) > 0.8 ? 0 : s.lamp > 0.6 ? 2 : 1]!
      for (let e = -1; e <= 1; e += 2) {
        const x = e * 36
        const z = -30
        // Окно: тёмное небо, снег, рама и подоконник с сугробом; светится сама рама от лампы на полке.
        air.box(x, 33, z - 1, 20, 24, 0.8, WINTER)
        for (let i = 0; i < 9; i++) {
          const y = 44 - ((t * (5 + (i % 3) * 2) + i * 5.3) % 22)
          air.box(x - 8 + ((i * 3.7 + Math.sin(t + i) * 1.2 + 20) % 16), y, z - 0.4, 1.2, 1.2, 0.6, SNOW[i % 2]!)
        }
        for (let b = -1; b <= 1; b++) {
          air.box(x + b * 10, 33, z + 0.4, b ? 2.4 : 1.4, 26, 1.6, WOOD[0]!)
          air.box(x, 33 + b * 12, z + 0.5, 22, b ? 2.4 : 1.4, 1.6, WOOD[0]!)
        }
        air.box(x, 19.4, z + 2, 25, 2, 5, WOOD[1]!)
        air.box(x, 21, z + 1.6, 19, 1.4, 3, SNOW[0]!)
        // Фонарик на подоконнике.
        air.box(x + e * -6, 23.6, z + 3.4, 3.6, 4.6, 3.6, s.lamp > 0.3 ? warm : WOOD[1]!)
        air.box(x + e * -6, 26.4, z + 3.4, 4.4, 1, 4.4, WOOD[1]!)
      }
      // Лента: сползает с крышки на пол, а после хлопка вьётся вокруг вещи.
      if (s.roll > 0 && s.fly < 0.02)
        for (let e = -1; e <= 1; e += 2)
          for (let i = 0; i < 8; i++) {
            const q = i / 8
            if (q > s.roll) break
            const down = Math.min(1, q * 2)
            const out = 7.8 + Math.max(0, q - 0.5) * 22
            skin.box(e * (out + Math.sin(i * 1.7) * 0.6), Math.max(0.6, 13 - down * 13) + Math.sin(i * 2.2) * 0.5, 4 + Math.sin(i) * 2, 2.6, q < 0.5 ? 3.4 : 0.7, 2, RIBBON[i % 2]!, 0, e * 0.2)
          }
      if (s.fly > 0.02)
        for (let h = 0; h < 2; h++)
          for (let i = 0; i < 20; i++) {
            const q = i / 20
            const a = h * Math.PI + q * 6.6 + t * 1.1
            const far = (9 + q * 9) * s.fly
            const z = Math.sin(a) * far * 0.6 - 4
            // Перед лицом вещи лента не проходит.
            if (z > 2 && q > 0.25) continue
            air.box(Math.cos(a) * far, 10 + q * 36 * s.fly, z, 3.4, 1.9, 0.8, RIBBON[(i + h) % 3]!, -a + 1.57, 0.32)
          }
    },
  }
}
const WINTER = cols(['#1d3557'])[0]!
