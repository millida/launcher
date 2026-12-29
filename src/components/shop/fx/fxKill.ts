import {
  FLICKER,
  HOLD,
  LAND,
  SOLID,
  TAU,
  TWINKLE,
  WOBBLE,
  between,
  hex,
  hot,
  hsv,
  mix,
  part,
  pick,
  spread,
  type Look,
  type Particle,
  type RGB,
  type Rand,
} from './fxCore'

/**
 * Эффекты убийства — сцены мода один в один (millida-mod, release/mod-2026-12-01:
 * FxBursts — молния, звёздный взрыв, душа, конфетти, осколки, фраг, столб; kill/* — остальные).
 * Числа (количество, жизнь, скорость, затухание, цвета) — из кода сцен, размер слайдера 5.
 * Выжимка: analysis/2026-12-01_магазин/effects-shop/mod-fx-spec.md.
 */

/** Вид по умолчанию у модуля «Эффект убийства»: сплошной #9FD8FF, второй цвет белый, свечение 60 %. */
export const KILL_LOOK: Look = { mode: 'solid', c1: hex('#9fd8ff'), c2: hex('#ffffff'), glow: 0.6 }

/** Убитый: рост 1,8 блока, ширина 0,34 роста, середина тела. */
const H = 1.8
const WID = 0.34 * H
const MID = H / 2
/** Множитель размера: классические виды 0,75+0,1·5, новые сцены 0,75+0,05·5. */
const GC = 1.25

/** Что происходит с телом убитого. */
export type Body = 'fall' | 'gone' | 'glitch' | 'freeze' | 'snap' | 'ragdoll'

export interface KillScene {
  parts: Particle[]
  body: Body
  /** Сколько длится сцена (мс) — от неё темп петли. */
  dur: number
  /** Самый эффектный момент (мс после убийства) — статичный кадр. */
  peak: number
}

type Build = (r: Rand, L: Look) => Particle[]

const flash = (c: RGB, S: number, y: number, at = 0) =>
  part({ kind: 'sprite', shape: 'glow', born: at, life: 320, y, s0: 0.4 * S, s1: S, c0: hot(c, 0.6), c1: c, fade: 0.15 })

/** Кольцо по земле классических видов (FxBursts.shock). */
const shockC = (L: Look, R: number, at = 0) =>
  part({ kind: 'ground', born: at, life: 550, y: 0.04, s0: 0.15 * R, s1: R, c0: hot(pick(L, 0), 0.3), c1: pick(L, 1), fade: 0.25, glow: L.glow })

/** Кольцо по земле новых сцен (KillScene.shock): до 0,7 R и второе, шире и тусклее. */
const shockS = (L: Look, R: number, at = 0, y = 0.02): Particle[] => [
  part({ kind: 'ground', born: at, life: 480, y, s0: 0.1 * R, s1: 0.7 * R, c0: hot(pick(L, 0), 0.3), c1: pick(L, 1), fade: 0.25 }),
  part({ kind: 'ground', born: at, life: 480, y: y - 0.002, s0: 0.12 * R, s1: 0.756 * R, c0: pick(L, 0), c1: pick(L, 1), alpha: 0.5 * L.glow, fade: 0.2 }),
]

const sphere = (r: Rand, speed: number) => {
  const u = spread(r)
  const a = r() * TAU
  const q = Math.sqrt(1 - u * u)
  return { vx: Math.cos(a) * q * speed, vy: u * speed, vz: Math.sin(a) * q * speed }
}

const lightning: Build = (r, L) => {
  const out: Particle[] = []
  const h = 5.5 + 0.6 * 5
  const n = 9
  const pts: [number, number, number][] = [[spread(r) * 0.3, h, spread(r) * 0.3]]
  for (let i = 1; i <= n; i++) {
    const t = i / n
    const j = 0.55 * (1 - 0.6 * t)
    pts.push(i === n ? [0, 0, 0] : [spread(r) * j, h - (h / n) * i, spread(r) * j])
  }
  for (let i = 0; i < n; i++) {
    const [ax, ay, az] = pts[i]
    const [bx, by, bz] = pts[i + 1]
    const c = pick(L, i / n)
    out.push(part({ kind: 'segment', life: 480, x: ax, y: ay, z: az, vx: bx - ax, vy: by - ay, vz: bz - az, s0: 0.06 * GC, s1: 0.06 * GC, c0: c, c1: c, glow: Math.max(0.4, L.glow), fade: 0.3, flags: FLICKER }))
  }
  for (const at of [4, 6]) {
    const [x, y, z] = pts[at]
    const c = pick(L, at / n)
    out.push(part({ kind: 'segment', born: 40, life: 380, x, y, z, vx: spread(r) * 0.8, vy: -0.9 * (h / n), vz: spread(r) * 0.8, s0: 0.035 * GC, s1: 0.035 * GC, c0: c, c1: c, glow: Math.max(0.4, L.glow), fade: 0.3, flags: FLICKER }))
  }
  out.push(flash(pick(L, 1), 1.8 * GC, 0.3), shockC(L, 2.6 * GC))
  for (let i = 0; i < 15; i++) {
    const a = r() * TAU
    const sp = between(r, 2.5, 5.5)
    const c = pick(L, r())
    out.push(part({ kind: 'streak', life: between(r, 420, 620), y: 0.15, vx: Math.cos(a) * sp, vy: between(r, 2, 5), vz: Math.sin(a) * sp, drag: 3.5, grav: -9, s0: 0.035, s1: 0.025, c0: hot(c, 0.6), c1: c, glow: L.glow }))
  }
  return out
}

