import { seeded } from './festiveMath'

/**
 * Снегопад новогодней темы (components/festive/FestiveLayer): три плана снежинок на холсте
 * малого разрешения, ветер порывами, снег копится сугробом у нижнего края окна и шапками
 * на верхних кромках кнопок и карточек. Без DOM — только холст и прямоугольники, которые
 * слой меряет сам (surfaces), поэтому логика проверяется тестами.
 *
 * Планы: дальний — мелкие тусклые точки, медленно; средний — крестики и звёздочки;
 * ближний — крупные кристаллы с тенью, быстрее и сильнее на ветру. Ложатся на кнопки
 * только средний и ближний: дальний снег идёт «за» интерфейсом.
 */

export type Sprite = readonly (readonly [number, number, number, 0 | 1])[]

const spriteOf = (rows: string[]): Sprite =>
  rows.flatMap((row, y) => [...row].map((c, x) => [x, y, 1, c === '@' ? 1 : 0] as const).filter((_, x) => row[x] !== '.'))

/** Формы снежинок: точка, крестик, звёздочка 5×5, кристалл 7×7, большой кристалл 9×9. «@» — светлая серединка. */
export const FLAKES: readonly { sprite: Sprite; size: number }[] = [
  { sprite: spriteOf(['#']), size: 1 },
  { sprite: spriteOf(['.#.', '#@#', '.#.']), size: 3 },
  { sprite: spriteOf(['#...#', '..#..', '.#@#.', '..#..', '#...#']), size: 5 },
  { sprite: spriteOf(['...#...', '.#.#.#.', '..#@#..', '##@@@##', '..#@#..', '.#.#.#.', '...#...']), size: 7 },
  { sprite: spriteOf(['....#....', '.#..#..#.', '..#.#.#..', '...#@#...', '####@####', '...#@#...', '..#.#.#..', '.#..#..#.', '....#....']), size: 9 },
]

interface Plane {
  /** Снежинок на 10 000 клеток. */
  density: number
  speed: [number, number]
  /** Формы и их веса. */
  kinds: [number, number][]
  color: string
  core: string
  alpha: number
  wind: number
  sway: number
  lands: boolean
}

export const PLANES: readonly Plane[] = [
  { density: 4, speed: [6, 10], kinds: [[0, 1]], color: '#d6e0fb', core: '#d6e0fb', alpha: 0.8, wind: 0.45, sway: 2, lands: false },
  { density: 2.5, speed: [13, 20], kinds: [[0, 2], [1, 5], [2, 4]], color: '#ffffff', core: '#ffffff', alpha: 1, wind: 0.75, sway: 4, lands: true },
  { density: 0.6, speed: [22, 32], kinds: [[2, 3], [3, 4], [4, 2]], color: '#ffffff', core: '#e6eeff', alpha: 1, wind: 1.1, sway: 7, lands: true },
]

export interface Flake {
  x: number
  y: number
  vy: number
  plane: number
  kind: number
  phase: number
  freq: number
}

export interface Surface {
  key: object
  /** Кромка в клетках: левый и правый край шапки и строка, на которой она лежит. */
  left: number
  right: number
  top: number
  heights: Float32Array
  cap: Float32Array
}

export interface Snowfall {
  w: number
  h: number
  flakes: Flake[]
  ground: Float32Array
  groundCap: Float32Array
  surfaces: Surface[]
  /** Шапки или сугроб изменились — их слой надо перерисовать. */
  dirty: boolean
  rnd: () => number
}

/** Сугроб у нижнего края не выше этого, клеток: на 6 из-под края окна торчала рваная белая полоска (23.12.2026). */
export const GROUND_MAX = 20
/** Шапка на кнопке не выше этого, клеток. */
export const CAP_MAX = 5
/** Сколько клеток с краёв шапка сходит на нет: срез угла кнопки (5 px) плюс скругление сугроба. */
export const CAP_TAPER = 3

const pickKind = (p: Plane, r: number): number => {
  const total = p.kinds.reduce((s, [, w]) => s + w, 0)
  let roll = r * total
  for (const [k, w] of p.kinds) {
    roll -= w
    if (roll < 0) return k
  }
  return p.kinds[0]![0]
}

function makeFlake(s: Snowfall, plane: number, top: boolean): Flake {
  const p = PLANES[plane]!
  const r = s.rnd
  return {
    x: r() * s.w,
    y: top ? -10 - r() * s.h * 0.15 : r() * s.h,
    vy: p.speed[0] + r() * (p.speed[1] - p.speed[0]),
    plane,
    kind: pickKind(p, r()),
    phase: r() * Math.PI * 2,
    freq: 0.5 + r() * 0.9,
  }
}

/** Профиль шапки: к краям сходит на нет ступенями, середина не выше `max`. */
export function capProfile(width: number, max: number): Float32Array {
  const cap = new Float32Array(Math.max(0, width))
  for (let i = 0; i < width; i++) {
    const edge = Math.min(i, width - 1 - i)
    cap[i] = edge < CAP_TAPER ? Math.min(max, edge) : max
  }
  return cap
}

