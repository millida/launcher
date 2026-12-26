import { DataTexture, NearestFilter, RepeatWrapping, RGFormat } from 'three'

/**
 * Земля темы, запечённая один раз: где трещина и когда она проступает. Комната читает её одной выборкой —
 * считать узор в каждой точке кадра слабая видеокарта не успевает. Точка карты — две единицы мира, как и пиксель света.
 */
export type Ground = 'none' | 'lava' | 'void' | 'sky' | 'disco' | 'grid' | 'snow' | 'paws' | 'rune' | 'facet' | 'rays' | 'carpet' | 'grass' | 'stage'

const N = 128
export const GROUND_SPAN = N * 2

const hash = (a: number, b = 0) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return s - Math.floor(s)
}

/** R — когда проступает (0…1), G — яркость: 1 жила, 0,6 край, 0,2 отсвет. */
export type GroundMap = Uint8Array

/** Как комната читает землю: 0 — ничего, 1 — карта по полу и подножию стены, 2 — воронка, 3 — карта только по стене, 4 — танцпол. */
export const groundMode = (g: Ground): number => (g === 'none' ? 0 : g === 'void' ? 2 : g === 'sky' ? 3 : g === 'disco' ? 4 : 1)

const put = (px: GroundMap, x: number, y: number, when: number, lit: number) => {
  const o = (((y % N) + N) % N) * N * 2 + (((x % N) + N) % N) * 2
  const v = Math.round(lit * 255)
  if (v <= px[o + 1]!) return
  px[o] = Math.round(Math.min(1, when) * 255)
  px[o + 1] = v
}

/** Лава: корка треснула на плиты, часть швов холодная. Проступает от сундука наружу. */
export function lavaMap(): GroundMap {
  const px = new Uint8Array(N * N * 2)
  const cell = 9
  const seat = (cx: number, cy: number) => {
    const w = Math.ceil(N / cell)
    const i = ((cx % w) + w) % w
    const j = ((cy % w) + w) % w
    return [(cx + 0.15 + hash(i, j) * 0.7) * cell, (cy + 0.15 + hash(j + 40, i) * 0.7) * cell, i * 31 + j] as const
  }
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let a = 1e9
      let b = 1e9
      let ia = 0
      let ib = 0
      const cx = Math.floor(x / cell)
      const cy = Math.floor(y / cell)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const [sx, sy, id] = seat(cx + dx, cy + dy)
          const d = Math.hypot(x - sx, y - sy)
          if (d < a) (b = a), (ib = ia), (a = d), (ia = id)
          else if (d < b) (b = d), (ib = id)
        }
      const far = Math.hypot(x - N / 2, y - N / 2) / (N / 2)
      const seam = hash(Math.min(ia, ib), Math.max(ia, ib))
      if (seam < 0.24 + far * 0.35) continue
      const wide = 0.85 - far * 0.5 + (seam - 0.5) * 0.8
      const gap = b - a
      if (gap < wide + 1.9) put(px, x, y, far, gap < wide ? 1 : gap < wide + 0.8 ? 0.6 : 0.2)
    }
  return px
}

/** Небо: трещины ломаными сверху вниз, с ветками. Ряд 0 — подножие стены. */
export function skyMap(): GroundMap {
  const px = new Uint8Array(N * N * 2)
  // Видимый верх стены — около 50 единиц: выше трещину никто не увидит.
  const top = 30
  const dot = (x: number, y: number, r: number, when: number) => {
    for (let dy = -Math.ceil(r + 2); dy <= r + 2; dy++)
      for (let dx = -Math.ceil(r + 2); dx <= r + 2; dx++) {
        const d = Math.hypot(dx, dy)
        if (y + dy < 0 || y + dy >= 64) continue
        if (d <= r + 1.2) put(px, Math.round(x + dx), Math.round(y + dy), when, d <= r ? 1 : r > 0.35 ? 0.6 : 0.2)
      }
  }
  const walk = (x: number, y: number, way: number, len: number, r: number, when: number, seed: number, kids: number) => {
    let a = way
    for (let i = 0; i < len; i++) {
      // Излом каждые несколько точек, а не плавная дуга.
      if (i % 5 === 0) a = way + (hash(seed, i) - 0.5) * 1.7
      x += Math.sin(a)
      y -= Math.cos(a)
      const q = i / len
      dot(x, y, r * (1 - q), when + (1 - when) * q)
      if (kids && i % 9 === 5) walk(x, y, a + (hash(seed + 9, i) > 0.5 ? 1 : -1) * (0.7 + hash(seed, i + 50) * 0.5), len * 0.45, r * 0.45, when + (1 - when) * q, seed + i * 3 + 1, kids - 1)
    }
  }
  const mid = N / 2
  walk(mid + 2, top + 6, 0.05, 32, 1.1, 0, 3, 1)
  walk(mid - 2, top + 3, -0.95, 38, 1, 0.05, 17, 1)
  walk(mid + 4, top + 3, 1.05, 40, 1, 0.05, 29, 1)
  walk(mid - 5, top + 2, -1.42, 44, 0.8, 0.12, 41, 1)
  walk(mid + 7, top + 2, 1.46, 44, 0.8, 0.12, 53, 1)
  return px
}

