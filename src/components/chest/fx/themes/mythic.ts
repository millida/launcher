import { Color, Vector3 } from 'three'
import { inCubic, inQuad, linear, outCubic, outQuint } from '../clock'
import { rarityRank } from '../../../shop/rarity'
import { at, cols, flick, type Acts, type Kit, type Theme } from './kit'

/**
 * Мифический: падает метеором, из углов комнаты вылетают четыре цепи и поднимают его в воздух. Игрок бьёт молнией:
 * с каждым ударом лопается цепь, по сундуку расходятся трещины, и свет из них меняет цвет. Держать стало нечем —
 * тишина, падение, и удар о землю и есть взрыв.
 */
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
const IRON = cols(['#c9d0e6', '#8f97b3', '#616a88', '#3d4460'])
const DIM = cols(['#2a2e3c', '#151824'])
const GEM = cols(['#ffe6ea', '#ff8296', '#ff2d55', '#a30f35'])
const GOLD = cols(['#fff4d6', '#ffd36a', '#e8a93a', '#a86a18'])
/** Обломки самого сундука: золото и лак. */
const HULL = cols(['#ffe48a', '#e8a93a', '#a86a18', '#8a1236', '#5c0c26', '#c2123a'])
const TAIL = cols(['#fff8e6', '#ffd36a', '#ff6a5c', '#ff2d55', '#7a0a24'])
const WHITE = new Color(1, 1, 1)
const ORBIT = 9
/** Высота, на которой сундук держат все четыре цепи. */
const HANG = 7
/** Насколько расколот после удара: последний раскалывает насквозь. */
const SPLIT = [0.3, 0.55, 0.78, 1]
const LEGEND = rarityRank('LEGENDARY')

/** Где сундук успокоится, пока его держат эти цепи: левая нижняя, правая нижняя, левая верхняя, правая верхняя. */
export function restOf(held: readonly boolean[]): { x: number; y: number; roll: number } {
  const [bl, br, tl, tr] = held
  const low = (bl ? 1 : 0) + (br ? 1 : 0)
  if (tl && tr) return low === 2 ? { x: 0, y: HANG, roll: 0 } : low ? { x: bl ? -1.4 : 1.4, y: HANG + 1.6, roll: bl ? 0.13 : -0.13 } : { x: 0, y: HANG + 3.6, roll: 0 }
  if (tr) return { x: 3.4, y: HANG + 0.5, roll: 0.42 }
  if (tl) return { x: -3.4, y: HANG + 0.5, roll: -0.42 }
  return { x: 0, y: 0, roll: 0 }
}