export function makeSnowfall(w: number, h: number, scale = 1, seed = 31): Snowfall {
  const s: Snowfall = { w, h, flakes: [], ground: new Float32Array(w), groundCap: new Float32Array(w), surfaces: [], dirty: true, rnd: seeded(seed) }
  const area = (w * h) / 10000
  PLANES.forEach((p, i) => {
    const n = Math.round(p.density * area * scale)
    for (let k = 0; k < n; k++) s.flakes.push(makeFlake(s, i, false))
  })
  const a = s.rnd() * 6.28
  for (let x = 0; x < w; x++) {
    // К углам окна наметает выше: посередине сугроб закрыт доком.
    const side = Math.abs((2 * x) / w - 1) ** 3
    const hill = 0.52 + 0.18 * Math.sin(x / 47 + a) + 0.08 * Math.sin(x / 17 + a * 2) + 0.22 * side
    s.groundCap[x] = Math.max(4, GROUND_MAX * hill)
    s.ground[x] = s.groundCap[x]! * 0.86
  }
  return s
}

/**
 * Новые кромки (каждые полсекунды из DOM). Шапка той же кнопки остаётся, если кнопка
 * не изменила ширину, — иначе растёт заново с половины.
 */
export function setSurfaces(s: Snowfall, next: { key: object; left: number; right: number; top: number }[]) {
  const old = new Map(s.surfaces.map((x) => [x.key, x]))
  s.surfaces = next.map((n) => {
    const width = Math.max(0, Math.round(n.right - n.left))
    const prev = old.get(n.key)
    if (prev && prev.heights.length === width) {
      if (prev.left !== Math.round(n.left) || prev.top !== Math.round(n.top)) s.dirty = true
      prev.left = Math.round(n.left)
      prev.right = prev.left + width
      prev.top = Math.round(n.top)
      return prev
    }
    s.dirty = true
    const cap = capProfile(width, width > 50 ? CAP_MAX : CAP_MAX - 1)
    const heights = new Float32Array(width)
    for (let i = 0; i < width; i++) heights[i] = cap[i]! * (0.78 + 0.14 * Math.sin(i / 4.3 + n.left) + 0.08 * Math.sin(i / 1.7))
    return { key: n.key, left: Math.round(n.left), right: Math.round(n.left) + width, top: Math.round(n.top), heights, cap }
  })
  if (old.size !== s.surfaces.length) s.dirty = true
}

/** Ветер, клеток в секунду: ровный фон и два медленных порыва. */
export const windAt = (t: number) => 3 + 6 * Math.sin(t / 6100) + 3.5 * Math.sin(t / 2300 + 1.3)

function pile(heights: Float32Array, cap: Float32Array, from: number, to: number, gain: number) {
  for (let x = Math.max(0, from); x <= Math.min(heights.length - 1, to); x++) heights[x] = Math.min(cap[x]!, heights[x]! + gain)
}

/** Склон не круче двух клеток на столбец: лишнее съезжает к соседу. */
function settle(h: Float32Array) {
  for (let x = 1; x < h.length; x++) {
    const d = h[x]! - h[x - 1]!
    if (d > 1.5 || d < -1.5) {
      const step = d > 0 ? 0.25 : -0.25
      h[x] = h[x]! - step
      h[x - 1] = h[x - 1]! + step
    }
  }
}

/** Шаг на `dt` секунд в момент `t` (мс). */
export function stepSnowfall(s: Snowfall, dt: number, t: number) {
  const wind = windAt(t)
  for (const f of s.flakes) {
    const p = PLANES[f.plane]!
    const prevY = f.y
    f.y += f.vy * dt
    f.x += (wind * p.wind + Math.sin((t / 1000) * f.freq + f.phase) * p.sway) * dt
    if (f.x < -10) f.x += s.w + 20
    else if (f.x > s.w + 10) f.x -= s.w + 20
    const size = FLAKES[f.kind]!.size
    const bottom = f.y + size
    if (p.lands) {
      const cx = Math.floor(f.x + size / 2)
      let landed = false
      for (const sf of s.surfaces) {
        const line = sf.top - Math.floor(sf.heights[cx - sf.left] ?? 0)
        if (cx >= sf.left && cx < sf.right && prevY + size <= line && bottom >= line) {
          const i = cx - sf.left
          pile(sf.heights, sf.cap, i - 1, i + 1, 0.18 * (size > 3 ? 1.6 : 1))
          s.dirty = true
          landed = true
          break
        }
      }
      if (landed) {
        Object.assign(f, makeFlake(s, f.plane, true))
        continue
      }
    }
    const col = Math.min(s.w - 1, Math.max(0, Math.floor(f.x)))
    if (bottom >= s.h - (s.ground[col] ?? 0)) {
      if (p.lands) pile(s.ground, s.groundCap, col - 1, col + size, 0.12)
      s.dirty = true
      Object.assign(f, makeFlake(s, f.plane, true))
    }
  }
  settle(s.ground)
  // Сугроб тает до своей высоты, а не растёт без конца; шапки — тоже, медленно.
  const melt = 0.15 * dt
  for (let x = 0; x < s.w; x++) if (s.ground[x]! > s.groundCap[x]! * 0.98) s.ground[x] = s.ground[x]! - melt
  for (const sf of s.surfaces) for (let i = 0; i < sf.heights.length; i++) if (sf.heights[i]! > sf.cap[i]! * 0.9) sf.heights[i] = sf.heights[i]! - melt * 0.3
}

