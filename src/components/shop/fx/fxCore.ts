/**
 * Движок превью эффектов магазина (01.12.2026). Частица устроена как в моде (FxPool в
 * millida-mod): положение — замкнутая формула от рождения (скорость с затуханием, гравитация,
 * вращение вокруг точки), поэтому любой кадр петли рисуется сразу, без пошаговой симуляции,
 * и статичный кадр для лёгкого режима — тот же вызов с другим временем.
 *
 * Единицы — блоки Minecraft. Холст маленький (100×100) и растягивается без сглаживания:
 * пиксель холста = пиксель скина, частицы — квадраты, как в игре.
 */

export type RGB = readonly [number, number, number]

/** Логический размер холста. */
export const W = 100
/** Пикселей на блок: фигура игрока 32 px = 1,8 блока. */
export const B = 18
export const CX = 50
/** Линия земли (ноги). */
export const GY = 80
/** Наклон камеры: блок к зрителю — 0,3 блока вниз на экране. */
export const ZK = 0.3

export const sx = (x: number) => CX + x * B
export const sy = (y: number, z = 0) => GY - y * B + z * B * ZK

/* ---------- цвет ---------- */

export const hex = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
export const WHITE: RGB = [255, 255, 255]
export const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
/** hot(c, k) из мода: подмес белого — «горячее ядро». */
export const hot = (c: RGB, k: number): RGB => mix(c, WHITE, k)

export function hsv(h: number, s: number, v: number): RGB {
  h = ((h % 1) + 1) % 1
  const i = Math.floor(h * 6)
  const f = h * 6 - i
  const p = v * (1 - s)
  const q = v * (1 - f * s)
  const u = v * (1 - (1 - f) * s)
  const [r, g, b] = [
    [v, u, p],
    [q, v, p],
    [p, v, u],
    [p, q, v],
    [u, p, v],
    [v, p, q],
  ][i % 6]
  return [r * 255, g * 255, b * 255]
}

const cssCache = new Map<number, string>()
/** Цвет в строку с округлением до 64 ступеней на канал: палитра пиксель-арта и кэш строк. */
export function cssOf(c: RGB): string {
  const r = Math.max(0, Math.min(255, c[0])) >> 2
  const g = Math.max(0, Math.min(255, c[1])) >> 2
  const b = Math.max(0, Math.min(255, c[2])) >> 2
  const key = (r << 12) | (g << 6) | b
  let s = cssCache.get(key)
  if (!s) {
    s = '#' + [r, g, b].map((v) => ((v << 2) | (v >> 4)).toString(16).padStart(2, '0')).join('')
    cssCache.set(key, s)
  }
  return s
}

/** Настройки вида из мода: режим цвета, два цвета, свечение. */
export interface Look {
  mode: 'solid' | 'gradient' | 'chroma'
  c1: RGB
  c2: RGB
  glow: number
}

/** pick(t) мода: solid — первый цвет, gradient — смесь, chroma — радуга, плывущая во времени (4 с на круг). */
export function pick(look: Look, t: number, now = 0): RGB {
  if (look.mode === 'solid') return look.c1
  if (look.mode === 'gradient') return mix(look.c1, look.c2, t)
  return hsv((now % 4000) / 4000 + t, 0.75, 1)
}

/* ---------- случай и кривые ---------- */