export function mythicActs(k: Kit): Acts {
  const { st, clock, room, bits, cam } = k
  const s = { tail: 0, ring: 0, spin: 1.2, hero: 0, dust: 0 }
  /** Маятник на цепях: место, скорость. `on` — позу ставит он, а не шаги сценария. */
  const h = { on: false, x: 0, y: 0, r: 0, t: 0, vx: 0, vy: 0, vr: 0, vt: 0, vc: 0 }
  const held = [false, false, false, false]
  let turn = 0
  const p = new Vector3()

  const crater = (n: number, power: number, tone = GEM[2]!, first = GOLD[0]!) => {
    bits.emit({ n, at: at(0, 0.8, 0), around: 10, side: 62, up: 88, g: 200, colors: STONE, size: [1.4, 3.4], life: [900, 1700] })
    room.wave(first, clock.now, power, 0.19, 18, 1100)
    room.wave(tone, clock.now + 90, power * 0.8, 0.17, 12, 1100)
  }
  const free = () => {
    h.on = false
    h.vx = h.vy = h.vr = h.vt = 0
  }
  const push = (dx: number, dy: number, dr: number, dt = 0) => {
    h.vx += dx
    h.vy += dy
    h.vr += dr
    h.vt += dt
  }
  const cut = (i: number, power: number) => {
    if (!held[i] || !k.chains) return
    held[i] = false
    const from = k.chains.snap(i, power)
    bits.emit({ n: 7, at: from, around: 1.5, tall: 2, side: 54, up: 40, g: 170, colors: IRON, size: [0.8, 1.7], life: [500, 1100] })
    bits.emit({ n: 9, at: from, around: 1, side: 70, up: 30, g: 120, colors: [WHITE, GOLD[1]!], size: [0.4, 0.8], life: [180, 420] })
    k.layer({ t: 'snap', i })
  }

  return {
    async arrive(ms) {
      const u = ms / 1120
      room.level = 0.3
      st.y = 160
      s.tail = 1
      free()
      held.fill(false)
      k.chains?.reset()
      if (k.cracks) k.cracks.k = k.cracks.ray = 0
      k.layer({ t: 'fall', ms: 470 * u })
      void k.roomTo('spread', 0.32, 200 * u)
      await clock.wait(110 * u)
      k.beam(mythic.look, 0.5)
      room.wave(GOLD[0]!, clock.now, 2, 0.14, 10, 500)
      await clock.tween(360 * u, (q) => ((st.y = 160 * (1 - q)), (st.squash = 1.16)), inQuad)
      // Удар о землю: пол поднимается кольцом, камни в воздух.
      s.tail = 0
      st.y = 0
      st.squash = 0.52
      st.lid = 0.12
      st.slit = 1.6
      room.level = 1.3
      k.layer({ t: 'land' })
      crater(26, 9)
      k.shake(2.8, 420)
      k.punch(0.09)
      k.flare(40, GOLD[0]!, 6)
      k.beam(null)
      clock.freeze(60)
      await clock.wait(1)
      void k.roomTo('level', 0.62, 260)
      void k.roomTo('glow', 0.2, 300)
      void k.num('lid', 0, 150, inQuad)
      void clock.tween(260 * u, (q) => (st.squash = 0.52 + 0.48 * outCubic(q)))
      // Цепи из четырёх углов: каждая долетает, цепляется и дёргает сундук к себе.
      const list = k.chains?.list
      await clock.wait(70 * u)
      h.on = true
      h.x = h.y = h.r = h.t = 0
      const throws = [2, 3, 0, 1].map((i, n) =>
        clock.tween(130 * u, (q) => list && (list[i]!.k = q), inQuad, n * 62 * u).then(() => {
          held[i] = true
          if (list) (list[i]!.k = 1), (list[i]!.buzz = 1.6)
          k.layer({ t: 'latch', i: n })
          const left = i % 2 ? 1 : -1
          push(left * 16, i > 1 ? 26 : -12, left * (i > 1 ? 1.1 : -0.8))
          k.shake(0.5, 110)
          bits.emit({ n: 5, at: at(left * 7, st.y + (i > 1 ? 14 : 2), 6), around: 1, side: 34, up: 26, colors: [WHITE, GOLD[1]!], size: [0.4, 0.9], life: [160, 380] })
        }),
      )
      await Promise.all(throws)
      await clock.wait(264 * u)
    },

    async knock(rarity, ms, i, of, to) {
      const c = k.toneOf(rarity)
      const last = i === of - 1
      const deep = of > 3
      const power = 1 + i * 0.6 + (last && deep ? 0.9 : 0)
      const spot = to ?? p.set(st.x + (i % 2 ? 4 : -4), st.y + 9, 8)
      const way = spot.x >= st.x ? 1 : -1
      k.tone(rarity)
      k.hit(spot, c, power)
      room.level = 1.45
      room.glow = 0.4 + i * 0.12
      k.layer({ t: 'bolt', i, of, rarity })
      // Сундук отбрасывает от удара, и он раскачивается на том, что ещё держит.
      push(-way * (34 + i * 12), -30 - i * 10, way * (2.4 + i * 0.8), -way * (1.8 + i * 0.5))
      h.vc += way * (0.16 + i * 0.05)
      for (const chain of k.chains?.list ?? []) (chain.buzz = 2 + i * 0.8), (chain.heat = Math.max(chain.heat, 0.25 + i * 0.2))
      k.flare(18 + i * 7, c, spot.y)
      bits.emit({ n: 14 + i * 7, at: spot, around: 2, tall: 3, side: 52 + i * 12, up: 44 + i * 8, g: 170, colors: [c, WHITE, GOLD[1]!], size: [0.5, 1.4], life: [280, 760] })
      bits.emit({ n: 5 + i * 3, at: spot, around: 3, tall: 4, side: 44, up: 50, colors: HULL, size: [0.9, 2], life: [500, 1100] })
      room.wave(c, clock.now, 3 + i * 1.6, 0.17, 14, 800)
      k.shake(0.9 + i * 0.6, 200 + i * 30)
      k.punch(0.02 + i * 0.012)
      if (k.cracks) {
        k.cracks.k = last ? 1 : SPLIT[i]!
        k.cracks.glow = 1.6
        void clock.tween(260, (q) => k.cracks && (k.cracks.glow = 1.6 - 0.5 * q))
        const ray = k.cracks.ray
        const want = last && deep ? 1 : 0.24 + i * 0.2
        void clock.tween(150, (q) => k.cracks && (k.cracks.ray = ray + (want - ray) * q), outCubic)
      }
      if (of > 1) {
        if (i === 0) cut(0, 1)
        else if (i === 1) cut(1, 1.1)
        else if (!deep) (cut(2, 1.3), cut(3, 1.3))
        else cut(i, 1.4)
      }
      void k.roomTo('spread', 0.32 + (0.5 * (i + 1)) / of, 140)
      st.slit = 1.1 + i * 0.3
      void clock.tween(230, (q) => (st.lid = Math.sin(q * Math.PI) * (0.12 + i * 0.05)))
      clock.freeze(32 + i * 16 + (last && deep ? 40 : 0))
      // Второй разряд — тоньше, следом темнота.
      void clock.wait(46).then(() => {
        k.boltOff()
        room.level = 0.5
      })
      void clock.wait(74).then(() => {
        k.hit(spot, c, power * 0.7, 0.55)
        room.level = 1.05
      })
      void clock.wait(112).then(() => {
        k.boltOff()
        void k.roomTo('level', deep && i === 2 ? 0.26 : 0.55, 160)
      })
      if (deep && i === 2) {
        // Должен был открыться, а повис на последней цепи: комната гаснет, камера ближе.
        k.layer({ t: 'last' })
        void k.roomTo('glow', 0.3, ms * 0.6)
        const from = cam.push
        void clock.tween(ms, (q) => (cam.push = from + (0.14 - from) * q), outCubic)
      }
      await clock.wait(ms)
    },

    async charge(hush, squash, rank) {
      const from = { x: st.x, y: st.y, r: st.roll, t: st.turn }
      free()
      k.boltOff()
      let top = from.y
      if (hush) {
        // Держать нечем, а он не падает: всё гаснет, свет втягивается в трещины.
        k.layer({ t: 'hush', ms: hush, rank })
        top = 13
        const ray = k.cracks?.ray ?? 0
        const push0 = cam.push
        void k.roomTo('groundLit', 0.1, hush * 0.5)
        void k.roomTo('glow', 0.05, hush * 0.45)
        void k.roomTo('level', 0.08, hush * 0.5)
        void k.num('key', 0.07, hush * 0.4)
        void k.num('heat', 0.12, hush * 0.4)
        void clock.tween(hush, (q) => {
          st.x = from.x * (1 - q)
          st.y = from.y + (top - from.y) * q
          st.roll = from.r * (1 - q)
          st.turn = from.t + (-0.35 - from.t) * q
          cam.push = push0 + (0.2 - push0) * q
        }, outCubic)
        await clock.tween(hush, (q) => {
          if (!k.cracks) return
          k.cracks.ray = ray * (1 - outCubic(q))
          // Биение изнутри, каждое чаще прошлого.
          k.cracks.glow = 0.75 + 0.9 * Math.max(0, Math.sin(q * q * 19)) ** 3
          st.jitter = q > 0.55 ? (q - 0.55) * (0.5 + rank * 0.12) : 0
        }, linear)
      }
      // Перед большим взрывом — полная тишина: падение без единого звука.
      if (rank < LEGEND) k.layer({ t: 'drop', ms: squash })
      st.jitter = 0
      const x = st.x
      const r = st.roll
      const v = st.turn
      const push1 = cam.push
      await clock.tween(squash, (q) => {
        const e = inCubic(q)
        st.y = top * (1 - e)
        st.x = x * (1 - e)
        st.roll = r * (1 - e)
        st.turn = v * (1 - e)
        st.squash = 1 + 0.2 * e
        cam.push = push1 * (1 - e)
      }, linear)
    },

    strike(rank, tone) {
      st.x = st.y = st.roll = st.turn = 0
      room.groundLit = 1.6
      room.spread = 1
      k.chains?.blow(rank >= LEGEND ? 2.4 : 1.4, rank >= LEGEND)
      held.fill(false)
      k.flare(44 + rank * 6, tone, 10)
      crater(20 + rank * 4, 7 + rank, tone, tone)
      if (rank < LEGEND) return
      // Легендарное и выше не помещается: сундук разлетается целиком.
      st.gone = 1
      for (let i = 0; i < 64; i++) {
        const a = k.rnd() * Math.PI * 2
        const y = 1 + k.rnd() * 15
        const far = 4 + k.rnd() * 5
        // Рвануло и увязло в воздухе: быстрый старт и сильное сопротивление, иначе взрыв похож на осыпь.
        const v = 70 + k.rnd() * 210
        bits.one(Math.cos(a) * far, y, Math.sin(a) * far, Math.cos(a) * v, 40 + k.rnd() * 190 + y * 4, Math.sin(a) * v * (a < Math.PI ? 0.1 : 1), 0.9 + k.rnd() ** 2 * 3.2, 1000 + k.rnd() * 900, HULL[i % HULL.length]!, 130, 3.6, 0, (k.rnd() - 0.5) * 16)
      }
    },

    open(rank, _tone) {
      void clock.tween(620, (q) => ((s.hero = q), (s.ring = q), (s.spin = 6 - 5 * q)), outQuint)
      if (rank < LEGEND) void k.roomTo('groundLit', 0.7, 700)
      void k.num('heat', 1.2, 600)
      if (rank < LEGEND && k.cracks) {
        // Сундук выстоял: трещины остывают.
        const g = k.cracks.glow
        void clock.tween(700, (q) => k.cracks && (k.cracks.glow = g + (0.6 - g) * q))
      }
    },

    async close(ms) {
      room.groundLit = 1
      const ring = s.ring
      st.gone = 0
      void clock.tween(ms, (q) => (s.ring = ring * (1 - q)))
      if (k.cracks) (k.cracks.k = 0), (k.cracks.ray = 0)
      // Те же цепи снова держат его: следующая награда начинается с целого сундука.
      k.chains?.reset(1)
      held.fill(true)
      h.x = h.r = h.t = 0
      h.y = 0
      h.vy = 40
      h.on = true
      await k.num('lid', 0, ms, inQuad)
    },

    frame(ms, now) {
      const { air } = k
      const dt = Math.min(0.034, ms / 1000)
      const beat = Math.floor(now / 60)
      turn += dt * s.spin
      if (h.on && dt > 0) {
        const all = held.every(Boolean)
        const n = held.filter(Boolean).length
        const to = n && !all && !(k.cracks?.k ?? 0) ? { x: 0, y: (HANG * n) / 4, roll: 0 } : restOf(held)
        // Чем меньше цепей, тем мягче держат и дольше качает.
        const stiff = 60 + n * 45
        const damp = 3.4 + n * 1.5
        h.vx += ((to.x - h.x) * stiff - h.vx * damp) * dt
        h.vy += ((to.y - h.y) * stiff - h.vy * damp) * dt
        h.vr += ((to.roll - h.r) * stiff * 0.8 - h.vr * damp * 0.8) * dt
        h.vt += ((0 - h.t) * 70 - h.vt * 5) * dt
        h.x += h.vx * dt
        h.y = Math.max(0, h.y + h.vy * dt)
        h.r += h.vr * dt
        h.t += h.vt * dt
        st.x = h.x
        st.y = h.y
        st.roll = h.r
        st.turn = h.t
      }
      if (dt > 0) {
        h.vc += (-cam.roll * 210 - h.vc * 13) * dt
        cam.roll += h.vc * dt
      }
      if (s.tail > 0 && st.y > 1)
        for (let i = 0; i < 24; i++) {
          const q = i / 24
          const w = (10 - q * 8) * (0.7 + flick(i, beat) * 0.5)
          air.box((flick(i, beat + 3) - 0.5) * (7 - q * 5), st.y + 18 + q * 60, (flick(i, beat + 9) - 0.5) * 6, w * 0.5, 6 + (1 - q) * 4, w * 0.5, TAIL[Math.min(4, Math.floor(q * 5))]!)
        }
      // Скобы, за которые держат цепи.
      if (k.chains && st.gone < 1)
        for (let i = 0; i < 4; i++) {
          const c = k.chains.list[i]!
          if (c.k < 1 || c.loose) continue
          const { x, y, z } = c.hook
          const dark = st.key < 0.5
          k.skin.box(x, y, z, 1.6, 3.4, 3.4, dark ? DIM[1]! : IRON[2]!)
          k.skin.box(x + Math.sign(x) * 0.7, y, z, 1.2, 2, 2, dark ? DIM[0]! : IRON[0]!)
        }
      if (s.ring > 0.02)
        // Кристаллы ходят позади вещи: лицо открыто.
        for (let i = 0; i < ORBIT; i++) {
          const a = turn + (i / ORBIT) * Math.PI * 2
          const far = 21 * s.ring
          const y = 9 + Math.sin(turn * 1.3 + i * 1.9) * 3.2 + s.hero * (19 + Math.sin(a) * -7)
          const x = Math.cos(a) * far
          const z = Math.sin(a) * far * 0.3 - s.hero * 6
          const g = (2.6 + flick(i, 4) * 1.2) * Math.min(1, s.ring * 1.4)
          air.box(x, y, z, g, g, 1.8, GEM[3]!, 0, 0.785)
          air.box(x, y, z + 0.2, g * 0.72, g * 0.72, 1.9, GEM[2]!, 0, 0.785)
          air.box(x - g * 0.12, y + g * 0.12, z + 0.4, g * 0.3, g * 0.3, 2, GEM[0]!, 0, 0.785)
        }
    },
  }
}
