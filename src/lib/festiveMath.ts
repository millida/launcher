/**
 * Чистая математика новогодней сцены (lib/festive): без DOM, поэтому проверяется тестами.
 * Генератор случайных чисел с зерном (сцена одна и та же при каждом размере окна),
 * цепная линия провисающей гирлянды и раскладка нитей гирлянды по шапке окна.
 */

/** mulberry32: быстрый генератор с зерном, 0 ≤ r() < 1. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Параметр `a` цепной линии y = a·(ch(x/a) − 1), у которой на полупролёте `half`
 * провис равен `sag`. Чем меньше a, тем глубже провис; ищем делением пополам.
 */
export function catenaryA(half: number, sag: number): number {
  if (half <= 0 || sag <= 0) return Infinity
  let lo = 1e-3
  let hi = 1e6
  for (let i = 0; i < 80; i++) {
    const mid = Math.sqrt(lo * hi)
    const s = mid * (Math.cosh(half / mid) - 1)
    if (s > sag) lo = mid
    else hi = mid
  }
  return Math.sqrt(lo * hi)
}

/**
 * Провис нити в точке `x` пролёта шириной `span` (0 ≤ x ≤ span): 0 у креплений, `sag` посередине.
 * Значения симметричны: f(x) === f(span − x) с точностью до округления.
 */
export function catenaryDrop(x: number, span: number, sag: number): number {
  const half = span / 2
  const a = catenaryA(half, sag)
  if (!Number.isFinite(a)) return 0
  const u = x - half
  return sag - a * (Math.cosh(u / a) - 1)
}

export interface Box {
  left: number
  right: number
}

export interface GarlandLayout {
  /** Ось симметрии окна, клеток рисунка. */
  axis: number
  /** Сколько пролётов в каждой нити. */
  spans: number
  /** Ширина пролёта, клеток. */
  span: number
  /** Левая нить: от `start` до `start + spans·span`; правая — её зеркало относительно `axis`. */
  start: number
}

/**
 * Раскладка двух зеркальных нитей по шапке шириной `width` клеток.
 * `title` — название по центру, `leftWall`/`rightWall` — где кончается место
 * («светофор» macOS слева, кнопки окна справа). Нити одинаковой длины, поэтому
 * гирлянда симметрична по окну, даже если с одной стороны места больше.
 */
export function garlandLayout(o: { width: number; title: Box; leftWall: number; rightWall: number; gap: number; target: number }): GarlandLayout | null {
  const axis = Math.round((o.title.left + o.title.right) / 2)
  const inner = Math.ceil(Math.max(axis - o.title.left, o.title.right - axis) + o.gap)
  const roomLeft = axis - inner - o.leftWall
  const roomRight = o.rightWall - (axis + inner)
  const room = Math.floor(Math.min(roomLeft, roomRight))
  if (room < o.target * 0.45) return null
  const spans = Math.max(1, Math.round(room / o.target))
  const span = Math.floor(room / spans)
  return { axis, spans, span, start: axis - inner - spans * span }
}
