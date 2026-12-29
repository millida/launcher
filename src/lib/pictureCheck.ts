import { EDGE_ALPHA, brightness, darkPixels, outlinePixels } from './darkLook'

/**
 * Проверка картинки вещи на фоне её карточки (владелец 23.12.2026: «чтобы не было никаких проблем никогда, как с готическим
 * рыцарем»). Чистые функции по точкам RGBA: их зовут сборка пачки (scripts/item-art-pack.mjs), проверка новой вещи
 * (scripts/check-item-picture.mjs) и тест itemPackCheck.test.ts, который не пускает плохую картинку в сборку.
 */
export interface PictureStats {
  /** Доля кадра, занятая вещью. */
  cover: number
  /** Больший габарит вещи в долях кадра. */
  size: number
  /** Точек вещи на самом краю кадра, в пересчёте на кадр 160: больше нескольких — вещь обрезана. */
  rim: number
  /** Средняя яркость вещи и яркость её светлых точек (90-й перцентиль), 0..1. */
  mean: number
  high: number
  /** Доля точек, неотличимых от чёрного. */
  black: number
  /** Насколько силуэт отличается от фона карточки, 0..1. */
  contrast: number
}

/** Фон карточки: --sic-bg из styles/pixel/shop-card.css, `color-mix(tone 28%, #14161a)`; у RELIC свой. */
const TONES: Record<string, number> = { COMMON: 0x9da3aa, UNCOMMON: 0x5bcb3f, RARE: 0x2f8cff, EPIC: 0xa447ff, LEGENDARY: 0xffb020, MYTHIC: 0xff3b3b }
export function cardColor(rarity: string | null | undefined): [number, number, number] {
  if (rarity === 'RELIC') return [0x24, 0x12, 0x36]
  const tone = TONES[rarity ?? ''] ?? (TONES.COMMON as number)
  return [16, 8, 0].map((s, i) => 0.28 * ((tone >> s) & 255) + 0.72 * ([0x14, 0x16, 0x1a][i] as number)) as [number, number, number]
}

export function measurePicture(px: ArrayLike<number>, w: number, h: number, back: readonly [number, number, number]): PictureStats {
  const bins = new Uint32Array(256)
  let n = 0
  let sum = 0
  let black = 0
  let rim = 0
  let edge = 0
  let apart = 0
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  const alpha = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : (px[(y * w + x) * 4 + 3] as number))
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4
      const a = px[i + 3] as number
      if (a < 24) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      const part = a / 255
      const seen = [0, 1, 2].map((c) => (px[i + c] as number) * part + (back[c] as number) * (1 - part)) as [number, number, number]
      // Край — там, где кончаются плотные точки: мягкое свечение вокруг искр силуэтом не считается.
      if (a >= 100 && (alpha(x - 1, y) < 100 || alpha(x + 1, y) < 100 || alpha(x, y - 1) < 100 || alpha(x, y + 1) < 100)) {
        edge += 1
        apart += Math.hypot(seen[0] - back[0], seen[1] - back[1], seen[2] - back[2]) / 441.7
      }
      // Кромка силуэта — не сама вещь: ни яркость, ни обрез по ней не судят.
      if (a <= EDGE_ALPHA * 255 + 1) continue
      if (!x || !y || x === w - 1 || y === h - 1) rim += 1
      const b = brightness(...seen)
      n += 1
      sum += b
      if (b < 0.05) black += 1
      const bin = Math.min(255, Math.round(b * 255))
      bins[bin] = (bins[bin] as number) + 1
    }
  let high = 0
  for (let i = 0, got = 0; i < 256; i += 1) if ((got += bins[i] as number) >= n * 0.9) { high = i / 255; break }
  const side = Math.max(w, h)
  const short = (v: number) => Math.round(v * 1000) / 1000
  return {
    cover: short(n / (w * h)),
    size: x1 < 0 ? 0 : short(Math.max(x1 - x0 + 1, y1 - y0 + 1) / side),
    rim: Math.round((rim * 160) / side),
    mean: n ? short(sum / n) : 0,
    high: n ? short(high) : 0,
    black: n ? short(black / n) : 1,
    contrast: edge ? short(apart / edge) : 0,
  }
}

/**
 * Пороги подобраны 23.12.2026 по всему каталогу (1 036 вещей и расцветки): каждый стоит ниже худшей из картинок, которые
 * глазами читаются на своём фоне, и выше картинок, забракованных владельцем.
 */
export const LIMITS = { cover: 0.002, size: 0.5, rim: 6, mean: 0.16, high: 0.24, black: 0.4, contrast: 0.12 }

export type Fault = 'пустая' | 'обрезана краем' | 'мелкая' | 'тёмная' | 'чёрное пятно' | 'сливается с фоном'
export function pictureFaults(s: PictureStats): Fault[] {
  if (s.cover < LIMITS.cover) return ['пустая']
  const out: Fault[] = []
  if (s.rim >= LIMITS.rim) out.push('обрезана краем')
  if (s.size < LIMITS.size) out.push('мелкая')
  if (s.mean < LIMITS.mean || s.high < LIMITS.high) out.push('тёмная')
  if (s.black > LIMITS.black) out.push('чёрное пятно')
  if (s.contrast < LIMITS.contrast) out.push('сливается с фоном')
  return out
}

/** Стирает мусор снимка каталога: оторванные от вещи точки не крупнее 3×3 на кадре 160. Когда вещь из таких и состоит (снег), не трогает. */
export function clearSpecks(px: Uint8ClampedArray, w: number, h: number): void {
  const seen = new Uint8Array(w * h)
  const most = 9 * (Math.max(w, h) / 160) ** 2
  const specks: number[] = []
  let total = 0
  for (let start = 0; start < seen.length; start += 1) {
    if (seen[start] || !px[start * 4 + 3]) continue
    const spot = [start]
    seen[start] = 1
    for (let k = 0; k < spot.length; k += 1) {
      const at = spot[k] as number
      const x = at % w
      const y = (at - x) / w
      for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny += 1)
        for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx += 1) {
          const next = ny * w + nx
          if (seen[next] || !px[next * 4 + 3]) continue
          seen[next] = 1
          spot.push(next)
        }
    }
    total += spot.length
    if (spot.length <= most) for (const at of spot) specks.push(at)
  }
  if (specks.length < total * 0.03) for (const at of specks) px[at * 4 + 3] = 0
}

/** Доводка картинки: мусор стёрт, тёмная осветлена (свой снимок осветлён ещё в сцене), слившаяся с фоном получает кромку. Правит точки на месте. */
export function finishPicture(px: Uint8ClampedArray, w: number, h: number, rarity: string | null | undefined, own = false): PictureStats {
  const back = cardColor(rarity)
  if (!own) clearSpecks(px, w, h)
  let first = measurePicture(px, w, h, back)
  if (!own || first.mean < LIMITS.mean || first.high < LIMITS.high) {
    darkPixels(px, w, h)
    first = measurePicture(px, w, h, back)
  }
  // С запасом: после сжатия в WebP контраст немного падает.
  if (first.contrast >= LIMITS.contrast + 0.015 || first.cover < LIMITS.cover) return first
  outlinePixels(px, w, h)
  return measurePicture(px, w, h, back)
}
