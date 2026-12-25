/** Три спокойных цвета картинки: по ним красится волна. Чужой сервер без CORS — цвета по адресу: тот же адрес, те же цвета. */

import { shrink } from '../lib/shrink'

type Rgb = [number, number, number]

function hsl([r, g, b]: Rgb): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}

/** Насыщенность не выше 0,6, яркость 0,34–0,52 — без кислоты. */
const calm = (h: number, s: number) => `hsl(${Math.round(h)} ${Math.round(Math.min(0.6, Math.max(0.28, s)) * 100)}% ${Math.round((0.34 + Math.min(0.18, s * 0.2)) * 100)}%)`

export function seeded(src: string): string[] {
  let x = 7
  for (let i = 0; i < src.length; i++) x = (x * 31 + src.charCodeAt(i)) >>> 0
  const h = x % 360
  return [calm(h, 0.5), calm((h + 48) % 360, 0.45), calm((h + 200) % 360, 0.4)]
}

const SIDE = 24

function palette(img: CanvasImageSource, src: string): string[] {
  try {
    const c = document.createElement('canvas')
    c.width = c.height = SIDE
    const g = c.getContext('2d', { willReadFrequently: true })
    if (!g) return seeded(src)
    g.drawImage(img, 0, 0, SIDE, SIDE)
    const d = g.getImageData(0, 0, SIDE, SIDE).data
    // 12 корзин по тону; вес — насыщенность × близость к средней яркости, серое и чёрное не считаются.
    const bins = Array.from({ length: 12 }, () => ({ w: 0, h: 0, s: 0 }))
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3]! < 200) continue
      const [h, s, l] = hsl([d[i]!, d[i + 1]!, d[i + 2]!])
      if (s < 0.18 || l < 0.1 || l > 0.92) continue
      const w = s * (1 - Math.abs(l - 0.5))
      const b = bins[Math.floor(h / 30) % 12]!
      b.w += w
      b.h += h * w
      b.s += s * w
    }
    const top = bins.filter((b) => b.w > 0).sort((a, b) => b.w - a.w)
    if (!top.length) return seeded(src)
    const first = top[0]!
    const far = top.find((b) => Math.abs(b.h / b.w - first.h / first.w) > 40) ?? top[1] ?? first
    return [first, far, top[2] ?? first].map((b) => calm(b.h / b.w, b.s / b.w))
  } catch {
    return seeded(src)
  }
}

const cache = new Map<string, Promise<string[]>>()

export function colorsOf(src: string): Promise<string[]> {
  const hit = cache.get(src)
  if (hit) return hit
  const task = shrink(src, SIDE, SIDE).then((img) => palette(img, src), () => seeded(src))
  cache.set(src, task)
  return task
}
