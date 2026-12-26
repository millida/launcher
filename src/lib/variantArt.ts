import { useEffect, useState } from 'react'

/**
 * Превью вещи-расцветки (модель v3.1). У вещи на CDN одно превью — той
 * расцветки, которую выбирает render_previews.py мода (белая, обычная, светлая…,
 * см. defaultVariant); у части расцветок есть своё превью. Расцветке без своего
 * перекрашиваем общее превью на холсте: из цвета показанной расцветки в свой.
 * Результат кэшируется: одна перекраска на пару «превью + цвет».
 *
 * Аудит всех вещей 02.10.2026: прежняя перекраска трогала только насыщенные
 * пиксели (s ≥ 0.18). У чёрной, белой и серой базы таких нет — карточки
 * «красных», «синих» и «белых» расцветок выходили копией чёрной базы. Теперь
 * у бесцветной базы перекрашиваются пиксели её светлоты: в серую цель — по
 * светлоте, в цветную — с подтяжкой к цвету. Точно расцветку повторит только
 * своё превью: перекраска — запасной путь, пока его нет.
 */

import { hexColor, recolorPixels } from './variantRecolor'
import { darkPixels } from './darkLook'
import { usePackedPreview } from './itemPack'
import { screenSettled } from './screenSettle'
import { t } from '../i18n'

export { hexColor, recolorPixels }

const cache = new Map<string, Promise<string>>()

/** `same` — картинка светлая и без перекраски: остаётся как есть. */
type Reply = { id: number; blob?: Blob; same?: boolean; error?: string }
const pending = new Map<number, { ok: (b: Blob | null) => void; fail: (e: Error) => void }>()
let worker: Worker | null | undefined
let seq = 0

function recolorWorker(): Worker | null {
  if (worker !== undefined) return worker
  worker = null
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return null
  try {
    const w = new Worker(new URL('./variantArt.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<Reply>) => {
      const p = pending.get(e.data.id)
      if (!p) return
      pending.delete(e.data.id)
      if (e.data.blob || e.data.same) p.ok(e.data.blob ?? null)
      else p.fail(new Error(e.data.error || t('перекраска')))
    }
    w.onerror = () => {
      worker = null
      w.terminate()
      for (const p of pending.values()) p.fail(new Error(t('перекраска')))
      pending.clear()
    }
    worker = w
  } catch {
    worker = null
  }
  return worker
}

async function paintOffThread(img: HTMLImageElement, from: string | null, to: string | null): Promise<Blob | null> {
  const w = recolorWorker()
  if (!w) throw new Error(t('перекраска'))
  const bitmap = await createImageBitmap(img)
  const id = ++seq
  return new Promise<Blob | null>((ok, fail) => {
    pending.set(id, { ok, fail })
    w.postMessage({ id, bitmap, from, to }, [bitmap])
  })
}

function paintHere(img: HTMLImageElement, from: string | null, to: string | null): Promise<Blob | null> {
  const c = document.createElement('canvas')
  c.width = img.naturalWidth
  c.height = img.naturalHeight
  const g = c.getContext('2d', { willReadFrequently: true })
  if (!g) return Promise.reject(new Error(t('холст')))
  g.drawImage(img, 0, 0)
  const data = g.getImageData(0, 0, c.width, c.height)
  if (to) recolorPixels(data.data, from, to)
  if (!darkPixels(data.data, c.width, c.height) && !to) return Promise.resolve(null)
  g.putImageData(data, 0, 0)
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error(t('холст')))), 'image/png'))
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = src
  try {
    await img.decode()
  } catch {
    throw new Error(t('картинка'))
  }
  return img
}

/** Перекраска (`to`) и осветление тёмной вещи (darkLook); без `to` — только осветление. */
function paint(src: string, from: string | null | undefined, to: string | null): Promise<string> {
  const key = src + '|' + (from || '') + '|' + (to ?? '')
  const known = cache.get(key)
  if (known) return known
  const job = (async () => {
    if (to && !hexColor(to)) throw new Error(t('цвет'))
    // Recolouring is a per-pixel loop plus PNG encoding: off the transition frames and off the main thread.
    const loading = loadImage(src)
    loading.catch(() => undefined)
    await screenSettled()
    const img = await loading
    const base = from ?? null
    const blob = await paintOffThread(img, base, to).catch(() => paintHere(img, base, to))
    return blob ? URL.createObjectURL(blob) : src
  })()
  job.catch(() => cache.delete(key))
  cache.set(key, job)
  return job
}

/**
 * Адрес превью своей расцветки. `color` пуст или совпадает с базовой — само превью: сразу из сборки (itemPack),
 * а чего в сборке нет — с CDN. `null` — картинка ещё едет. Перекраска не удалась — тоже само превью.
 * Чёрная вещь не остаётся чёрным пятном: в сборке она уже осветлена, картинка с CDN осветляется здесь.
 */
export function useVariantPreview(src: string | null | undefined, from?: string | null, color?: string | null): string | null | undefined {
  const packed = usePackedPreview(src)
  const tint = !!src && !!color && hexColor(color) !== null && (from || '').toLowerCase().replace('#', '') !== color.toLowerCase().replace('#', '') ? color : null
  // Перекраске нужна исходная картинка: у чёрной вещи в сборке лежит осветлённая.
  const base = tint || packed === undefined ? src : packed
  const [done, setDone] = useState<{ of: string; url: string } | null>(null)
  const want = src && (tint || packed === undefined) ? src + '|' + (from || '') + '|' + (tint ?? '') : ''
  useEffect(() => {
    if (!want || !src) return
    let alive = true
    paint(src, from, tint).then(
      (url) => alive && setDone({ of: want, url }),
      () => alive && setDone({ of: want, url: src }),
    )
    return () => {
      alive = false
    }
  }, [want, src, from, tint])
  if (want && done && done.of === want) return done.url
  return tint ? null : base
}