/** Сид из имени: петля одного вида одинакова при каждом показе. */
export function seedOf(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

export type Rand = () => number
/** mulberry32. */
export function rng(seed: number): Rand {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export const between = (r: Rand, a: number, b: number) => a + (b - a) * r()
export const spread = (r: Rand) => r() * 2 - 1
export const clamp01 = (k: number) => (k < 0 ? 0 : k > 1 ? 1 : k)
export const outCubic = (k: number) => 1 - (1 - k) ** 3
export const outQuad = (k: number) => 1 - (1 - k) * (1 - k)
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k
export const TAU = Math.PI * 2

/** HOLD мода: первые 25 % жизни — вырастание с отскоком, потом 1, с 75 % — к 0,7. */
export function popHold(k: number): number {
  if (k < 0.25) {
    const x = k / 0.25
    const c = 1.70158
    return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2
  }
  if (k < 0.75) return 1
  return 1 - 0.3 * ((k - 0.75) / 0.25)
}

/* ---------- частица ---------- */

export const TWINKLE = 1
export const FLICKER = 2
export const POP = 4
export const WOBBLE = 8
export const LAND = 16
export const HOLD = 32
/** Рисуется обычным наложением, не светом (кровь, пыль). */
export const SOLID = 64

export type Kind = 'sprite' | 'ground' | 'groundFill' | 'streak' | 'segment' | 'cube' | 'torus'
export type Shape = 'glow' | 'star' | 'square' | 'petal' | 'heart'

export interface Particle {
  kind: Kind
  shape: Shape
  /** мс времени сцены */
  born: number
  life: number
  x: number
  y: number
  z: number
  /** Скорость, блок/с; у отрезка — вектор до второго конца; у кольца — нормаль. */
  vx: number
  vy: number
  vz: number
  drag: number
  /** блок/с², минус — вниз */
  grav: number
  /** Вращение вокруг точки рождения: радиус от и до, скорость рад/с, начальный угол. */
  swR: number
  swR1: number
  swS: number
  ang: number
  /** Полусторона, блоки: от и до. */
  s0: number
  s1: number
  c0: RGB
  c1: RGB
  alpha: number
  /** Доля жизни, с которой частица гаснет. */
  fade: number
  glow: number
  flags: number
  spin: number
}

export function part(o: Partial<Particle> & { kind: Kind }): Particle {
  return {
    shape: 'glow',
    born: 0,
    life: 500,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    drag: 0,
    grav: 0,
    swR: 0,
    swR1: NaN,
    swS: 0,
    ang: 0,
    s0: 0.1,
    s1: 0.1,
    c0: WHITE,
    c1: WHITE,
    alpha: 1,
    fade: 0.5,
    glow: 0,
    flags: 0,
    spin: 0,
    ...o,
  }
}

/* ---------- пиксельная кисть ---------- */

/** Рисует только целыми пикселями: холст растянут без сглаживания, полупиксели размыли бы клетку. */
export class Pix {
  constructor(readonly g: CanvasRenderingContext2D) {}

  /** false — рисовать нечего (прозрачно). */
  paint(c: RGB, a: number): boolean {
    if (a <= 0.01) return false
    this.g.globalAlpha = a > 1 ? 1 : a
    this.g.fillStyle = cssOf(c)
    return true
  }

  dot(x: number, y: number, w = 1, h = w) {
    this.g.fillRect(Math.round(x - w / 2), Math.round(y - h / 2), w, h)
  }

  /** Залитый круг лесенкой: по прямоугольнику на строку, строки не перекрываются. */
  disc(x: number, y: number, r: number) {
    const cx = Math.round(x)
    const cy = Math.round(y)
    const R = Math.round(r)
    if (R <= 0) return this.g.fillRect(cx, cy, 1, 1)
    for (let dy = -R; dy <= R; dy++) {
      const w = Math.floor(Math.sqrt((R + 0.5) ** 2 - dy * dy))
      this.g.fillRect(cx - w, cy + dy, 2 * w + 1, 1)
    }
  }

  /** Залитый эллипс (лужа, пятно на земле). */
  oval(x: number, y: number, rx: number, ry: number) {
    const cx = Math.round(x)
    const cy = Math.round(y)
    const RY = Math.max(0, Math.round(ry))
    if (rx < 0.5) return this.g.fillRect(cx, cy, 1, 1)
    for (let dy = -RY; dy <= RY; dy++) {
      const k = RY ? dy / (RY + 0.5) : 0
      const w = Math.round(rx * Math.sqrt(Math.max(0, 1 - k * k)))
      this.g.fillRect(cx - w, cy + dy, 2 * w + 1, 1)
    }
  }

  /** Контур эллипса толщиной th: кольцо ударной волны по земле. */
  ring(x: number, y: number, rx: number, ry: number, th = 1) {
    const n = Math.max(12, Math.ceil(TAU * Math.max(rx, ry) * 1.2))
    let px = NaN
    let py = NaN
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU
      const qx = Math.round(x + Math.cos(a) * rx)
      const qy = Math.round(y + Math.sin(a) * ry)
      if (qx === px && qy === py) continue
      px = qx
      py = qy
      this.g.fillRect(qx - (th >> 1), qy - (th >> 1), th, th)
    }
  }

  /** Линия толщиной w без перекрытий: по столбцам для пологой, по строкам для крутой. */
  line(x0: number, y0: number, x1: number, y1: number, w = 1) {
    const dx = x1 - x0
    const dy = y1 - y0
    const g = this.g
    const half = w >> 1
    if (Math.abs(dx) >= Math.abs(dy)) {
      const a = Math.round(Math.min(x0, x1))
      const b = Math.round(Math.max(x0, x1))
      for (let x = a; x <= b; x++) {
        const k = dx ? (x - x0) / dx : 0
        g.fillRect(x, Math.round(y0 + dy * k) - half, 1, w)
      }
    } else {
      const a = Math.round(Math.min(y0, y1))
      const b = Math.round(Math.max(y0, y1))
      for (let y = a; y <= b; y++) {
        const k = dy ? (y - y0) / dy : 0
        g.fillRect(Math.round(x0 + dx * k) - half, y, w, 1)
      }
    }
  }

  /** Звезда-крестик (STAR): четыре луча, при размере от 3 px — слабые диагонали. */
  star(x: number, y: number, r: number, a: number) {
    const cx = Math.round(x)
    const cy = Math.round(y)
    const R = Math.max(1, Math.round(r))
    const g = this.g
    g.fillRect(cx - R, cy, 2 * R + 1, 1)
    g.fillRect(cx, cy - R, 1, R)
    g.fillRect(cx, cy + 1, 1, R)
    if (R >= 3) {
      g.globalAlpha = Math.min(1, a * 0.35)
      const d = R >> 1
      for (let i = 1; i <= d; i++) {
        g.fillRect(cx - i, cy - i, 1, 1)
        g.fillRect(cx + i, cy - i, 1, 1)
        g.fillRect(cx - i, cy + i, 1, 1)
        g.fillRect(cx + i, cy + i, 1, 1)
      }
    }
  }

  /** Сердце 7×6 клеток. */
  heart(x: number, y: number, r: number) {
    const cell = Math.max(1, Math.round((r * 2) / 7))
    const ox = Math.round(x) - Math.floor((7 * cell) / 2)
    const oy = Math.round(y) - Math.floor((6 * cell) / 2)
    for (let row = 0; row < HEART.length; row++) {
      const [from, len] = HEART[row]
      this.g.fillRect(ox + from * cell, oy + row * cell, len * cell, cell)
    }
    // первая строка — две доли
    this.g.fillRect(ox + 4 * cell, oy, 2 * cell, cell)
  }

  /** Рамка-квадрат (SQUARE атласа): контур, мелкий — залитый. */
  box(x: number, y: number, r: number) {
    const R = Math.round(r)
    const cx = Math.round(x)
    const cy = Math.round(y)
    const g = this.g
    if (R <= 1) return g.fillRect(cx - R, cy - R, 2 * R + 1 || 1, 2 * R + 1 || 1)
    const s = 2 * R + 1
    g.fillRect(cx - R, cy - R, s, 1)
    g.fillRect(cx - R, cy + R, s, 1)
    g.fillRect(cx - R, cy - R + 1, 1, s - 2)
    g.fillRect(cx + R, cy - R + 1, 1, s - 2)
  }
}

/** Строки сердца: [с какой клетки, сколько]; доли первой строки дорисовываются отдельно. */
const HEART: [number, number][] = [
  [1, 2],
  [0, 7],
  [0, 7],
  [1, 5],
  [2, 3],
  [3, 1],
]

/* ---------- кадр частиц ---------- */

/** Состояние частицы в момент t (мс сцены) или null — ещё не родилась / уже погасла. */
export interface PState {
  x: number
  y: number
  z: number
  /** полусторона, блоки */
  s: number
  a: number
  c: RGB
  k: number
  ts: number
}

export function stateAt(p: Particle, t: number): PState | null {
  const age = t - p.born
  if (age < 0 || age >= p.life) return null
  const k = age / p.life
  const ts = age / 1000
  const d = p.drag > 0 ? (1 - Math.exp(-p.drag * ts)) / p.drag : ts
  let x = p.x
  let y = p.y
  let z = p.z
  if (p.kind !== 'segment' && p.kind !== 'torus') {
    x += p.vx * d
    y += p.vy * d + 0.5 * p.grav * ts * ts
    z += p.vz * d
  }
  if (p.swR) {
    const R = Number.isNaN(p.swR1) ? p.swR : lerp(p.swR, p.swR1, k)
    const a = p.ang + p.swS * ts
    x += Math.cos(a) * R
    z += Math.sin(a) * R
  }
  if (p.flags & LAND && y < p.y) y = p.y
  if (p.flags & WOBBLE) {
    x += 0.04 * Math.sin(7 * ts + p.ang)
    z += 0.04 * Math.cos(6 * ts + p.ang)
  }
  let s = p.flags & HOLD ? p.s1 * popHold(k) : lerp(p.s0, p.s1, outCubic(k))
  if (p.flags & POP && k > 0.85) s *= 1 + (k - 0.85) * 3
  let a = p.alpha * (k < 0.08 ? outQuad(k / 0.08) : 1)
  if (k > p.fade) a *= 1 - ((k - p.fade) / (1 - p.fade)) ** 2
  if (p.flags & TWINKLE) a *= 0.55 + 0.45 * Math.sin(9 * ts + 3 * p.ang)
  if (p.flags & FLICKER && Math.floor(age / 40) % 2) a *= 0.45
  return { x, y, z, s, a, c: mix(p.c0, p.c1, k), k, ts }
}

/**
 * Рисует частицы в момент t. `dim` — общий множитель прозрачности (затухание конца петли).
 * Сначала обычные (кровь, пыль), потом светящиеся сложением цветов — как аддитивный атлас мода.
 */
export function drawParticles(px: Pix, list: readonly Particle[], t: number, dim = 1) {
  const g = px.g
  g.globalCompositeOperation = 'source-over'
  for (const p of list) if (p.flags & SOLID) drawOne(px, p, t, dim)
  g.globalCompositeOperation = 'lighter'
  for (const p of list) if (!(p.flags & SOLID)) drawOne(px, p, t, dim)
  g.globalCompositeOperation = 'source-over'
  g.globalAlpha = 1
}

function drawOne(px: Pix, p: Particle, t: number, dim: number) {
  const st = stateAt(p, t)
  if (!st) return
  const a = st.a * dim
  if (a <= 0.01) return
  const X = sx(st.x)
  const Y = sy(st.y, st.z)
  const r = st.s * B
  const c = st.c
  switch (p.kind) {
    case 'sprite': {
      if (p.glow > 0 && r >= 1 && px.paint(c, a * p.glow * 0.08)) px.disc(X, Y, Math.min(r * 1.6, r + 6))
      drawSprite(px, p.shape, X, Y, r, c, a, st.ts * p.spin + p.ang)
      return
    }
    case 'ground': {
      const th = r > 30 ? 2 : 1
      if (p.glow > 0 && px.paint(c, a * p.glow * 0.3)) px.ring(X, Y, r * 1.08, r * 1.08 * ZK, th + 1)
      if (px.paint(c, a)) px.ring(X, Y, r, r * ZK, th)
      return
    }
    case 'groundFill': {
      if (px.paint(c, a)) px.oval(X, Y, r, r * ZK)
      return
    }
    case 'streak': {
      const ts = st.ts
      const damp = p.drag > 0 ? Math.exp(-p.drag * ts) : 1
      const vx = p.vx * damp
      const vy = p.vy * damp + p.grav * ts
      const vz = p.vz * damp
      const sp = Math.hypot(vx, vy, vz) || 1
      const len = Math.min(1.2, 0.05 + sp * 0.06)
      const ex = st.x - (vx / sp) * len
      const ey = st.y - (vy / sp) * len
      const ez = st.z - (vz / sp) * len
      const w = Math.max(1, Math.round(r * 2))
      if (p.glow > 0 && px.paint(c, a * p.glow * 0.3)) px.line(X, Y, sx(ex), sy(ey, ez), w + 2)
      if (px.paint(hot(c, 0.3), a)) px.line(X, Y, sx(ex), sy(ey, ez), w)
      return
    }
    case 'segment': {
      const x2 = sx(st.x + p.vx)
      const y2 = sy(st.y + p.vy, st.z + p.vz)
      const w = Math.max(1, Math.round(r * 2))
      if (p.glow > 0 && px.paint(c, a * p.glow * 0.3)) px.line(X, Y, x2, y2, w + 2 + (w >> 1))
      if (px.paint(hot(c, 0.4), a)) px.line(X, Y, x2, y2, w)
      return
    }
    case 'cube': {
      const R = Math.max(1, Math.round(r))
      if (p.glow > 0 && px.paint(c, a * p.glow * 0.18)) px.disc(X, Y, R * 2.2)
      if (px.paint(c, a * 0.45)) px.g.fillRect(Math.round(X - R), Math.round(Y - R), 2 * R + 1, 2 * R + 1)
      if (px.paint(hot(c, 0.5), a)) px.box(X, Y, R)
      // грань-блик сверху слева: куб, а не плоский квадрат
      if (R >= 2 && px.paint(WHITE, a * 0.7)) px.g.fillRect(Math.round(X - R + 1), Math.round(Y - R + 1), R, 1)
      return
    }
    case 'torus': {
      const k = st.k
      // кольцо ширится от 0,6 до 2,6 размера, трубка тоньшает до нуля (TORUS мода)
      const R = p.s0 * (0.6 + 2 * outCubic(k))
      const th = Math.max(1, Math.round(p.s0 * 0.4 * (1 - k ** 3) * B))
      drawTorus(px, st.x, st.y, st.z, R, p.vx, p.vy, p.vz, p.ang + p.spin * k, th, c, a, p.glow)
      return
    }
  }
}

export function drawSprite(px: Pix, shape: Shape, X: number, Y: number, r: number, c: RGB, a: number, rot = 0) {
  switch (shape) {
    case 'glow':
      // пятно атласа exp(−4,5·r²) лесенкой: видимая часть — до 0,6 полустороны, к центру ярче
      if (px.paint(c, a * 0.1)) px.disc(X, Y, r * 0.72)
      if (px.paint(c, a * 0.22)) px.disc(X, Y, r * 0.48)
      if (px.paint(hot(c, 0.5), a * 0.7)) px.disc(X, Y, Math.max(0, r * 0.26))
      return
    case 'star':
      if (px.paint(hot(c, 0.3), a)) px.star(X, Y, r, a)
      return
    case 'square':
      if (px.paint(c, a)) px.box(X, Y, r)
      return
    case 'petal': {
      // конфетти кувыркается: ширина бумажки ходит по cos угла
      const w = Math.max(1, Math.round(r * 2 * Math.abs(Math.cos(rot))))
      const h = Math.max(1, Math.round(r * 1.5))
      if (px.paint(c, a)) px.dot(X, Y, w, h)
      return
    }
    case 'heart':
      if (px.paint(c, a)) px.heart(X, Y, r)
      if (r >= 3 && px.paint(WHITE, a * 0.8)) px.dot(X - r * 0.45, Y - r * 0.4, 1, 1)
      return
  }
}

/** Кольцо в плоскости с нормалью n (TORUS мода): точки окружности, проекция, бусины толщиной th. */
export function drawTorus(px: Pix, x: number, y: number, z: number, R: number, nx: number, ny: number, nz: number, rot: number, th: number, c: RGB, a: number, glow: number) {
  const n = Math.hypot(nx, ny, nz) || 1
  nx /= n
  ny /= n
  nz /= n
  // базис плоскости: u = n × вверх (или n × x, когда кольцо лежит горизонтально), v = n × u
  let ux = -nz
  let uy = 0
  let uz = nx
  if (Math.abs(ny) > 0.9) {
    ux = 0
    uy = nz
    uz = -ny
  }
  const ul = Math.hypot(ux, uy, uz) || 1
  ux /= ul
  uy /= ul
  uz /= ul
  const vx = ny * uz - nz * uy
  const vy = nz * ux - nx * uz
  const vz = nx * uy - ny * ux
  // три слоя мода: ореол, тело трубки (0,4), яркая нить (0,3 толщины)
  const thread = Math.max(1, Math.round(th * 0.3))
  for (let pass = glow > 0 ? 0 : 1; pass < 3; pass++) {
    const w = pass === 0 ? th + 2 : pass === 1 ? th : thread
    const ok = pass === 0 ? px.paint(c, a * glow * 0.12) : pass === 1 ? px.paint(c, a * 0.4) : px.paint(hot(c, 0.35), a)
    if (!ok) continue
    // шаг по окружности ~ толщине: квадраты не перекрываются и не выжигают кольцо в белое
    const steps = Math.max(16, Math.ceil((TAU * R * B) / Math.max(1, w * 0.85)))
    let lx = NaN
    let ly = NaN
    for (let i = 0; i < steps; i++) {
      const q = rot + (i / steps) * TAU
      const cq = Math.cos(q) * R
      const sq = Math.sin(q) * R
      const X = Math.round(sx(x + ux * cq + vx * sq))
      const Y = Math.round(sy(y + uy * cq + vy * sq, z + uz * cq + vz * sq))
      if (X === lx && Y === ly) continue
      lx = X
      ly = Y
      // нить мерцает вдоль кольца, как в моде
      if (pass === 2 && Math.sin(3 * q + rot * 9) < -0.6) continue
      px.g.fillRect(X - (w >> 1), Y - (w >> 1), w, w)
    }
  }
}