const burst: Build = (r, L) => {
  const out = [flash(pick(L, 0), 1.4 * GC, MID), shockC(L, 2.2 * GC)]
  const n = 16 + 3 * 5
  for (let i = 0; i < n; i++) {
    const v = sphere(r, between(r, 3.2, 5.6) * GC)
    const c = pick(L, i / n)
    out.push(part({ kind: 'sprite', shape: 'star', life: between(r, 800, 1200), y: MID, ...v, vy: v.vy + 0.6, drag: 3.6, grav: -1.2, spin: spread(r) * 3, s0: 0.2 * GC, s1: 0.06, c0: hot(c, 0.4), c1: c, glow: L.glow, flags: TWINKLE, ang: r() * TAU }))
  }
  return out
}

const soul: Build = (r, L) => {
  const out = [shockC(L, 1.4 * GC)]
  const n = 14 + 2 * 5
  for (let i = 0; i < n; i++) {
    const t = i / n
    const c = pick(L, t)
    out.push(
      part({ kind: 'sprite', born: t * 420, life: between(r, 1300, 1700), y: between(r, 0.1, 0.5), vy: between(r, 1.3, 1.8), drag: 0.4, swR: 0.35 * GC, swR1: 0.35 * GC * 0.6, swS: 5.5, ang: i * 2.4, s0: 0.12 * GC, s1: 0.03, c0: hot(c, 0.3), c1: c, fade: 0.4, glow: L.glow }),
    )
  }
  const c = pick(L, 0)
  out.push(part({ kind: 'sprite', life: 1600, y: MID, vy: 1.1, drag: 0.3, s0: 0.45 * GC, s1: 0.2, c0: hot(c, 0.5), c1: c, alpha: 0.9, glow: L.glow }))
  return out
}

const confetti: Build = (r, L) => {
  const out = [flash(pick(L, 0), 0.9 * GC, MID)]
  const n = 30 + 5 * 5
  for (let i = 0; i < n; i++) {
    const a = r() * TAU
    const sp = between(r, 1.2, 3.4) * GC
    // в сплошном режиме мод красит конфетти случайным цветом радуги
    const c = L.mode === 'gradient' ? mix(L.c1, L.c2, r()) : hsv(r(), 0.7, 1)
    out.push(part({ kind: 'sprite', shape: 'petal', life: between(r, 1400, 2100), y: MID, vx: Math.cos(a) * sp, vy: between(r, 4.5, 7), vz: Math.sin(a) * sp, drag: 2.2, grav: -4.5, spin: spread(r) * 8, ang: r() * TAU, s0: 0.1 * GC, s1: 0.11, c0: c, c1: c, fade: 0.7, glow: 0.5 * L.glow, flags: WOBBLE }))
  }
  return out
}

const shards: Build = (r, L) => {
  const c0 = pick(L, 0)
  const out = [flash(c0, 1.6 * GC, MID), shockC(L, 2.4 * GC)]
  out.push(part({ kind: 'segment', life: 380, vy: H * 1.8, s0: 0.16 * GC, s1: 0.04, c0: c0, c1: c0, glow: Math.max(0.4, L.glow), flags: FLICKER, fade: 0.3 }))
  const n = 22 + 3 * 5
  for (let i = 0; i < n; i++) {
    const v = sphere(r, between(r, 3, 6) * GC)
    const c = pick(L, i / n)
    out.push(part({ kind: 'sprite', shape: 'square', life: between(r, 900, 1400), y: MID + spread(r) * 0.3 * H, ...v, vy: v.vy + 1.5, drag: 1.2, grav: -9, spin: spread(r) * 7, s0: between(r, 0.07, 0.13) * GC, s1: 0.02 * GC, c0: hot(c, 0.5), c1: c, fade: 0.55, glow: L.glow }))
  }
  out.push(part({ kind: 'ground', born: 120, life: 600, y: 0.03, s0: 0.3 * GC, s1: 3.2 * GC, c0: hot(pick(L, 1), 0.3), c1: pick(L, 0), fade: 0.25, glow: L.glow }))
  return out
}

const frag: Build = (r, L) => {
  const out = [flash(pick(L, 0), 1.6, 0.48 * H)]
  const n = 60 + 16 * 5
  for (let i = 0; i < n; i++) {
    const r0 = between(r, 0.22, 0.52)
    const c = pick(L, r())
    out.push(part({ kind: 'sprite', life: 1150, y: between(r, 0.1, H - 0.1), vy: spread(r) * 0.1, swR: r0, swR1: r0 + between(r, 0.12, 0.4), swS: between(r, 0, 0.55), ang: r() * TAU, s0: between(r, 0.035, 0.055), s1: 0.03, c0: hot(c, 0.5 * r()), c1: c, alpha: between(r, 0.55, 1), fade: 0.33, glow: 0.5 * L.glow }))
  }
  return out
}

