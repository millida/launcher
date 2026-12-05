import { B, GY, CX, Pix, TAU, cssOf, hex, hot, pick, sx, sy, type Look, type RGB } from './fxCore'
import { drawFigure, type Figure } from './fxFigure'

/**
 * Ауры — стили FxAura мода (release/mod-2026-12-01). Постоянный эффект вокруг игрока:
 * фаза растёт с темпом 0,6+0,25·скорость (скорость 5 — 1,85 в секунду), радиус 0,55+0,04·размер,
 * огонёк — 0,045+0,008·размер, 12 огоньков, градиент #5EC4FF → #B78CFF, свечение 60 %.
 * Что за спиной игрока, рисуется до фигуры, что спереди — после.
 */

export const AURA_LOOK: Look = { mode: 'gradient', c1: hex('#5ec4ff'), c2: hex('#b78cff'), glow: 0.6 }

const H = 1.8
const PACE = 0.6 + 0.25 * 5
const R = 0.55 + 0.04 * 5
const MOTE = 0.045 + 0.008 * 5
const COUNT = 12

interface Dot {
  x: number
  y: number
  z: number
  /** полусторона, блоки */
  s: number
  c: RGB
  a: number
  heart?: boolean
}

const frac = (v: number) => v - Math.floor(v)

type Collect = (dots: Dot[], phase: number, t: number, L: Look, now: number, px: Pix, back: boolean) => void

/** Огонёк мода: ореол светом, ядро — цветом. Ядро сложением выжигало плотные ленты в белое. */
function glowOf(px: Pix, d: Dot, glow: number) {
  const r = d.s * B
  if (!d.heart && r < 0.7) return
  if (px.paint(d.c, d.a * glow * (d.heart ? 0.25 : 0.14))) px.disc(sx(d.x), sy(d.y, d.z), d.heart ? r * 1.5 : r * 2.2)
}

function core(px: Pix, d: Dot) {
  const X = sx(d.x)
  const Y = sy(d.y, d.z)
  const r = d.s * B
  if (d.heart) {
    if (px.paint(d.c, d.a)) px.heart(X, Y, r)
    if (px.paint([255, 255, 255], d.a * 0.85)) px.dot(X - r * 0.45, Y - r * 0.4)
    return
  }
  if (px.paint(hot(d.c, 0.2), d.a)) px.disc(X, Y, Math.max(0, r * 0.85))
}

const spiral: Collect = (dots, phase, _t, L, now) => {
  for (let s = 0; s < 2; s++)
    for (let i = 0; i < COUNT; i++)
      for (let j = 0; j < 10; j++) {
        const u = frac(i / COUNT + 0.25 * phase) - j * 0.012
        if (u < 0) break
        const ang = 2.4 * (phase - j * 0.048) + u * TAU * 1.5 + s * Math.PI
        const rad = R * (1 - 0.25 * u)
        dots.push({ x: Math.cos(ang) * rad, y: u * 1.05 * H, z: Math.sin(ang) * rad, s: 0.6 * MOTE * (1 - (j / 10) * 0.6), c: pick(L, u, now), a: Math.sin(Math.PI * u) * (1 - j / 10) })
      }
}

const rings: Collect = (dots, phase, t, L, now) => {
  for (let r = 0; r < 3; r++) {
    const u = frac(r / 3 + 0.15 * phase)
    const y = u * 1.05 * H
    const rad = R * (0.85 + 0.3 * Math.sin(Math.PI * u))
    const fade = Math.sin(Math.PI * u)
    const rot = (r % 2 ? -1 : 1) * 1.2 * t
    for (let q = 0; q < 36; q++) {
      const ang = rot + (q / 36) * TAU
      dots.push({ x: Math.cos(ang) * rad, y, z: Math.sin(ang) * rad, s: 0.35 * MOTE, c: pick(L, 0.5 - 0.5 * Math.cos(ang), now), a: fade * 0.75 })
    }
    for (let b = 0; b < COUNT / 2; b++) {
      const ang = rot * 1.5 + (b / (COUNT / 2)) * TAU
      dots.push({ x: Math.cos(ang) * rad, y, z: Math.sin(ang) * rad, s: 0.8 * MOTE, c: pick(L, b / 6, now), a: fade })
    }
  }
}

