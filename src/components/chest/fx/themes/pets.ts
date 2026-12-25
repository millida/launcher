import { inQuad, linear, outBack, outCubic } from '../clock'
import { at, clamp, cols, flick, type Acts, type Kit, type Theme } from './kit'
import { bump, crouch, hops, lull, settle } from './moves'

/** Питомцы: ящик прискакал сам, внутри скребутся; из щели лапа, потом глаза, потом вся мордочка — и она же смотрит на вещь. */
export const pets: Theme = {
  look: { tone: '#ffc93d', spark: ['#fff3c8', '#ffc93d', '#ff9a3d', '#8a4c12'], beam: ['#fff0c0', '#ffc93d'] },
  rock: '#4a4038',
  ground: 'paws',
  groundA: '#d08a2a',
  groundB: '#ffd98a',
  reach: 1,
  key: 1.05,
  sky: '#fff0dc',
  sun: '#fff2d8',
  bang: true,
}

const FUR = cols(['#ffb347', '#f08c2e', '#fff3df', '#ff9ab0', '#2a1a12', '#8fe07a', '#ffffff'])
const HEART = cols(['#ff5c7c', '#ff9ab0'])
const STRAW = cols(['#ffd98a', '#d9a441', '#b4761c'])

export function petsActs(k: Kit): Acts {
  const { st, clock, room, bits } = k
  /** peek: 0 — спрятался, 0,45 — глаза над краем, 1 — вся голова. */
  const s = { paw: 0, swipe: 0, peek: 0, look: 0, love: 0, up: 0 }
  const straw = (n: number) => bits.emit({ n, at: at(0, 10, 5), around: 5, side: 28, up: 44, g: 120, flat: [0.4, 1.8, 0.4], size: [0.9, 1.5], life: [600, 1100], colors: STRAW })

  return {
    async arrive(ms) {
      room.level = 0.95
      void k.roomTo('spread', 0.6, ms)
      await hops(k, ms, {
        from: -42, n: 3, high: 8, roll: 0.16,
        land: (i) => {
          k.sound({ t: 'pop', k: 0.6 + i * 0.12 })
          k.shake(0.35, 110)
          room.wave(STRAW[0]!, clock.now, 2, 0.12, 12, 500)
        },
      })
      void k.roomTo('glow', 0.2, 200)
    },

    async knock(rarity, ms, i, of) {
      // С конца: последней всегда выглядывает мордочка.
      const act = of - 1 - i
      if (act >= 2) {
        // Скребётся: лапа дважды бьёт из щели.
        k.sound({ t: 'scratch' })
        void clock.tween(ms * 0.8, (q) => ((s.paw = Math.sin(q * Math.PI)), (s.swipe = Math.sin(q * Math.PI * 4))), linear).then(() => (s.paw = 0))
        await bump(k, rarity, ms, i, of, { high: 1.6, lid: 0.42, roll: 0.12, hit: () => straw(5 + i * 2) })
        return
      }
      const to = act ? 0.5 : 0.92
      k.sound({ t: 'scratch' })
      void clock.tween(ms * 0.3, (q) => (s.peek = to * q), outBack(1.8)).then(() =>
        clock.tween(ms * 0.42, (q) => (s.look = Math.sin(q * Math.PI * 2)), linear).then(() => clock.tween(ms * 0.2, (q) => (s.peek = to * (1 - q)), inQuad)),
      )
      const c = k.toneOf(rarity)
      k.tone(rarity)
      k.sound({ t: 'up', rarity })
      room.glow = 0.34 + i * 0.08
      room.groundLit = 1.4
      st.slit = 1.3 + i * 0.25
      void k.roomTo('spread', 0.6 + (0.4 * (i + 1)) / of, ms * 0.5)
      room.wave(c, clock.now, 2.5 + i, 0.14, 14, 700)
      straw(4 + i * 2)
      await clock.tween(ms * 0.9, (q) => {
        const h = Math.min(1, Math.sin(q * Math.PI) * 1.7)
        st.lid = h * (act ? 0.5 : 0.85)
        st.squash = 1 + Math.sin(q * Math.PI * 3) * 0.035
        st.roll = Math.sin(q * Math.PI * 2) * 0.05
      }, linear)
      st.lid = st.roll = s.look = 0
      st.squash = 0.88
      st.slit = 0.6
      room.groundLit = 1
      k.sound({ t: 'pop', k: 0.5 })
      k.shake(0.4 + i * 0.15, 130)
      await k.num('squash', 1, ms * 0.1, outBack(2.4))
    },

    async charge(hush, squash, rank) {
      // Затих… и завилял всем сундуком.
      await lull(k, hush, 0.2)
      void clock.tween(squash * 0.9, (q) => (st.roll = Math.sin(q * Math.PI * 7) * 0.1 * q), linear).then(() => (st.roll = 0))
      await crouch(k, squash, rank)
    },

    strike() {
      straw(22)
      s.peek = 0.3
    },

    open() {
      settle(k)
      s.love = 0.001
      void clock.tween(380, (q) => (s.peek = 0.3 + 0.95 * q), outBack(2)).then(() => clock.tween(300, (q) => (s.up = q), outCubic))
    },

    async close(ms) {
      const from = s.peek
      s.love = s.up = 0
      await clock.tween(ms, (q) => ((s.peek = from * (1 - q)), (st.lid = 1.86 * (1 - q))), inQuad)
    },

    frame(ms, now) {
      const { skin, air } = k
      if (s.paw > 0.02) {
        const x = 2.4 + s.swipe * 3
        const out = 6.4 + s.paw * 4.4
        skin.box(x, 9.4 - s.paw * 0.8, out - 2.4, 2.8, 2.6, 5, FUR[0]!, s.swipe * 0.35)
        skin.box(x + s.swipe * 0.8, 9 - s.paw * 0.8, out + 0.4, 3.4, 2.8, 1.8, FUR[2]!, s.swipe * 0.35)
        for (let i = -1; i <= 1; i++) skin.box(x + s.swipe * 0.8 + i, 7.9 - s.paw * 0.8, out + 1.4, 0.5, 1, 0.6, FUR[4]!)
      }
      if (s.peek > 0.02) {
        const y = 4.2 + s.peek * 8.6
        const x = s.look * 1.7
        const z = 2.6 + s.up * 1.2
        const turn = s.look * 0.4
        const nod = -0.42 * s.up
        const f = z + 4
        const blink = flick(3, Math.floor(now / 160)) > 0.94 ? 0.2 : 1
        skin.box(x, y, z, 9, 7.6, 7.4, FUR[0]!, turn, 0, nod)
        skin.box(x, y + 3, z + 0.1, 3, 1.8, 7.6, FUR[1]!, turn, 0, nod)
        for (let e = -1; e <= 1; e += 2) {
          skin.box(x + e * 3.1, y + 4.9 + s.up * 0.6, z - 0.6, 2.7, 2.8, 1.8, FUR[0]!, turn, 0, nod)
          skin.box(x + e * 3.1, y + 4.7 + s.up * 0.8, z + 0.2, 1.3, 1.7, 1.2, FUR[3]!, turn, 0, nod)
          // Глаза большие: зелёный круг, зрачок, блик.
          const ex = x + e * 2.4 + turn * 1.2
          const ey = y + 0.7 + s.up * 1.4
          skin.box(ex, ey, f, 2.1, 2.3 * blink, 0.7, FUR[5]!, turn, 0, nod)
          skin.box(ex + s.look * 0.4, ey + s.up * 0.3, f + 0.3, 1.1, 1.8 * blink, 0.6, FUR[4]!, turn, 0, nod)
          if (blink === 1) skin.box(ex + 0.4 + s.look * 0.4, ey + 0.6, f + 0.6, 0.6, 0.6, 0.5, FUR[6]!, turn, 0, nod)
          skin.box(x + e * 5.4 + turn, y - 1.2 + s.up, f - 0.6, 3, 0.35, 0.3, FUR[6]!, turn, e * 0.12)
          // Лапы на краю сундука, когда вылез.
          if (s.peek > 0.7) skin.box(e * 5.2, 8.9, 7.2, 2.6, 2, 2.8, FUR[2]!)
        }
        skin.box(x + turn * 1.4, y - 1.5 + s.up * 1.2, f + 0.2, 3.6, 2, 1.2, FUR[2]!, turn, 0, nod)
        skin.box(x + turn * 1.6, y - 0.8 + s.up * 1.4, f + 0.9, 1.2, 0.9, 0.7, FUR[3]!, turn, 0, nod)
      }
      if (s.love > 0) {
        s.love += ms / 2600
        for (let i = 0; i < 4; i++) {
          const q = (s.love + i * 0.25) % 1
          if (s.love < i * 0.25) continue
          const x = (i % 2 ? 1 : -1) * (13 + i * 1.6) + Math.sin(q * 7 + i) * 1.6
          const y = 13 + q * 26
          const w = 1.9 * clamp(q * 6) * (q > 0.86 ? 0.5 : 1)
          const c = HEART[i % 2]!
          air.box(x - w * 0.62, y + w * 0.5, 6, w * 1.15, w * 1.15, 1, c)
          air.box(x + w * 0.62, y + w * 0.5, 6, w * 1.15, w * 1.15, 1, c)
          air.box(x, y - w * 0.12, 6, w * 1.7, w * 1.7, 0.98, c, 0, 0.785)
        }
      }
    },
  }
}