const pillar: Build = (r, L) => {
  const out = [shockC(L, 1.8)]
  const top = 6 + 0.8 * 5
  let x = 0
  let z = 0
  for (let i = 0; i < 50; i++) {
    const t = i / 49
    x += spread(r) * 0.03
    z += spread(r) * 0.03
    const c = pick(L, t)
    out.push(part({ kind: 'sprite', born: t * 180, life: between(r, 1400, 1900), x: Math.max(-0.15, Math.min(0.15, x)), y: top * (1 - t), z, vy: between(r, 0.15, 0.35), drag: 0.8, s0: 0.16, s1: 0.05, c0: hot(c, 0.6), c1: c, fade: 0.35, glow: Math.max(0.3, L.glow), flags: FLICKER }))
  }
  return out
}

const pixels: Build = (r, L) => {
  const out = [flash(pick(L, 0), 1.1, MID)]
  const rows = 13
  const cell = H / rows
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < 4; col++)
      for (let layer = 0; layer < 2; layer++) {
        const up = row / (rows - 1)
        const x = (col - 1.5) * (WID / 4)
        const c = pick(L, up)
        out.push(
          part({ kind: 'sprite', shape: 'square', life: between(r, 1100, 1600), x, y: (row + 0.5) * cell, z: (layer - 0.5) * 0.16, vx: Math.sign(x) * 1.6 * between(r, 0.25, 0.75) + spread(r) * 0.4, vy: between(r, 0, 0.15), vz: spread(r) * 0.5, drag: 1.1, grav: 0.8 + 3.4 * up, spin: spread(r) * 3, s0: cell * 0.55, s1: cell * 0.12, c0: hot(c, 0.25 * r()), c1: c, fade: 0.45, glow: 0.4 * L.glow }),
        )
      }
  return out
}

const RED = hex('#ff2a4f')
const CYAN = hex('#2af4ff')
const SPAN = 650

const glitch: Build = (r, L) => {
  const out: Particle[] = []
  const slices = 12 + 2 * 5
  for (let i = 0; i < slices; i++) {
    const born = r() * SPAN
    const life = between(r, 140, 320)
    const y = r() * H
    const half = WID * between(r, 0.4, 1)
    const th = between(r, 0.05, 0.13)
    const x = spread(r) * 0.6 * WID
    const c = pick(L, r())
    for (const [col, dx, a, k] of [
      [RED, -0.045, 0.6, 1],
      [CYAN, 0.045, 0.6, 1],
      [c, 0, 1, 0.7],
    ] as [RGB, number, number, number][])
      out.push(part({ kind: 'segment', born, life, x: x - half + dx, y, vx: half * 2, s0: th * k, s1: th * k, c0: col, c1: col, alpha: a, fade: 0.6, flags: FLICKER }))
  }
  for (let i = 0; i < slices * 2; i++) {
    const col = [RED, CYAN, pick(L, r())][i % 3]
    out.push(part({ kind: 'sprite', shape: 'square', born: r() * SPAN, life: between(r, 120, 280), x: spread(r) * WID, y: r() * H, s0: between(r, 0.04, 0.11), s1: 0.05, c0: col, c1: col, fade: 0.7, flags: FLICKER }))
  }
  const c = pick(L, 0)
  out.push(flash(c, 1.3, MID, SPAN))
  out.push(part({ kind: 'segment', born: SPAN, life: 260, x: -WID * 2, y: MID, vx: WID * 4, s0: 0.06, s1: 0.005, c0: hot(c, 0.6), c1: c, glow: Math.max(0.4, L.glow), fade: 0.3 }))
  return out
}

const tombstone: Build = (r, L) => {
  const out: Particle[] = [flash(pick(L, 0), 1.2, MID), ...shockS(L, 1.6)]
  const stone = pick(L, 0)
  const edge = pick(L, 1)
  const w = 0.25
  const sh = 0.55
  const g = Math.max(0.35, L.glow)
  const seg = (born: number, ax: number, ay: number, bx: number, by: number, c: RGB) =>
    out.push(part({ kind: 'segment', born, life: 2600 - born, x: ax, y: ay, vx: bx - ax, vy: by - ay, s0: 0.035, s1: 0.035, c0: c, c1: c, glow: g, fade: 0.75, flags: HOLD }))
  seg(0, -w, 0, -w, sh, stone)
  seg(0, w, 0, w, sh, stone)
  seg(0, -w * 1.3, 0, w * 1.3, 0, edge)
  for (let s = 0; s < 8; s++) {
    const a0 = Math.PI - (s / 8) * Math.PI
    const a1 = Math.PI - ((s + 1) / 8) * Math.PI
    seg(40 + 15 * s, Math.cos(a0) * w, sh + Math.sin(a0) * w, Math.cos(a1) * w, sh + Math.sin(a1) * w, mix(stone, edge, s / 8))
  }
  seg(200, 0, 0.2, 0, 0.62, edge)
  seg(240, -0.105, 0.5, 0.105, 0.5, edge)
  out.push(part({ kind: 'sprite', life: 2600, y: 0.39, s0: 0.2, s1: 0.8, c0: stone, c1: stone, alpha: 0.35, fade: 0.75, flags: HOLD }))
  for (let i = 0; i < 20; i++) {
    const c = pick(L, r())
    out.push(part({ kind: 'sprite', born: r() * 900, life: between(r, 1200, 1800), x: spread(r) * 0.35, y: r() * 0.8, vy: between(r, 0.35, 0.75), s0: 0.04, s1: 0.01, c0: hot(c, 0.4), c1: c, flags: TWINKLE, ang: r() * TAU, glow: L.glow }))
  }
  return out
}

