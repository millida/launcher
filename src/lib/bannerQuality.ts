import { shrink } from './shrink'
// Баннеры серверов бывают негодными для карточки (99.0.7: полоса 468x60 режется object-fit, белая кайма, голое небо).
// Решение — чистая функция по размерам и яркости краёв; пиксели читаем только если сервер картинок отдаёт CORS, иначе баннер остаётся.

export const ART_RATIO = 2
const MAX_RATIO = 2.3
const STRIP_RATIO = 6
const MIN_RATIO = 1.25
const MIN_WIDTH = 300
const BAND = 0.1

export type BannerVerdict = 'ok' | 'wide' | 'narrow' | 'strip' | 'small' | 'edge' | 'flat'

/** Широкий и почти квадратный баннер показываются целиком поверх волны, без обрезки; негодные уходят на волну. */
export const fitsWhole = (v: BannerVerdict) => v === 'wide' || v === 'narrow'
export const usable = (v: BannerVerdict) => v === 'ok' || fitsWhole(v)

/** По размерам: полоса 468x60 (негодна), широкий и почти квадрат (целиком поверх волны), мелкий (мыло). */
export function sizeVerdict(w: number, h: number): BannerVerdict {
  if (!w || !h) return 'small'
  if (w < MIN_WIDTH) return 'small'
  const r = w / h
  if (r > STRIP_RATIO) return 'strip'
  if (r > MAX_RATIO) return 'wide'
  if (r < MIN_RATIO) return 'narrow'
  return 'ok'
}

type Stat = { mean: number; dev: number }
function bandStat(d: Uint8ClampedArray, w: number, x0: number, y0: number, x1: number, y1: number): Stat {
  let n = 0
  let sum = 0
  let sq = 0
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4
      // прозрачное считаем белым: на карточке оно даст пустую полосу
      const l = d[i + 3] < 40 ? 255 : 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
      sum += l
      sq += l * l
      n++
    }
  const mean = n ? sum / n : 0
  return { mean, dev: Math.sqrt(Math.max(0, (n ? sq / n : 0) - mean * mean)) }
}

/** По пикселям (RGBA, любой размер сетки): белая или однотонная кайма шире 10% стороны — «edge»; почти гладкая картинка целиком (небо) — «flat». */
export function pixelVerdict(d: Uint8ClampedArray, w: number, h: number): BannerVerdict {
  const bx = Math.max(1, Math.round(w * BAND))
  const by = Math.max(1, Math.round(h * BAND))
  const bands = [bandStat(d, w, 0, 0, w, by), bandStat(d, w, 0, h - by, w, h), bandStat(d, w, 0, 0, bx, h), bandStat(d, w, w - bx, 0, w, h)]
  if (bands.some((b) => b.mean > 238 && b.dev < 14)) return 'edge'
  const all = bandStat(d, w, 0, 0, w, h)
  if (all.dev < 24) return 'flat'
  if (bands.some((b) => b.dev < 4)) return 'edge'
  return 'ok'
}

const seen = new Map<string, Promise<BannerVerdict>>()

/** Вердикт по адресу баннера (кэш на адрес). Картинка закрыта CORS — сверяем только по размерам. */
export function judgeBanner(src: string, w: number, h: number): Promise<BannerVerdict> {
  const bySize = sizeVerdict(w, h)
  if (!usable(bySize)) return Promise.resolve(bySize)
  let p = seen.get(src)
  if (!p) {
    const tall = Math.max(8, Math.round(64 / (w / h)))
    p = shrink(src, 64, tall)
      .then((img): BannerVerdict => {
        const c = document.createElement('canvas')
        c.width = 64
        c.height = tall
        const g = c.getContext('2d', { willReadFrequently: true })
        if (!g) return bySize
        g.drawImage(img, 0, 0, 64, tall)
        const px = pixelVerdict(g.getImageData(0, 0, 64, tall).data, 64, tall)
        return px === 'ok' ? bySize : px
      })
      .catch(() => bySize)
    seen.set(src, p)
  }
  return p
}
