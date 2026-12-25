/** Краски и заготовки деталей для сундуков (chestSkins.ts): лист 64×64 точки, места граней — как у незеритовой модели. */
export type V3 = [number, number, number]

export const W = 64
/** Клетка: цвет и, если светится сама, сила свечения 0…1. */
export type Px = string | [string, number]

export class Paint {
  readonly color = new Uint8ClampedArray(W * W * 4)
  readonly glow = new Uint8ClampedArray(W * W * 4)
  px(x: number, y: number, p: Px) {
    const [hex, lit] = typeof p === 'string' ? [p, 0] : p
    const n = parseInt(hex.slice(1), 16)
    const o = (y * W + x) * 4
    const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    for (let i = 0; i < 3; i++) {
      this.color[o + i] = rgb[i]!
      this.glow[o + i] = rgb[i]! * lit
    }
    this.color[o + 3] = this.glow[o + 3] = 255
  }
  fill(x: number, y: number, w: number, h: number, at: (x: number, y: number) => Px) {
    for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) this.px(x + u, y + v, at(u, v))
  }
  rows(x: number, y: number, rows: string[], pal: Record<string, Px>) {
    rows.forEach((r, v) => [...r].forEach((c, u) => pal[c] && this.px(x + u, y + v, pal[c]!)))
  }
}

/** Места граней на листе — те же, что у незеритовой модели. */
export const SIDES = { n: [0, 28], w: [14, 28], e: [28, 0], s: [28, 8] } as const
export const LID = { n: [28, 16], e: [28, 24], s: [28, 32], w: [0, 36] } as const
export const TOP = [14, 0] as const
export const LID_IN = [14, 14] as const
export const INSIDE = [0, 0] as const
export const BOTTOM = [0, 14] as const

export const speck = (x: number, y: number, s = 0) => {
  const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453
  return v - Math.floor(v)
}
export const pick = <T,>(list: readonly T[], k: number): T => list[Math.min(list.length - 1, Math.max(0, Math.floor(k * list.length)))]!

export interface Part {
  /** К чему крепится: корпус, крышка или замок. */
  on: 'chest_base' | 'chest_up' | 'lock'
  a: V3
  b: V3
  /** Угол плитки на листе; грань берёт столько точек, сколько у неё сторона. */
  uv: [number, number]
  turn?: V3
  pivot?: V3
  /** Обводка: вывернутый кубик на `line` больше детали. */
  line?: number
  /** Лента вокруг сундука: видны только бока и верх. */
  band?: boolean
}

export interface Skin {
  /** Обводка сундука. */
  line: string
  /** Без замка: его место занимает своя деталь. */
  bald?: boolean
  paint(p: Paint): void
  parts: Part[]
}

/** Углы 3×3×3: снизу корпуса и сверху крышки. */
export const caps = (uv: [number, number], t = 0.5): Part[] =>
  ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).flatMap(([x, z]) => {
    const xs = x > 0 ? [4, 7 + t] : [-7 - t, -4]
    const zs = z > 0 ? [4, 7 + t] : [-7 - t, -4]
    return [
      { on: 'chest_base' as const, a: [xs[0]!, -0.3, zs[0]!] as V3, b: [xs[1]!, 2.8, zs[1]!] as V3, uv },
      { on: 'chest_up' as const, a: [xs[0]!, 13.2, zs[0]!] as V3, b: [xs[1]!, 16 + t, zs[1]!] as V3, uv },
    ]
  })

/** Рамка грани: светлая сверху, тёмная снизу. */
export const framed = (w: number, h: number, light: string, mid: string, dark: string, inner: (x: number, y: number) => Px) => (x: number, y: number): Px =>
  y === 0 ? light : y === h - 1 ? dark : x === 0 || x === w - 1 ? mid : inner(x, y)

/** Материал сундука одной записью: стены, крышка, верх и нутро. */
export interface Coat {
  side(x: number, y: number, s: number): Px
  lid?(x: number, y: number, s: number): Px
  top(x: number, y: number): Px
  /** Нутро по кольцам: 0 — середина, 6,5 — кромка. */
  bowl(d: number, x: number, y: number): Px
  under?(x: number, y: number): Px
  floor: Px
}
export const ring = (x: number, y: number) => Math.max(Math.abs(x - 6.5), Math.abs(y - 6.5))
export function coat(p: Paint, c: Coat) {
  Object.values(SIDES).forEach(([x, y], i) => p.fill(x, y, 14, 8, (u, v) => c.side(u, v, i)))
  Object.values(LID).forEach(([x, y], i) => p.fill(x, y, 14, 8, (u, v) => (c.lid ?? c.side)(u, v, i + 4)))
  p.fill(...TOP, 14, 14, c.top)
  p.fill(...BOTTOM, 14, 14, () => c.floor)
  p.fill(...INSIDE, 14, 14, (x, y) => c.bowl(ring(x, y), x, y))
  p.fill(...LID_IN, 14, 14, c.under ?? ((x, y) => (ring(x, y) > 6 ? c.side(x, 0, 9) : c.floor)))
}
/** Доски: шов каждые четыре точки, стыки вразбежку. */
export const planks = (wood: readonly string[], seam: string) => (x: number, y: number, s = 0): Px =>
  y % 4 === 3 || (x + (y >> 2) * 5 + s * 3) % 9 === 0 ? seam : pick(wood, 0.15 + (1 - (y % 4) / 4) * 0.5 + speck(x, y, s) * 0.35)
/** Четыре угла: одна деталь на каждый. */
export const corners = (make: (x: 1 | -1, z: 1 | -1) => Part[]): Part[] => ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).flatMap(([x, z]) => make(x, z))
export const both = (make: (s: 1 | -1) => Part[]): Part[] => ([-1, 1] as const).flatMap(make)