const DUST = hex('#8c7a66')

const snap: Build = (r, L) => {
  const out: Particle[] = []
  const n = 70 + 9 * 5
  for (let i = 0; i < n; i++) {
    const u = r()
    const up = r()
    const born = snapOrder(u, up) * 700 + r() * 80
    const c = pick(L, up)
    const sq = i % 2 === 0
    out.push(
      part({ kind: 'sprite', shape: sq ? 'square' : 'glow', born, life: between(r, 1300, 2000), x: (u - 0.5) * WID, y: up * H, vx: 1.4 * between(r, 0.6, 1.6) + spread(r) * 0.2, vy: between(r, 0.25, 0.7), vz: spread(r) * 0.2, drag: 0.7, grav: 0.35, spin: spread(r) * 4, ang: r() * TAU, s0: sq ? 0.05 : 0.065, s1: 0.012, c0: mix(c, DUST, r() * 0.55), c1: DUST, fade: 0.35, glow: 0.3 * L.glow, flags: WOBBLE }),
    )
  }
  return out
}

/** Порядок рассыпания у щелчка: волна слева направо и сверху вниз (0..1). */
export const snapOrder = (u: number, up: number) => 0.6 * u + 0.4 * (1 - up)

const angel: Build = (r, L) => {
  const out: Particle[] = []
  const core = pick(L, 0)
  const wing = pick(L, 1)
  const cy = 0.6 * H
  out.push(part({ kind: 'sprite', life: 2200, y: cy, vy: 0.75, s0: 0.3, s1: 0.18, c0: hot(core, 0.6), c1: core, glow: L.glow }))
  out.push(part({ kind: 'ground', born: 150, life: 2050, y: cy + 0.42, vy: 0.75, s0: 0.05, s1: 0.16, c0: hot(core, 0.5), c1: core, flags: TWINKLE, fade: 0.7 }))
  for (const side of [-1, 1])
    for (let p = 0; p < 7; p++) {
      const a = ((-15 + (120 * p) / 6) * Math.PI) / 180
      const len = 0.55 - (0.25 * p) / 6
      for (let j = 0; j < 4; j++) {
        const d = 0.08 + ((j + 1) / 4) * len
        const born = 120 + 160 * (j / 3) + 35 * p
        const c = mix(core, wing, j / 3)
        out.push(part({ kind: 'sprite', shape: j === 3 ? 'petal' : 'glow', born, life: 2200 - born, x: side * Math.cos(a) * d, y: cy + Math.sin(a) * d, vy: 0.75, s0: 0.012, s1: 0.075 - 0.01 * p * 0.6, c0: hot(c, 0.3), c1: c, flags: HOLD, fade: 0.7, glow: L.glow }))
      }
    }
  for (let i = 0; i < 8 + 5; i++) {
    const c = pick(L, r())
    out.push(part({ kind: 'sprite', shape: 'petal', born: between(r, 300, 1200), life: between(r, 1600, 2200), x: spread(r) * 0.8, y: between(r, 2.2, 2.9), vy: -0.35, spin: spread(r) * 3, ang: r() * TAU, s0: 0.05, s1: 0.04, c0: c, c1: c, fade: 0.6, flags: WOBBLE }))
  }
  out.push(part({ kind: 'segment', life: 900, vy: 7, s0: 0.25, s1: 0.02, c0: core, c1: core, alpha: 0.45, fade: 0.2, glow: L.glow }))
  out.push(...shockS(L, 1.4))
  return out
}

const ringFlash: Build = (r, L) => {
  const out: Particle[] = [flash(pick(L, 0), 2, MID)]
  const tor = (born: number, y: number, s: number, nx: number, ny: number, nz: number, spin: number, a: RGB, b: RGB) =>
    out.push(part({ kind: 'torus', born, life: 700, y, vx: nx, vy: ny, vz: nz, s0: s, s1: s, spin, c0: hot(a, 0.4), c1: b, fade: 0.3, glow: L.glow }))
  tor(0, MID, 0.6, 0, 1, 0, 4, pick(L, 0), pick(L, 1))
  tor(65, MID, 0.45, 0, 0, 1, -3, pick(L, 1), pick(L, 0))
  tor(130, 0.1, 0.95, 0, 1, 0, 2, pick(L, 1), pick(L, 0))
  out.push(...shockS(L, 2.6, 130))
  for (let i = 0; i < 14 + 2 * 5; i++) {
    const a = r() * TAU
    const sp = between(r, 4, 6.5)
    const c = pick(L, r())
    out.push(part({ kind: 'streak', life: between(r, 380, 540), y: MID, vx: Math.cos(a) * sp, vy: spread(r) * 0.6, vz: Math.sin(a) * sp, drag: 4, s0: 0.04, s1: 0.02, c0: hot(c, 0.6), c1: c, glow: L.glow }))
  }
  return out
}

