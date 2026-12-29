import { useEffect, useState } from 'react'
import { loadPremiumPack } from './premium'

const memo = new Map<string, Promise<string | null>>()

/** Размер картинки без показа. */
function probe(url: string): Promise<{ url: string; r: number }> {
  return new Promise((ok) => {
    const im = new Image()
    im.onload = () => ok({ url, r: im.naturalWidth / Math.max(1, im.naturalHeight) })
    im.onerror = () => ok({ url, r: 0 })
    im.src = url
  })
}

/** Самый «широкий» из первых кадров галереи сборки: от 1.6:1, ближе к 21:9 — лучше. Нет такого — null (баннер сам встанет на размытую копию обложки). */
export function wideShotOf(id: string): Promise<string | null> {
  let p = memo.get(id)
  if (!p) {
    p = loadPremiumPack(id)
      .then((d) => Promise.all((d.screenshots || []).filter(Boolean).slice(0, 6).map(probe)))
      .then((xs) => xs.filter((x) => x.r >= 1.6).sort((a, b) => Math.abs(a.r - 2.33) - Math.abs(b.r - 2.33))[0]?.url || null)
      .catch(() => null)
    memo.set(id, p)
  }
  return p
}

export function useWideShot(id: string | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setUrl(null)
    if (id) void wideShotOf(id).then((u) => alive && setUrl(u))
    return () => {
      alive = false
    }
  }, [id])
  return url
}
