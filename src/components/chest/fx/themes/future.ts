import { Color } from 'three'
import { inQuad, linear, outBack, outCubic, outQuint } from '../clock'
import { at, cols, flick, steps, type Acts, type Kit, type Theme } from './kit'
import { lull, settle } from './moves'

/** Будущее: сундук собирается из голограммы по кубу, лазер снимает с него редкость кольцом, крышка расходится на четыре плиты. */
export const future: Theme = {
  look: { tone: '#1fb6ff', spark: ['#eafaff', '#9be8ff', '#1fb6ff', '#0f6fb0'], beam: ['#d8f6ff', '#1fb6ff'] },
  rock: '#27344a',
  ground: 'grid',
  groundA: '#0f7fc0',
  groundB: '#9be8ff',
  reach: 0.92,
  key: 1,
  sky: '#cfe4ff',
  sun: '#e9f4ff',
  bang: true,
}

const HOLO = cols(['#9be8ff', '#1fb6ff', '#0f6fb0', '#eafaff'])
const PLATE = cols(['#e2e9f2', '#a9b8cc', '#33445e'])
/** Оболочка сундука из кубов: место, задержка, откуда прилетает. */
const SHELL = (() => {
  const out: { x: number; y: number; z: number; wait: number; fx: number; fy: number; fz: number }[] = []
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 5; x++)
      for (let z = 0; z < 5; z++) {
        if (x > 0 && x < 4 && z > 0 && z < 4 && y < 4) continue
        const i = out.length
        const a = flick(i, 1) * 6.28
        out.push({ x: (x - 2) * 2.9, y: 1.6 + y * 3.2, z: (z - 2) * 2.9, wait: y * 0.11 + flick(i, 2) * 0.16, fx: Math.cos(a) * (22 + flick(i, 3) * 22), fy: 6 + flick(i, 4) * 40, fz: Math.sin(a) * (16 + flick(i, 5) * 16) })
      }
  return out
})()