const BLOOD = hex('#c0141e')
const BLOOD_DARK = hex('#5a0610')

const blood: Build = (r) => {
  const out: Particle[] = []
  const col = () => mix(BLOOD, BLOOD_DARK, r() * 0.4)
  for (let i = 0; i < 24 + 4 * 5; i++) {
    const a = r() * TAU
    const sp = between(r, 1.2, 3.6)
    out.push(part({ kind: 'sprite', life: between(r, 900, 1400), y: 0.03, vx: Math.cos(a) * sp, vy: between(r, 2.6, 5.4), vz: Math.sin(a) * sp * 0.6, drag: 1.4, grav: -11, s0: 0.08, s1: 0.05, c0: col(), c1: BLOOD_DARK, fade: 0.7, flags: LAND | SOLID }))
  }
  for (let i = 0; i < 12 + 2 * 5; i++) {
    const a = r() * TAU
    const sp = between(r, 2.5, 5)
    out.push(part({ kind: 'streak', life: between(r, 420, 620), y: 0.6 * H, vx: Math.cos(a) * sp, vy: between(r, 1.5, 3.5), vz: Math.sin(a) * sp * 0.6, drag: 2.5, grav: -9, s0: 0.05, s1: 0.03, c0: col(), c1: BLOOD_DARK, flags: SOLID }))
  }
  for (let i = 0; i < 5 + 2; i++) {
    const a = r() * TAU
    const d = r() * 0.9
    out.push(part({ kind: 'groundFill', born: between(r, 250, 500), life: 2600, x: Math.cos(a) * d, y: 0, z: Math.sin(a) * d, s0: 0.02, s1: between(r, 0.18, 0.4), c0: col(), c1: BLOOD_DARK, alpha: 0.9, fade: 0.75, flags: SOLID }))
  }
  return out
}

const GOLD = hex('#ffe680')
const STORM_BOLT = hex('#cce6ff')
const STORM_SPARK = hex('#ffd980')

const storm: Build = (r, L) => {
  const out: Particle[] = [flash(mix(pick(L, 0), hex('#fffae6'), 0.7), 1.4, MID), ...shockS(L, 1.2), ...shockS(L, 2.6, 450)]
  for (let i = 0; i < 4; i++) {
    const tilt = 0.2 + 0.25 * i
    const c = mix(pick(L, i / 4), GOLD, 0.5)
    out.push(part({ kind: 'torus', born: 70 * i, life: 900, y: MID + (i - 1.5) * 0.25, vx: 0, vy: Math.cos(tilt), vz: Math.sin(tilt) * (i % 2 ? 1 : -1), s0: 0.18 + 0.08 * i, s1: 0, spin: i % 2 ? 3 : -3, c0: hot(c, 0.4), c1: c, fade: 0.35, glow: L.glow }))
  }
  for (let i = 0; i < 8; i++) {
    const born = r() * 700
    const life = between(r, 160, 280)
    const a = r() * TAU
    const len = between(r, 0.35, 0.95)
    const c = mix(STORM_BOLT, pick(L, 0), 0.3)
    const mx = Math.cos(a) * len * 0.5 + spread(r) * 0.12
    const my = MID + Math.sin(a) * len * 0.5 + spread(r) * 0.12
    out.push(part({ kind: 'segment', born, life, y: MID, vx: mx, vy: my - MID, s0: 0.03, s1: 0.03, c0: c, c1: c, flags: FLICKER, glow: L.glow }))
    out.push(part({ kind: 'segment', born, life, x: mx, y: my, vx: Math.cos(a) * len - mx, vy: MID + Math.sin(a) * len - my, s0: 0.03, s1: 0.03, c0: c, c1: c, flags: FLICKER, glow: L.glow }))
  }
  const n = 36 + 4 * 5
  for (let i = 0; i < n; i++) {
    const u = i / n
    const c = i % 4 === 3 ? STORM_SPARK : pick(L, u)
    out.push(part({ kind: 'sprite', born: between(r, 150, 650), life: 1300 - 400 * u, y: r() * 0.4 * H, vy: between(r, 1.4, 3), swR: 0.15 + 0.65 * u, swS: 6.5, ang: r() * TAU, s0: 0.05, s1: 0.015, c0: hot(c, 0.3), c1: c, fade: 0.5, glow: L.glow }))
  }
  out.push(part({ kind: 'groundFill', life: 1300, y: 0.01, s0: 0.3, s1: 1.3, c0: pick(L, 0), c1: pick(L, 1), alpha: 0.35, fade: 0.4 }))
  return out
}

