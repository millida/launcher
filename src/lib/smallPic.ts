import { useEffect, useState } from 'react'

/** Картинка вдвое и более крупнее места держит в памяти лишнее: обложка 1024×1024 — 4 МБ ради значка 40×40. */
const ROOMY = 2
const made = new Map<string, Promise<string | null>>()
const ready = new Map<string, string>()

async function shrunk(src: string, px: number): Promise<string | null> {
  const r = await fetch(src, { credentials: 'omit' })
  if (!r.ok) return null
  const full = await createImageBitmap(await r.blob())
  const k = px / Math.min(full.width, full.height)
  if (k * ROOMY > 1) return full.close(), null
  const c = document.createElement('canvas')
  c.width = Math.round(full.width * k)
  c.height = Math.round(full.height * k)
  const g = c.getContext('2d')
  if (!g) return null
  g.imageSmoothingQuality = 'high'
  g.drawImage(full, 0, 0, c.width, c.height)
  full.close()
  const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/png'))
  return blob ? URL.createObjectURL(blob) : null
}

/** Уменьшенная копия картинки для значка size×size; 0 — не уменьшать. Не вышло (чужой сервер, сбой) — остаётся исходная. */
export function useSmallPic(src: string, size: number): string {
  const px = size > 0 && size <= 96 ? Math.ceil(size * Math.max(2, window.devicePixelRatio || 1)) : 0
  const key = px + '|' + src
  const [, redraw] = useState(0)
  useEffect(() => {
    if (!px || !src || ready.has(key)) return
    let alive = true
    let job = made.get(key)
    if (!job) made.set(key, (job = shrunk(src, px).catch(() => null)))
    void job.then((url) => {
      if (!url) return
      ready.set(key, url)
      if (alive) redraw((n) => n + 1)
    })
    return () => {
      alive = false
    }
  }, [key])
  return ready.get(key) ?? src
}