export const SNOW_TONES = { hi: '#ffffff', body: '#e4ecfb', shade: '#b4c3e6', deep: '#8698c9' }

/** Сугроб и шапки — в отдельный холст, только когда изменились. */
export function drawDrifts(g: CanvasRenderingContext2D, s: Snowfall) {
  g.clearRect(0, 0, s.w, s.h)
  for (let x = 0; x < s.w; x++) {
    const top = Math.floor(s.ground[x]!)
    if (top <= 0) continue
    // Слои наста: светлая кромка, тело, тень и низ. Границы слоёв рваные через клетку — читается пиксельный снег.
    const jag = x % 3 === 0 ? 1 : 0
    const shade = Math.round(top * 0.55) + jag
    const deep = Math.round(top * 0.22) + (x % 4 === 1 ? 1 : 0)
    g.fillStyle = SNOW_TONES.body
    g.fillRect(x, s.h - top, 1, top)
    g.fillStyle = SNOW_TONES.hi
    g.fillRect(x, s.h - top, 1, Math.min(top, 2))
    g.fillStyle = SNOW_TONES.shade
    g.fillRect(x, s.h - shade, 1, shade)
    g.fillStyle = SNOW_TONES.deep
    g.fillRect(x, s.h - deep, 1, deep)
  }
  for (const sf of s.surfaces) {
    for (let i = 0; i < sf.heights.length; i++) {
      const hgt = Math.floor(sf.heights[i]!)
      if (hgt <= 0) continue
      const x = sf.left + i
      g.fillStyle = SNOW_TONES.body
      g.fillRect(x, sf.top - hgt, 1, hgt)
      g.fillStyle = SNOW_TONES.hi
      g.fillRect(x, sf.top - hgt, 1, 1)
      if (hgt > 1) {
        g.fillStyle = SNOW_TONES.shade
        g.fillRect(x, sf.top - 1, 1, 1)
      }
    }
  }
}

/** Снежинки: ближние с тенью на клетку вниз-вправо — их видно и на белом. */
export function drawFlakes(g: CanvasRenderingContext2D, s: Snowfall) {
  for (let plane = 0; plane < PLANES.length; plane++) {
    const p = PLANES[plane]!
    for (const f of s.flakes) {
      if (f.plane !== plane) continue
      const fx = Math.round(f.x)
      const fy = Math.round(f.y)
      const sp = FLAKES[f.kind]!.sprite
      if (plane === 2) {
        g.globalAlpha = 0.28
        g.fillStyle = '#1b2350'
        for (const [x, y] of sp) g.fillRect(fx + x + 1, fy + y + 1, 1, 1)
      }
      g.globalAlpha = p.alpha
      g.fillStyle = p.color
      for (const [x, y, , core] of sp) if (!core) g.fillRect(fx + x, fy + y, 1, 1)
      g.fillStyle = p.core
      for (const [x, y, , core] of sp) if (core) g.fillRect(fx + x, fy + y, 1, 1)
    }
  }
  g.globalAlpha = 1
}

export interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  color: string
}

const SPARK_COLORS = ['#ffcf5a', '#ff6a5a', '#fff0c8', '#ff9a4a', '#ff7ab0']

/** Салют в новогоднюю ночь: тёплые вспышки той же палитры, что лампы. */
export function burst(sparks: Spark[], w: number, h: number, rnd: () => number) {
  const x = w * (0.15 + rnd() * 0.7)
  const y = h * (0.1 + rnd() * 0.3)
  const color = SPARK_COLORS[Math.floor(rnd() * SPARK_COLORS.length)]!
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2
    const v = 16 + rnd() * 16
    sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, color })
  }
}

export function stepSparks(sparks: Spark[], dt: number) {
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i]!
    s.x += s.vx * dt
    s.y += s.vy * dt
    s.vy += 14 * dt
    s.vx *= 0.99
    s.life -= dt * 0.75
    if (s.life <= 0) sparks.splice(i, 1)
  }
}

export function drawSparks(g: CanvasRenderingContext2D, sparks: Spark[]) {
  for (const s of sparks) {
    g.globalAlpha = Math.max(0, s.life)
    g.fillStyle = s.life > 0.7 ? '#ffffff' : s.color
    g.fillRect(Math.round(s.x), Math.round(s.y), 2, 2)
  }
  g.globalAlpha = 1
}