const salute: Build = (r, L) => {
  const out: Particle[] = []
  const top = 1.1 + 0.6 * H
  const vy = top / 0.48
  for (let i = 0; i < 6; i++) {
    const c = pick(L, 0)
    out.push(part({ kind: 'sprite', shape: 'square', born: i * 55, life: 260, y: (vy * i * 55) / 1000, s0: 0.07, s1: 0.02, c0: hot(c, 0.6), c1: c, glow: L.glow }))
  }
  out.push(flash(pick(L, 0), 1.4, top, 480))
  const ball = (at: number, x: number, y: number, n: number, sp: number) => {
    for (let i = 0; i < n; i++) {
      const v = sphere(r, sp)
      const c = pick(L, i / n)
      out.push(part({ kind: 'sprite', shape: 'square', born: at, life: between(r, 900, 1300), x, y, ...v, drag: 2.6, grav: -1.6, s0: 0.075, s1: 0.02, c0: hot(c, 0.5), c1: c, fade: 0.45, flags: TWINKLE, ang: r() * TAU, glow: L.glow }))
    }
  }
  ball(480, 0, top, 18 + 2 * 5, 3.6)
  ball(640, -0.7, top + 0.3, 8, 1.8)
  ball(760, 0.7, top + 0.1, 8, 1.8)
  ball(880, 0.2, top - 0.4, 8, 1.8)
  return out
}

const waves: Build = (r, L) => {
  const out: Particle[] = [flash(pick(L, 0), 1.6, MID)]
  for (let p = 0; p < 4; p++) {
    const at = 150 * p
    const c = pick(L, p / 4)
    out.push(...shockS({ ...L, mode: 'solid', c1: c, c2: c }, (1.5 + 0.9 * p) * 1.0, at, 0.02 + 0.004 * p))
    for (let i = 0; i < 6; i++) {
      const a = r() * TAU
      const sp = 2.6 + 1.3 * p
      out.push(part({ kind: 'sprite', shape: 'square', born: at, life: between(r, 520, 720), y: 0.05, vx: Math.cos(a) * sp, vy: between(r, 0.5, 1.1), vz: Math.sin(a) * sp, drag: 3, grav: -2.5, s0: 0.06, s1: 0.02, c0: hot(c, 0.4), c1: c, glow: 0.6 * L.glow }))
    }
  }
  return out
}

const galaxy: Build = (r, L) => {
  const c1 = pick(L, 0)
  const out: Particle[] = [part({ kind: 'sprite', life: 1800, y: MID, vy: 0.35, s0: 0.55, s1: 0.1, c0: hot(c1, 0.7), c1, glow: Math.max(0.5, L.glow) }), ...shockS(L, 2)]
  const per = 8 + 5
  for (let arm = 0; arm < 3; arm++)
    for (let j = 0; j < per; j++) {
      const t = j / (per - 1)
      const born = t * 260
      const c = pick(L, t)
      out.push(part({ kind: 'sprite', shape: 'square', born, life: 1800 - born, y: MID, vy: between(r, 0.55, 1.05) * 0.5, swR: 0.15 + 0.9 * t, swS: 3.4 - 1.6 * t, ang: (arm * TAU) / 3 + t * 3.2, s0: 0.1 - 0.05 * t, s1: 0.02, c0: hot(c, 0.4), c1: c, fade: 0.5, glow: L.glow }))
    }
  for (let i = 0; i < 10 + 5; i++) {
    const c = pick(L, r())
    out.push(part({ kind: 'sprite', shape: 'star', born: r() * 700, life: between(r, 700, 1200), x: spread(r) * 0.9, y: MID + spread(r) * 0.8, z: spread(r) * 0.9, vy: 0.3, s0: 0.11, s1: 0.03, c0: hot(c, 0.5), c1: c, flags: TWINKLE, ang: r() * TAU, glow: L.glow }))
  }
  return out
}

const ICE = hex('#b8e6ff')

const freeze: Build = (r, L) => {
  const out: Particle[] = [...shockS(L, 1.8, 650)]
  const n = 12 + 5
  for (let i = 0; i < n; i++) {
    const t = i / n
    const a = i * 2.39996
    const rad = WID * between(r, 0.55, 1.05)
    const x = Math.cos(a) * rad
    const z = Math.sin(a) * rad
    const y = 0.15 + t * (H - 0.2)
    const half = between(r, 0.06, 0.11) * 1.6
    const c = mix(pick(L, t), ICE, 0.55)
    out.push(part({ kind: 'cube', born: t * 200, life: 650 - t * 200, x, y, z, s0: half, s1: half, c0: hot(c, 0.3), c1: c, fade: 0.95, flags: HOLD, glow: L.glow }))
    out.push(part({ kind: 'cube', born: 650, life: 900, x, y, z, vx: x * 5, vy: between(r, 0.8, 2), vz: z * 5, drag: 1.4, grav: -6, s0: 0.16, s1: 0.06, c0: hot(c, 0.3), c1: c, fade: 0.55, glow: L.glow }))
  }
  for (let i = 0; i < 14 + 5; i++)
    out.push(part({ kind: 'sprite', shape: 'square', born: between(r, 650, 850), life: 800, x: spread(r) * 0.6, y: between(r, 0.3, H), z: spread(r) * 0.4, vy: 0.2, grav: -0.8, s0: 0.045, s1: 0.01, c0: [255, 255, 255], c1: ICE, flags: TWINKLE, ang: r() * TAU }))
  return out
}

const COAL = hex('#2b1a12')

