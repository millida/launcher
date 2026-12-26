/**
 * Чёрные вещи не должны читаться чёрным пятном (владелец 23.12.2026: «Готический рыцарь» — «просто тёмная текстура,
 * вообще ничего не видно»). Решает яркость самой картинки, без списка вещей: новая чёрная вещь осветляется сама,
 * светлая не меняется ни на точку.
 *
 * Чистая часть: замер и кривая. Её читают объёмная сцена (darkMaterial.ts) и плоские превью (darkPixels ниже,
 * scripts/item-art-pack.mjs), поэтому карточка, снимок и персонаж выглядят одинаково.
 */

/**
 * Когда вещь тёмная: точка темнее `below` — тёмная, с доли `share[0]` таких точек вещь начинает осветляться, с `share[1]` —
 * в полную силу. В сцене порог выше: свет и тонмаппинг гасят и средне-тёмное, серый рюкзак со спины выходил чёрным.
 */
export interface DarkRule {
  below: number
  share: readonly [number, number]
}
export const SCENE: DarkRule = { below: 0.42, share: [0.2, 0.6] }
export const PICTURE: DarkRule = { below: 0.3, share: [0.25, 0.7] }
/** Кромку получает только по-настоящему чёрная вещь: коричневому рюкзаку она не нужна. */
const EDGED: DarkRule = { below: 0.3, share: [0.5, 0.75] }
/** Куда ложатся чёрные точки: самая тёмная складка и самая светлая из тёмных. */
export const FLOOR = 0.08
const TOP = 0.22
/** Во сколько раз растягивается рисунок: ровная заливка остаётся ровной, а не превращается в шум. */
const STRETCH = 2.8
/** Сколько своего цвета держит осветлённая точка: у почти чёрных пикселей оттенок — случайность сжатия. */
export const KEEP_HUE = 0.8

export interface DarkLook {
  /** 0..1: сила осветления. */
  power: number
  /** 0..1: сила кромки по силуэту. */
  edge: number
  /** Самая тёмная и самая светлая из чёрных точек картинки. */
  low: number
  high: number
  /** Яркость, в которую переходит `high`. */
  top: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Яркость на глаз: больше по самому яркому каналу, чем по светлоте, — красная лента и синий ремень чёрными не считаются. */
export const brightness = (r: number, g: number, b: number): number => (0.75 * Math.max(r, g, b) + 0.25 * (0.2126 * r + 0.7152 * g + 0.0722 * b)) / 255

/** Замер картинки RGBA; `glow` — карта свечения той же раскладки. `null` — вещь не тёмная. */
export function measureDark(px: ArrayLike<number>, rule: DarkRule, glow?: ArrayLike<number> | null): DarkLook | null {
  const bins = new Uint32Array(256)
  let seen = 0
  for (let i = 0; i < px.length; i += 4) {
    if ((px[i + 3] as number) < 128) continue
    let b = brightness(px[i] as number, px[i + 1] as number, px[i + 2] as number)
    if (glow) b = Math.max(b, (brightness(glow[i] as number, glow[i + 1] as number, glow[i + 2] as number) * (glow[i + 3] as number)) / 255)
    seen += 1
    const bin = Math.round(b * 255)
    bins[bin] = (bins[bin] as number) + 1
  }
  if (!seen) return null
  const under = (below: number) => {
    let n = 0
    for (let i = 0; i < below * 255; i += 1) n += bins[i] as number
    return n
  }
  const strength = (r: DarkRule) => smooth(r.share[0], r.share[1], under(r.below) / seen)
  const power = strength(rule)
  if (power < 0.02) return null
  const dark = under(EDGED.below)
  const at = (share: number) => {
    let sum = 0
    for (let i = 0; i < 256; i += 1) if ((sum += bins[i] as number) >= dark * share) return i / 255
    return EDGED.below
  }
  const low = at(0.04)
  const high = Math.max(at(0.94), low + 0.02)
  // Ровная заливка тоже поднимается выше самой глубокой складки: иначе чёрный рюкзак без рисунка остаётся чёрным.
  return { power, edge: strength(EDGED), low, high, top: clamp(FLOOR + (high - low) * STRETCH, 0.18, TOP) }
}

/** Светлая точка тёмной вещи (манжета, лента, глаза) остаётся собой: осветление гаснет между этими яркостями. */
export const LIGHT: readonly [number, number] = [0.28, 0.5]

/** Новая яркость точки: рисунок чёрного растянут от `floor` до `top`, светлое остаётся светлым. */
export function liftOf(b: number, look: DarkLook, floor = FLOOR): number {
  const lifted =
    b <= look.high
      ? floor * clamp(0.6 + (0.4 * b) / Math.max(look.low, 0.004), 0.6, 1) + (look.top - floor) * clamp((b - look.low) / (look.high - look.low), 0, 1)
      : look.top + ((b - look.high) / (1 - look.high)) * (1 - look.top)
  return b + (Math.max(b, lifted) - b) * look.power * (1 - smooth(LIGHT[0], LIGHT[1], b))
}

/** Светлая кромка силуэта. Полупрозрачная: сквозь неё виден фон, поэтому кромка берёт цвет редкости, а не выглядит наклейкой. */
export const EDGE_RGB: readonly [number, number, number] = [196, 208, 230]
export const EDGE_ALPHA = 0.72
/** На плоском превью свет сцены уже наложен: кривая та же, но итог ставится сразу таким, каким вещь видна на снимке. */
const FLAT = { floor: 0.105, top: 0.3, rim: 0.06 }

type Near = (x: number, y: number, want: 0 | 1) => boolean

/** Есть ли рядом точка вещи (1) или пустоты (0): по ним кладутся кромка и освещённый край. */
function silhouette(px: Uint8ClampedArray, w: number, h: number): { solid: Uint8Array; near: Near } {
  const solid = new Uint8Array(w * h)
  for (let i = 0; i < solid.length; i += 1) solid[i] = (px[i * 4 + 3] as number) >= 128 ? 1 : 0
  /** У обычного превью (160) кромка в одну точку, у крупных картинок — столько же на глаз. */
  const reach = Math.max(1, Math.round(Math.max(w, h) / 150))
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : (solid[y * w + x] as number))
  /** Одинокая точка в стороне — мусор снимка каталога: обведённая, она стала бы заметной. */
  const speck = (x: number, y: number) => {
    let around = 0
    for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) around += at(x + dx, y + dy)
    return around < 5
  }
  const near: Near = (x, y, want) => {
    for (let d = 1; d <= reach; d += 1)
      for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]] as const) if (at(x + dx, y + dy) === want && !(want && speck(x + dx, y + dy))) return true
    return false
  }
  return { solid, near }
}