const orbit: Collect = (dots, phase, _t, L, now) => {
  const cy = 0.55 * H
  const rad = 1.1 * R
  for (let o = 0; o < 3; o++) {
    const tilt = (o - 1) * 1.05
    const dir = o % 2 ? -1 : 1
    const head = dir * 2.6 * phase + (o * TAU) / 3
    const steps = COUNT + 4
    for (let j = 0; j < steps; j++) {
      const th = head - dir * j * 0.1
      const lx = Math.cos(th) * rad
      const lz = Math.sin(th) * rad
      dots.push({ x: lx * Math.cos(tilt), y: cy + lx * Math.sin(tilt), z: lz, s: (j === 0 ? 1.2 : 0.7 * (1 - j / steps)) * MOTE, c: pick(L, j / steps, now), a: 1 - (j / steps) * 0.7 })
    }
  }
}

const hearts: Collect = (dots, phase, t, L, now) => {
  const n = COUNT / 2
  for (let i = 0; i < n; i++) {
    const ang = 1.4 * t + (i / n) * TAU
    const pulse = 1 + 0.12 * Math.max(0, Math.sin(6 * phase + i))
    dots.push({ x: Math.cos(ang) * R, y: 0.6 * H + 0.12 * Math.sin(2 * phase + 1.7 * i), z: Math.sin(ang) * R, s: 2.6 * MOTE * pulse * 0.5, c: pick(L, i / n, now), a: 1, heart: true })
  }
}

const tornado: Collect = (dots, phase, _t, L, now) => {
  const n = COUNT * 2
  for (let i = 0; i < n; i++)
    for (let j = 0; j < 5; j++) {
      const p = phase - j * 0.03
      const u = frac(i / n + 0.4 * p)
      const ang = 5 * p + u * TAU * 2.5 + i * 2.39996
      const rad = 0.15 + 1.4 * R * u
      dots.push({ x: Math.cos(ang) * rad, y: u * 1.2 * H, z: Math.sin(ang) * rad, s: 0.8 * MOTE * (1 - j / 6), c: pick(L, u, now), a: Math.sin(Math.PI * u) * (1 - j / 5) })
    }
}

const halo: Collect = (dots, phase, t, L, now) => {
  const cy = H + 0.18 + 0.03 * Math.sin(1.3 * phase)
  const tilt = 0.08 * Math.sin(phase)
  const rad = 0.22 + 0.012 * 5
  for (let q = 0; q < 28; q++) {
    const ang = (q / 28) * TAU
    const z = Math.sin(ang) * rad
    dots.push({ x: Math.cos(ang) * rad, y: cy + z * tilt * 3, z, s: 0.55 * MOTE, c: pick(L, 0.5 - 0.5 * Math.cos(ang + phase), now), a: 0.85 })
  }
  for (let b = 0; b < COUNT / 2; b++) {
    const ang = 1.5 * t + (b / (COUNT / 2)) * TAU
    const z = Math.sin(ang) * rad
    dots.push({ x: Math.cos(ang) * rad, y: cy + z * tilt * 3, z, s: MOTE * (0.6 + 0.4 * (0.5 + 0.5 * Math.sin(4 * phase + 1.3 * b))), c: pick(L, b / 6, now), a: 1 })
  }
}