const flame: Build = (r, L) => {
  const out: Particle[] = [flash(pick(L, 0), 1.3, MID), ...shockS(L, 1.4)]
  const n = 24 + 3 * 5
  for (let i = 0; i < n; i++) {
    const c = pick(L, r())
    out.push(part({ kind: 'sprite', shape: 'square', born: (i / n) * 600, life: between(r, 700, 1200), x: spread(r) * 0.6 * WID, y: between(r, 0.05, 0.35), z: spread(r) * 0.6 * WID, vy: between(r, 1.3, 2.4), drag: 0.8, s0: between(r, 0.13, 0.18), s1: 0.02, c0: hot(c, 0.7), c1: mix(c, COAL, 0.8), fade: 0.4, glow: Math.max(0.5, L.glow), flags: FLICKER }))
  }
  for (let i = 0; i < 8 + 5; i++) {
    const c = pick(L, 0)
    out.push(part({ kind: 'sprite', shape: 'square', born: r() * 600, life: 1100, x: spread(r) * 0.3, y: 0.2, vy: between(r, 1.8, 2.8), vx: spread(r) * 0.3, drag: 0.5, s0: 0.04, s1: 0.01, c0: hot(c, 0.9), c1: c }))
  }
  return out
}

const combo: Build = (r, L) => {
  const out: Particle[] = [flash(pick(L, 0), 1.8, MID), ...shockS(L, 2)]
  const normals: [number, number, number][] = [
    [0, 1, 0],
    [0.3, 0.2, 1],
    [-0.4, 0.4, 1],
  ]
  normals.forEach(([nx, ny, nz], i) =>
    out.push(part({ kind: 'torus', born: 90 * i, life: 650, y: MID, vx: nx, vy: ny, vz: nz, s0: 0.3 + 0.13 * i, s1: 0, spin: [3, 1, -1][i], c0: hot(pick(L, i / 3), 0.4), c1: pick(L, 1), fade: 0.35, glow: L.glow })),
  )
  for (let i = 0; i < 12 + 2 * 5; i++) {
    const v = sphere(r, between(r, 2.6, 4.6))
    const c = pick(L, r())
    out.push(part({ kind: 'sprite', shape: 'star', life: between(r, 800, 1100), y: MID, ...v, vy: v.vy + 0.5, drag: 3.2, spin: spread(r) * 6, s0: 0.17, s1: 0.05, c0: hot(c, 0.4), c1: c, flags: TWINKLE, ang: r() * TAU, glow: L.glow }))
  }
  for (let i = 0; i < 5 + 2; i++) {
    const c = pick(L, r())
    out.push(part({ kind: 'sprite', shape: 'heart', born: r() * 250, life: between(r, 1200, 1600), x: spread(r) * 0.9, y: MID, vy: between(r, 1.1, 1.7), drag: 1.1, s0: 0.16, s1: 0.1, c0: hot(c, 0.3), c1: c, fade: 0.55, flags: WOBBLE, ang: r() * TAU, glow: L.glow }))
  }
  return out
}

/** Рэгдолл — тело кусками, рисуется отдельно (fxScenes); здесь вспышка и пыль распада. */
const ragdollDust: Build = (r, L) => {
  const out: Particle[] = []
  for (let i = 0; i < 60; i++) {
    const c = mix(pick(L, 0), pick(L, 1), r())
    out.push(part({ kind: 'sprite', shape: 'square', born: RAGDOLL_CRUMBLE + r() * 200, life: between(r, 700, 1100), x: spread(r) * 1.1, y: between(r, 0.05, 0.35), vx: spread(r) * 0.6, vy: between(r, 0.4, 1.2), drag: 1.2, grav: -1, s0: 0.035, s1: 0.008, c0: hot(c, 0.4), c1: c, glow: L.glow }))
  }
  return out
}

/** Искра, столб и разлом — сцены мода Spark, MillaPillar и Rift. */
const spark: Build = (r, L) => {
  const out: Particle[] = [flash(pick(L, 0), 1.7, MID), ...shockS(L, 1.4, 0, 0.05)]
  const n = 18 + 5
  for (let i = 0; i < n; i++) {
    const u = spread(r)
    const a = r() * TAU
    const q = Math.sqrt(1 - u * u)
    const sp = between(r, 3.2, 6.6)
    const c = pick(L, i / n)
    out.push(part({ kind: 'streak', life: between(r, 480, 800), y: MID, vx: Math.cos(a) * q * sp, vy: Math.abs(u) * sp * 0.8 + 0.6, vz: Math.sin(a) * q * sp, drag: 2.6, grav: -4, s0: 0.07, s1: 0.02, c0: hot(c, 0.85), c1: c, fade: 0.4, glow: Math.max(0.85, L.glow) }))
  }
  return out
}