/** Кромка по силуэту: у тёмной вещи и у той, что по цвету сливается с фоном своей карточки. */
export function outlinePixels(px: Uint8ClampedArray, w: number, h: number, power = 1): void {
  const { solid, near } = silhouette(px, w, h)
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      if (solid[y * w + x] || !near(x, y, 1)) continue
      const i = (y * w + x) * 4
      for (let c = 0; c < 3; c += 1) px[i + c] = EDGE_RGB[c] as number
      px[i + 3] = Math.max(px[i + 3] as number, EDGE_ALPHA * 255 * power)
    }
}

/**
 * Плоское превью тёмной вещи: тени приподняты, край на ступень светлее, по силуэту кромка. Правит точки RGBA на месте;
 * `false` — вещь светлая, картинка не тронута.
 */
export function darkPixels(px: Uint8ClampedArray, w: number, h: number): boolean {
  const seen = measureDark(px, PICTURE)
  if (!seen) return false
  const look: DarkLook = { ...seen, top: Math.min(FLAT.top, FLAT.floor + (seen.high - seen.low) * STRETCH) }
  const { solid, near } = silhouette(px, w, h)
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      if (!solid[y * w + x]) continue
      const i = (y * w + x) * 4
      const r = px[i] as number
      const g = px[i + 1] as number
      const b = px[i + 2] as number
      const was = brightness(r, g, b)
      const part = 1 - smooth(LIGHT[0], LIGHT[1], was)
      const want = liftOf(was, look, FLAT.floor) + (part > 0 && near(x, y, 0) ? FLAT.rim * part * look.power : 0)
      if (want <= was) continue
      const hue = KEEP_HUE * smooth(0, 0.06, was)
      const keep = hue + (1 - hue) * smooth(0.12, 0.3, was)
      const k = (want / Math.max(was, 0.004)) * keep
      const grey = want * 255 * (1 - keep)
      px[i] = grey * 0.95 + r * k
      px[i + 1] = grey * 0.985 + g * k
      px[i + 2] = grey * 1.08 + b * k
    }
  if (look.edge) outlinePixels(px, w, h, look.edge)
  return true
}