/** Островерхая шляпа над головой: полупрозрачный конус, рёбра, поля, огонёк на кончике. */
function hat(ghost: boolean): Collect {
  return (dots, phase, t, L, now, px, back) => {
    const breath = ghost ? 0.75 + 0.25 * Math.sin(2.2 * phase) : 1
    // поля у макушки: в моде «на 0,32 выше шеи», у плоской фигуры спереди это закрыло бы лицо
    const brimY = H - 0.08 + (ghost ? 0.08 + 0.04 * Math.sin(phase) : 0)
    const rad = 0.42 + 0.03 * 5
    const tall = 0.32 * (ghost ? 1.1 : 1) + 0.18
    const rot = (ghost ? 0.5 : 0.8) * t
    const apexX = sx(0)
    const apexY = sy(brimY + tall)
    const tone = (c: RGB) => (ghost ? hot(c, 0.45) : c)
    // заливка конуса — одной фигурой за головой, рёбра и поля спереди
    if (back) {
      const g = px.g
      g.globalAlpha = (ghost ? 0.22 : 0.3) * breath
      g.fillStyle = cssOf(tone(pick(L, 0.3, now)))
      g.beginPath()
      g.moveTo(apexX, apexY)
      g.lineTo(sx(-rad), sy(brimY))
      for (let q = 0; q <= 12; q++) {
        const a = Math.PI - (q / 12) * Math.PI
        g.lineTo(sx(Math.cos(a) * rad), sy(brimY, Math.sin(a) * rad))
      }
      g.closePath()
      g.fill()
    }
    for (let q = 0; q < 16; q++) {
      const a = rot + (q / 16) * TAU
      const bx = Math.cos(a) * rad
      const bz = Math.sin(a) * rad
      for (let k = 1; k < 6; k++) {
        const f = k / 6
        dots.push({ x: bx * (1 - f), y: brimY + tall * f, z: bz * (1 - f), s: 0.25 * MOTE, c: tone(pick(L, f, now)), a: (0.75 - 0.4 * f) * breath })
      }
    }
    for (let q = 0; q < 32; q++) {
      const a = (q / 32) * TAU
      dots.push({ x: Math.cos(a) * rad, y: brimY, z: Math.sin(a) * rad, s: 0.45 * MOTE, c: tone(pick(L, 0.5 - 0.5 * Math.cos(a + rot), now)), a: breath })
    }
    dots.push({ x: 0, y: brimY + tall, z: 0.01, s: 1.1 * MOTE, c: tone(pick(L, 1, now)), a: 1 })
    if (ghost)
      for (let f = 0; f < 6; f++) {
        const u = frac(f / 6 + 0.3 * phase)
        const a = (f / 6) * TAU + 0.5 * t
        dots.push({ x: Math.cos(a) * rad * 0.9, y: brimY + u * 0.5, z: Math.sin(a) * rad * 0.9, s: 0.7 * MOTE, c: hot(pick(L, u, now), 0.3), a: 0.7 * Math.sin(Math.PI * u) })
      }
  }
}

const star: Collect = (dots, phase, t, L, now, px, back) => {
  const cy = H + 0.75 + 0.04 * Math.sin(phase)
  const outer = 0.28 * 1.05
  const inner = outer * 0.42
  const rot = 1.1 * t
  const pts: [number, number, number][] = []
  for (let k = 0; k < 10; k++) {
    const f = -Math.PI / 2 + (k * Math.PI) / 5
    const r = k % 2 ? inner : outer
    const lx = Math.cos(f) * r
    pts.push([lx * Math.cos(rot), cy - Math.sin(f) * r, lx * Math.sin(rot)])
  }
  if (!back) {
    const g = px.g
    g.globalAlpha = 0.3
    g.fillStyle = cssOf(pick(L, 0.5, now))
    g.beginPath()
    pts.forEach(([x, y, z], i) => (i ? g.lineTo(sx(x), sy(y, z)) : g.moveTo(sx(x), sy(y, z))))
    g.closePath()
    g.fill()
  }
  for (let k = 0; k < 10; k++) {
    const [ax, ay] = pts[k]
    const [bx, by] = pts[(k + 1) % 10]
    for (let s = 0; s < 4; s++) {
      const f = s / 4
      dots.push({ x: ax + (bx - ax) * f, y: ay + (by - ay) * f, z: 0.02, s: 0.4 * MOTE, c: pick(L, 0.5 + 0.5 * Math.sin(k + phase), now), a: 1 })
    }
    if (k % 2 === 0) dots.push({ x: ax, y: ay, z: 0.02, s: MOTE * (0.7 + 0.4 * Math.max(0, Math.sin(5 * phase + 1.3 * k))), c: pick(L, k / 10, now), a: 1 })
  }
  dots.push({ x: 0, y: cy, z: 0.03, s: 1.4 * MOTE, c: pick(L, 0, now), a: 1 })
}