const millaPillar: Build = (r, L) => {
  const rows = 14
  const rowMs = 38
  const step = 0.32
  const out: Particle[] = shockS(L, 2.2, 0, 0.03)
  for (let row = 0; row < rows; row++) {
    const up = row / rows
    const c = pick(L, up)
    const side = 0.5 * (1 - up * 0.6)
    for (let cell = 0; cell < 4; cell++) {
      const a = (TAU * (cell + r() * 0.5)) / 4 + row * 0.4
      out.push(part({ kind: 'sprite', shape: 'square', born: row * rowMs, life: between(r, 520, 680), x: Math.cos(a) * side * 0.5, y: 0.1 + row * step, z: Math.sin(a) * side * 0.5, vy: 0.5 + up * 1.2, s0: 0.2 * (1 - up * 0.5), s1: 0.04, c0: hot(c, 0.5), c1: c, fade: 0.3, glow: Math.max(0.5, L.glow) }))
    }
  }
  for (let i = 0; i < 12 + 5 * 2; i++) {
    const c = pick(L, r())
    out.push(part({ kind: 'sprite', shape: 'square', born: r() * rows * rowMs, life: between(r, 900, 1400), x: spread(r) * 0.35, y: 0.1, z: spread(r) * 0.35, vx: spread(r) * 0.3, vy: between(r, 2.4, 4.4), vz: spread(r) * 0.3, drag: 0.6, s0: 0.06, s1: 0.015, c0: hot(c, 0.6), c1: c, glow: L.glow, flags: TWINKLE }))
  }
  out.push(flash(pick(L, 0), 1.2, rows * step, rows * rowMs))
  return out
}

const rift: Build = (r, L) => {
  const steps = 6
  const out: Particle[] = [flash(pick(L, 0), 1.5, 0.2), ...shockS(L, 3.2, 0, 0.03)]
  for (let crack = 0; crack < 8; crack++) {
    const a = (TAU * crack) / 8
    for (let s = 0; s < steps; s++) {
      const born = s * 55
      const d = 0.5 + s * 0.45
      const c = pick(L, s / steps)
      const x = Math.cos(a) * d
      const z = Math.sin(a) * d
      out.push(part({ kind: 'sprite', shape: 'square', born, life: 420, x, y: 0.05, z, s0: 0.11, s1: 0.11, c0: hot(c, 0.5), c1: c, fade: 0.3, glow: Math.max(0.5, L.glow) }))
      out.push(part({ kind: 'sprite', shape: 'square', born, life: between(r, 520, 720), x, y: 0.1, z, vx: spread(r) * 0.5, vy: between(r, 2, 3.8), vz: spread(r) * 0.5, grav: -7, s0: 0.07, s1: 0.02, c0: hot(c, 0.4), c1: c, glow: 0.7 * L.glow }))
    }
  }
  return out
}

/** Когда рэгдолл крошится (в моде 2 с лежит; в петле магазина — раньше, иначе петля длиннее 2,5 с). */
export const RAGDOLL_CRUMBLE = 1000

interface Def {
  build: Build
  body: Body
  dur: number
  peak: number
}

const DEFS: Record<string, Def> = {
  lightning: { build: lightning, body: 'fall', dur: 620, peak: 70 },
  burst: { build: burst, body: 'fall', dur: 1150, peak: 300 },
  soul: { build: soul, body: 'fall', dur: 1900, peak: 760 },
  confetti: { build: confetti, body: 'fall', dur: 1900, peak: 520 },
  shards: { build: shards, body: 'fall', dur: 1300, peak: 250 },
  frag: { build: frag, body: 'gone', dur: 1150, peak: 380 },
  pillar: { build: pillar, body: 'fall', dur: 1900, peak: 420 },
  ringFlash: { build: ringFlash, body: 'fall', dur: 830, peak: 330 },
  pixels: { build: pixels, body: 'gone', dur: 1500, peak: 420 },
  glitch: { build: glitch, body: 'glitch', dur: 950, peak: 330 },
  tombstone: { build: tombstone, body: 'fall', dur: 2400, peak: 1000 },
  snap: { build: snap, body: 'snap', dur: 2200, peak: 640 },
  angel: { build: angel, body: 'fall', dur: 2200, peak: 820 },
  blood: { build: blood, body: 'fall', dur: 2200, peak: 330 },
  storm: { build: storm, body: 'fall', dur: 1500, peak: 470 },
  ragdoll: { build: ragdollDust, body: 'ragdoll', dur: 1900, peak: 420 },
  salute: { build: salute, body: 'fall', dur: 2000, peak: 640 },
  waves: { build: waves, body: 'fall', dur: 1100, peak: 470 },
  galaxy: { build: galaxy, body: 'fall', dur: 1800, peak: 640 },
  freeze: { build: freeze, body: 'freeze', dur: 1500, peak: 760 },
  flame: { build: flame, body: 'fall', dur: 1700, peak: 640 },
  combo: { build: combo, body: 'fall', dur: 1700, peak: 420 },
  spark: { build: spark, body: 'fall', dur: 800, peak: 130 },
  millaPillar: { build: millaPillar, body: 'fall', dur: 1700, peak: 520 },
  rift: { build: rift, body: 'fall', dur: 1000, peak: 330 },
}

export const KILL_STYLES = Object.keys(DEFS)

export function killScene(style: string, r: Rand, look: Look = KILL_LOOK): KillScene {
  const def = DEFS[style] ?? DEFS.burst
  return { parts: def.build(r, look), body: def.body, dur: def.dur, peak: def.peak }
}