export function futureActs(k: Kit): Acts {
  const { st, clock, room, bits } = k
  const s = { build: 0, scan: -1, ring: 1, split: 0, away: 0, hud: 0 }
  const laser = new Color('#9be8ff')
  let turn = 0
  let hover = 0

  return {
    async arrive(ms) {
      st.gone = 1
      room.level = 0.4
      k.sound({ t: 'scan', k: 0.2, ms: ms * 0.8 })
      void k.roomTo('spread', 0.7, ms * 0.8)
      await clock.tween(ms * 0.72, (q) => (s.build = q), linear)
      st.gone = st.y = 0
      s.build = 0
      st.heat = 2.8
      st.squash = 1.1
      hover = 1
      k.flare(30, HOLO[0]!, 9)
      room.level = 1.1
      room.wave(HOLO[1]!, clock.now, 4, 0.18, 10, 800)
      k.sound({ t: 'pop', k: 1.5 })
      k.shake(0.5, 140)
      s.hud = 1
      void k.num('heat', 1.2, ms * 0.5)
      void k.roomTo('level', 0.8, 260)
      void k.roomTo('glow', 0.25, 260)
      await k.num('squash', 1, ms * 0.28, outBack(2.6))
    },

    async knock(rarity, ms, i, of) {
      const c = k.toneOf(rarity)
      // Кольцо идёт снизу вверх в прежнем цвете, наверху находит следующую ступень.
      k.sound({ t: 'scan', k: i / of, ms: ms * 0.5 })
      await clock.tween(ms * 0.42, (q) => (s.scan = q * 17), linear)
      laser.copy(c)
      k.sound({ t: 'up', rarity })
      k.tone(rarity)
      room.glow = 0.3 + i * 0.07
      room.groundLit = 1.7
      st.slit = 1.5 + i * 0.25
      st.heat = 2
      void k.num('heat', 1.2, ms * 0.5)
      void k.roomTo('spread', 0.75 + (0.25 * (i + 1)) / of, ms * 0.4)
      room.wave(c, clock.now, 3 + i, 0.2, 8, 700)
      bits.emit({ n: 8 + i * 4, at: at(0, 15, 0), around: 7, side: 30, up: 30, g: 20, drag: 1.6, size: [0.6, 1.3], life: [400, 800], colors: [c, HOLO[3]!] })
      k.shake(0.3 + i * 0.2, 130)
      await clock.tween(ms * 0.44, (q) => {
        s.scan = 17 * (1 - q)
        st.lidUp = Math.sin(q * Math.PI) * 0.9
        st.lid = Math.sin(q * Math.PI) * (0.12 + i * 0.04)
        s.split = Math.sin(q * Math.PI) * 0.5
      }, linear)
      s.scan = -1
      st.lidUp = st.lid = s.split = 0
      st.slit = 0.7
      room.groundLit = 1
      await clock.wait(ms * 0.14)
    },

    async charge(hush, squash, rank) {
      // Всё питание — в сундук: сетка гаснет, кольца сходятся к щели.
      s.scan = 8
      void clock.tween(Math.max(60, hush) + squash, (q) => (s.ring = 1.9 - q * 1.15), outCubic)
      await lull(k, hush)
      k.sound({ t: 'scan', k: 1, ms: squash })
      void clock.tween(squash, (q) => ((st.jitter = q * (0.15 + rank * 0.07)), (hover = 1 + q * 2.5)), inQuad)
      await k.num('heat', 2.8, squash, linear)
    },

    strike(_rank, tone) {
      st.lidOff = 1
      st.squash = 1.08
      s.scan = -1
      s.split = 0.35
      laser.copy(tone)
      k.sound({ t: 'pop', k: 1.8 })
    },

    open(rank) {
      settle(k)
      hover = 1
      s.ring = 1
      void clock.tween(460, (q) => (s.split = 0.35 + 0.65 * q), outBack(1.3))
      void clock.tween(700, (q) => (s.away = q), outQuint)
      bits.emit({ n: 10 + rank * 3, at: at(0, 12, 0), around: 8, side: 60, up: 10, g: 0, drag: 2, size: [0.6, 1.2], life: [600, 1100], colors: HOLO })
    },

    async close(ms) {
      const a = s.split
      await clock.tween(ms, (q) => ((s.split = a * (1 - q)), (s.away = 1 - q)), inQuad)
      st.lidOff = s.split = s.away = 0
    },

    frame(ms, now) {
      const { air, skin } = k
      const beat = Math.floor(now / 80)
      turn += (ms / 1000) * (0.5 + s.away)
      if (hover && !st.gone) st.y = Math.max(st.y, (0.8 + Math.sin(now / 380) * 0.5) * hover)
      if (s.build > 0)
        for (let i = 0; i < SHELL.length; i++) {
          const c = SHELL[i]!
          const q = Math.min(1, Math.max(0, (s.build - c.wait) / 0.34))
          if (q <= 0) continue
          const e = outCubic(q)
          const w = q < 1 ? 1.5 + e : 2.9
          air.box(c.fx * (1 - e) + c.x, c.fy * (1 - e) + c.y, c.fz * (1 - e) + c.z, w, w, w, q < 1 ? HOLO[beat % 2]! : HOLO[flick(i, beat) > 0.75 ? 3 : 1 + (i % 2)]!)
        }
      // Кольцо лазера вокруг сундука.
      if (s.scan >= 0) {
        const w = 9.6 * s.ring
        skin.box(0, s.scan, w, w * 2 + 0.8, 0.8, 0.8, laser)
        skin.box(0, s.scan, -w, w * 2 + 0.8, 0.8, 0.8, laser)
        skin.box(w, s.scan, 0, 0.8, 0.8, w * 2, laser)
        skin.box(-w, s.scan, 0, 0.8, 0.8, w * 2, laser)
      }
      // Крышка четырьмя плитами: разошлись и парят.
      if (st.lidOff)
        for (let x = -1; x <= 1; x += 2)
          for (let z = -1; z <= 1; z += 2) {
            const far = 3.5 + s.split * 7 + s.away * 3
            const y = 12 + s.split * 3 + s.away * (z < 0 ? 9 : 1) + Math.sin(now / 420 + x + z) * 0.5 * s.away
            skin.box(x * far, y, z * far, 6.8, 7.4, 6.8, PLATE[z > 0 ? 0 : 1]!, 0, -x * s.split * 0.35, z * s.split * 0.3)
            skin.box(x * far, y - 2, z * far, 7, 0.9, 7, laser, 0, -x * s.split * 0.35, z * s.split * 0.3)
          }
      // Окна голограммы: рамки кругом, гаснут и зажигаются.
      if (s.hud > 0)
        for (let i = 0; i < 6; i++) {
          const a = turn * 0.5 + (i / 6) * Math.PI * 2
          if (Math.sin(a) > 0.55 || flick(i, Math.floor(now / 500)) < 0.2) continue
          const x = Math.cos(a) * 27
          const z = Math.sin(a) * 15 - 4
          const y = 15 + (i % 3) * 9
          const w = 3.4 + (i % 2) * 1.6
          air.box(x, y + w, z, w * 2, 0.6, 0.6, HOLO[1]!)
          air.box(x, y - w, z, w * 2, 0.6, 0.6, HOLO[1]!)
          for (let j = 0; j < 3; j++) air.box(x - w * 0.6, y + w * 0.55 - j * w * 0.5, z, w * steps(0.4 + flick(i + j, beat >> 3), 4) * 0.8, 0.6, 0.5, HOLO[j ? 2 : 0]!)
        }
    },
  }
}
