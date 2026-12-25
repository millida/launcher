import type { Rarity } from '../../../lib/rubies'
import { RARITY_PALETTE } from '../../../lib/rarityPalette'
import { rarityRank } from '../../shop/rarity'
import { playCase } from '../caseSound'
import { Clock, inCubic, inQuad, linear, outBack, outCubic } from './clock'
import type { Plan } from './plan'

/**
 * Лёгкий уровень открытия: без WebGL, один маленький холст 2D, растянутый точками. Для ПК, где 3D-сцена
 * не держит и 30 кадров. Ритм тот же (plan.ts, clock.ts), сундук — его снимок из магазина, свет и кубики —
 * квадраты. Саму вещь поверх рисует окно картинкой.
 */
const H = 150
const BITS = 90
const FLOOR = 112

export interface Lite {
  arrive(ms: number): Promise<void>
  wait(until: Promise<unknown>): Promise<void>
  /** До вылета вещи: дальше её показывает окно. */
  show(plan: Plan, rarity: Rarity, tone: string): Promise<void>
  /** Следующая награда того же ящика: сундук снова закрыт. */
  reset(): void
  rush(until: Promise<unknown>): Promise<void>
  resize(w: number, h: number): void
  dispose(): void
}

export function createLite(canvas: HTMLCanvasElement, chest: string, color: string): Lite | null {
  const g = canvas.getContext('2d', { alpha: false })
  if (!g) return null
  const clock = new Clock()
  const timers: number[] = []
  const img = new Image()
  img.src = chest
  let w = 240
  let raf = 0
  let last = 0
  let dead = false
  const st = { y: -90, sq: 1, roll: 0, jit: 0, glow: 0.15, ray: 0, flash: 0, gone: 0 }
  let tone = color
  // Кубики — параллельные массивы: в кадре ничего не выделяется.
  const px = new Float32Array(BITS)
  const py = new Float32Array(BITS)
  const vx = new Float32Array(BITS)
  const vy = new Float32Array(BITS)
  const life = new Float32Array(BITS)
  const size = new Float32Array(BITS)
  const ink: string[] = new Array(BITS).fill('#fff')
  let next = 0
  const throwBits = (n: number, y: number, side: number, up: number) => {
    for (let i = 0; i < n; i++) {
      const k = next++ % BITS
      px[k] = w / 2 + (Math.random() - 0.5) * 30
      py[k] = y
      vx[k] = (Math.random() - 0.5) * side
      vy[k] = -up * (0.4 + Math.random() * 0.6)
      life[k] = 500 + Math.random() * 500
      size[k] = 1 + Math.floor(Math.random() * 3)
      ink[k] = i % 3 ? tone : '#ffffff'
    }
  }
  const num = (key: keyof typeof st, to: number, ms: number, ease = outCubic) => {
    const from = st[key]
    return clock.tween(ms, (k) => (st[key] = from + (to - from) * k), ease)
  }
  const sound = (s: Parameters<typeof playCase>[0]) => !clock.hurry && playCase(s, timers)

  function draw(ms: number) {
    const dt = ms / 1000
    g!.globalAlpha = 1
    g!.fillStyle = '#08090d'
    g!.fillRect(0, 0, w, H)
    // Свет ступенями: стена и пол одним цветом разной силы.
    g!.fillStyle = tone
    for (let i = 0; i < 4; i++) {
      g!.globalAlpha = st.glow * 0.2
      const r = 104 - i * 24
      g!.fillRect(Math.round(w / 2 - r), Math.round(FLOOR - r * 0.9), r * 2, Math.round(r * 0.9))
      g!.globalAlpha = st.glow * 0.3
      g!.fillRect(Math.round(w / 2 - r * 1.15), FLOOR, Math.round(r * 2.3), Math.round(10 + r * 0.24))
    }
    if (st.ray > 0.02) {
      g!.globalAlpha = Math.ceil(st.ray * 4) / 9
      for (let i = -3; i <= 3; i++) {
        const top = w / 2 + i * 26
        g!.beginPath()
        g!.moveTo(w / 2 + i * 6 - 3, FLOOR - 30)
        g!.lineTo(top - 9, 0)
        g!.lineTo(top + 5, 0)
        g!.lineTo(w / 2 + i * 6 + 2, FLOOR - 30)
        g!.fill()
      }
    }
    g!.globalAlpha = 0.6
    g!.fillStyle = '#000'
    const shade = Math.max(10, 34 + st.y * 0.2)
    g!.fillRect(Math.round(w / 2 - shade), FLOOR + 4, Math.round(shade * 2), 5)
    if (img.complete && img.naturalWidth && st.gone < 1) {
      g!.globalAlpha = 1
      const j = st.jit ? (Math.floor(clock.now / 28) % 2 ? st.jit : -st.jit) : 0
      const sx = (1 + (1 - st.sq) * 0.55) * 92
      const sy = st.sq * 92
      g!.save()
      g!.translate(Math.round(w / 2 + j), Math.round(FLOOR + 12 + st.y + st.gone * 90))
      g!.rotate(st.roll)
      g!.imageSmoothingEnabled = false
      g!.drawImage(img, -sx / 2, -sy, sx, sy)
      g!.restore()
    }
    for (let i = 0; i < BITS; i++) {
      if (life[i]! <= 0) continue
      life[i]! -= ms
      vy[i]! += 260 * dt
      px[i]! += vx[i]! * dt
      py[i]! += vy[i]! * dt
      g!.fillStyle = ink[i]!
      g!.globalAlpha = 1
      g!.fillRect(Math.round(px[i]!), Math.round(py[i]!), size[i]!, size[i]!)
    }
    if (st.flash > 0) {
      g!.globalAlpha = Math.ceil(st.flash * 4) / 4
      g!.fillStyle = '#fff'
      g!.fillRect(0, 0, w, H)
    }
  }
  const frame = (now: number) => {
    if (dead) return
    const ms = last ? Math.min(50, now - last) : 16
    last = now
    clock.tick(ms)
    draw(clock.dt)
    raf = requestAnimationFrame(frame)
  }
  raf = requestAnimationFrame(frame)

  return {
    async arrive(ms) {
      sound({ t: 'rumble' })
      await clock.tween(ms * 0.6, (k) => (st.y = -90 * (1 - k)), inQuad)
      st.sq = 0.78
      throwBits(10, FLOOR + 6, 160, 60)
      await num('sq', 1, ms * 0.4, outBack(3))
    },
    async wait(until) {
      let ready = false
      const flag = () => void (ready = true)
      until.then(flag, flag)
      await Promise.resolve()
      while (!ready && !dead && !clock.hurry) await clock.tween(240, (k) => (st.roll = Math.sin(k * Math.PI * 2) * 0.05))
      st.roll = 0
    },
    async show(plan, rarity, hue) {
      for (let i = 0; i < plan.knocks.length; i++) {
        const { ms, rarity: r } = plan.knocks[i]!
        await num('sq', 0.88, ms * 0.28)
        tone = RARITY_PALETTE[r].tone
        sound({ t: 'hit', i, last: false })
        sound({ t: 'up', rarity: r })
        st.glow = 0.5 + i * 0.12
        st.ray = 0.5
        throwBits(6 + i * 4, FLOOR - 26, 130, 130)
        await clock.tween(ms * 0.5, (k) => {
          st.y = -Math.sin(k * Math.PI) * (7 + i * 3)
          st.roll = Math.sin(k * Math.PI) * 0.1 * (i % 2 ? 1 : -1)
          st.ray = 0.5 * (1 - k)
        })
        st.y = st.roll = st.ray = 0
        st.sq = 0.86
        await num('sq', 1, ms * 0.22, outBack(2.4))
      }
      if (plan.hush) await num('glow', 0.03, plan.hush, linear)
      sound({ t: 'charge', ms: plan.squash })
      void clock.tween(plan.squash, (k) => (st.jit = k * 2), inCubic)
      await num('sq', 0.72, plan.squash)
      st.jit = 0
      st.sq = 1.2
      tone = hue
      st.glow = 1
      st.ray = 1
      st.flash = 0.8
      sound({ t: 'burst' })
      throwBits(20 + rarityRank(rarity) * 9, FLOOR - 30, 260, 230)
      clock.freeze(plan.stop)
      await clock.wait(1)
      void num('flash', 0, 160, linear)
      void num('sq', 1, 300, outBack(3))
      void num('glow', 0.7, 700)
      void num('gone', 1, 420, inQuad)
      await num('ray', 0.6, 200)
    },
    reset() {
      st.gone = st.ray = 0
      st.glow = 0.3
      tone = color
    },
    rush: (until) => clock.rush(until),
    resize(cw, ch) {
      if (cw < 1 || ch < 1) return
      w = Math.round((H * cw) / ch)
      canvas.width = w
      canvas.height = H
    },
    dispose() {
      dead = true
      cancelAnimationFrame(raf)
      clock.dispose()
      timers.forEach((x) => window.clearTimeout(x))
    },
  }
}