const tentacles: Collect = (dots, phase, _t, L, now) => {
  const n = Math.max(2, Math.round(COUNT / 3))
  for (let arm = 0; arm < n; arm++) {
    const side = arm % 2 ? 1 : -1
    const yaw = (side * (48 + 26 * Math.floor(arm / 2)) * Math.PI) / 180
    const dx = Math.sin(yaw)
    const dz = -Math.cos(yaw)
    const baseY = (arm % 2 === Math.floor(arm / 2) % 2 ? 0.55 : 0.68) * H
    for (let s = 0; s < 18; s++) {
      const f = s / 17
      const along = f * 1.5
      const curl = Math.sin(f * Math.PI * 1.3 + 1.6 * phase + 1.3 * arm) * 0.28 * f
      dots.push({
        x: dx * along * 0.9 + curl * -dz,
        y: baseY + 0.35 * along - 0.25 * f * f + curl * 0.6,
        z: -0.15 + dz * along * 0.6,
        s: 0.12 - 0.095 * f,
        c: pick(L, f, now),
        a: 1 - 0.35 * f,
      })
    }
  }
}

const wings: Collect = (dots, phase, _t, L, now) => {
  const baseY = 0.76 * H
  const flap = 0.28 * Math.sin(2.2 * phase)
  for (const side of [-1, 1])
    for (let f = 0; f < 5; f++) {
      const share = f / 4
      const len = 1.3 - 0.45 * share
      const ang = 1.15 - share + flap
      for (let j = 0; j < 10; j++) {
        const tt = j / 9
        const d = 0.12 + tt * len
        dots.push({
          x: side * Math.cos(ang) * d,
          y: baseY + Math.sin(ang) * d,
          z: -0.2 - (0.35 + 0.25 * share) * tt,
          s: (0.05 + 0.02 * (1 - share)) * (1 - 0.7 * tt),
          c: pick(L, share * 0.5 + tt * 0.5, now),
          a: 0.85,
        })
      }
    }
}

const STYLES: Record<string, Collect> = { spiral, rings, orbit, hearts, star, tornado, halo, hat: hat(false), ghostHat: hat(true), tentacles, wings }

export const AURA_STYLES = Object.keys(STYLES)

/** Кадр ауры в момент t (мс): спина — фигура — перед. */
export function drawAura(px: Pix, fig: Figure, style: string, t: number, now: number, L: Look = AURA_LOOK) {
  const collect = STYLES[style] ?? spiral
  const ts = t / 1000
  const phase = ts * PACE
  const g = px.g
  for (const back of [true, false]) {
    const dots: Dot[] = []
    g.globalCompositeOperation = 'source-over'
    collect(dots, phase, ts, L, now, px, back)
    g.globalCompositeOperation = 'lighter'
    const list = dots.filter((d) => (d.z < 0) === back).sort((a, b) => a.z - b.z)
    if (back) for (const d of list) d.a *= 0.8
    for (const d of list) glowOf(px, d, L.glow)
    g.globalCompositeOperation = 'source-over'
    for (const d of list) core(px, d)
    g.globalAlpha = 1
    if (back) drawFigure(g, fig, { x: CX, y: GY })
  }
}