/** Подножие стены на карте: ряды выше него — пол. */
const FOOT = 44
/** Простые земли: что в точке, решает функция. Координаты — от сундука, в точках карты; `far` 0…1. */
type Spot = readonly [when: number, lit: number] | null
const draw = (at: (x: number, y: number, far: number, floor: boolean) => Spot) => (): GroundMap => {
  const px = new Uint8Array(N * N * 2)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const s = at(x - N / 2, y - N / 2, Math.hypot(x - N / 2, y - N / 2) / (N / 2), y >= FOOT)
      if (s) put(px, x, y, s[0], s[1])
    }
  return px
}
/** Пятна: шум на крупной сетке, сглаженный между узлами. */
const blob = (x: number, y: number, cell: number, seed: number) => {
  const i = Math.floor(x / cell)
  const j = Math.floor(y / cell)
  const u = x / cell - i
  const v = y / cell - j
  const at = (a: number, b: number) => hash(a + seed * 17, b - seed * 5)
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
}
const PAW = ['.a.a.', 'a...a', '..a..', '.aaa.', '.aaa.']
/** Следы: полукруг вокруг сундука, лапа за лапой. */
function pawMap(): GroundMap {
  const px = new Uint8Array(N * N * 2)
  const n = 13
  for (let i = 0; i < n; i++) {
    const a = 3.3 - (i / (n - 1)) * 3.5
    const far = 21 + (i % 2) * 5
    const cx = Math.round(N / 2 + Math.cos(a) * far * 1.25)
    const cy = Math.round(N / 2 + Math.sin(a) * far * 0.72)
    PAW.forEach((r, v) => [...r].forEach((c, u) => c === 'a' && put(px, cx + u, cy + v, (i / n) * 0.95, v > 1 ? 1 : 0.6)))
  }
  return px
}

const MAPS: Partial<Record<Ground, () => GroundMap>> = {
  lava: lavaMap,
  sky: skyMap,
  paws: pawMap,
  grid: draw((x, y, far) => (x % 8 === 0 || y % 8 === 0 ? [far, x % 8 === 0 && y % 8 === 0 ? 1 : 0.6] : null)),
  // Сугробы намело пятнами; на стену — только подножие.
  snow: draw((x, y, far, floor) => {
    const n = blob(x + 90, y + 90, 7, 1) * 0.7 + blob(x + 90, y + 90, 3, 2) * 0.3
    if (!floor && FOOT - (y + N / 2) > n * 7) return null
    return n < 0.36 ? null : [Math.min(1, (1 - n) * 0.9 + far * 0.25), n > 0.5 ? 1 : 0.6]
  }),
  grass: draw((x, y, far, floor) => {
    if (!floor) return null
    const n = blob(x + 90, y + 90, 5, 4)
    return [far, hash(x, y) > 0.86 ? 1 : n > 0.42 ? 0.6 : 0.2]
  }),
  facet: draw((x, y, far) => {
    const a = Math.floor((x + y * 0.6 + 200) / 9)
    const b = Math.floor((x * 0.5 - y + 200) / 8)
    const edge = Math.floor((x + 1 + y * 0.6 + 200) / 9) !== a || Math.floor((x * 0.5 - y - 1 + 200) / 8) !== b
    const lit = hash(a, b)
    return edge ? [far, lit > 0.45 ? 0.6 : 0.2] : lit > 0.82 ? [far, 0.2] : null
  }),
  rays: draw((x, y, far) => {
    const r = Math.hypot(x, y)
    if (Math.abs(r - 15) < 0.8) return [0.2, 1]
    const s = Math.floor(((Math.atan2(y, x) + Math.PI) / (Math.PI * 2)) * 24)
    return r > 15 && s % 2 ? [far, r < 34 ? 0.6 : 0.2] : null
  }),
  rune: draw((x, y) => {
    const r = Math.hypot(x, y)
    const a = Math.atan2(y, x)
    if (Math.abs(r - 13) < 0.7 || Math.abs(r - 23) < 0.7) return [r / 40, 1]
    // Шестиконечная звезда между кругами: два треугольника.
    for (let t = 0; t < 2; t++) {
      const w = Math.PI / 3
      const q = ((((a + t * w) % (w * 2)) + w * 2) % (w * 2)) - w
      if (Math.abs(r * Math.cos(q) - 11.5) < 0.6 && r < 23) return [0.35, 0.6]
    }
    return r > 23 && r < 26 && Math.floor((a + Math.PI) * 9) % 3 === 0 ? [0.7, 0.6] : null
  }),
  // Дорожка от зрителя к сундуку и круг под ним; кайма — золотом.
  carpet: draw((x, y, _far, floor) => {
    if (!floor) return null
    const r = Math.hypot(x, y)
    if (r < 14) return [r / 60, Math.abs(r - 12.5) < 0.8 ? 1 : 0.6]
    const w = Math.abs(x + 0.5)
    return y > 0 && w < 9 ? [Math.min(1, y / 64), w > 6.6 && w < 7.6 ? 1 : 0.6] : null
  }),
  stage: draw((x, y, far, floor) => {
    const r = Math.hypot(x, y * 1.05)
    if (r < 17) return [r / 70, r > 15.4 ? 1 : 0.6]
    return floor && Math.hypot(((x + 200) % 14) - 7, ((y + 200) % 14) - 7) < 1.3 ? [far, 0.6] : null
  }),
}

export function groundTexture(g: Ground): DataTexture {
  const make = MAPS[g]
  const t = make ? new DataTexture(make() as Uint8Array<ArrayBuffer>, N, N, RGFormat) : new DataTexture(new Uint8Array(2), 1, 1, RGFormat)
  t.magFilter = t.minFilter = NearestFilter
  t.wrapS = t.wrapT = RepeatWrapping
  t.unpackAlignment = 1
  t.needsUpdate = true
  return t
}
