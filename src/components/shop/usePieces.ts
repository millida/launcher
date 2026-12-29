import { startTransition, useEffect, useState } from 'react'
import { MOUNTED_EVENT } from './LazyGate'

/** A window that draws nothing for a while (no focus, another window on top) still gets the whole feed. */
const NO_FRAME_MS = 120

/**
 * The shop feed is put together a piece per frame, from the top. All of it at once froze the window for a quarter of a second
 * on an M5 Pro and for a second on a weak PC, though a person sees only the first two sections (29.12.2026).
 * `key` — another feed: it starts from the first piece again. Returns how many pieces to draw.
 */
export function usePieces(total: number, key: string): number {
  const [at, setAt] = useState({ key, n: 1 })
  // Left for another tab and came back: from the first piece again, not where it was left.
  if (at.key !== key) setAt({ key, n: 1 })
  const n = at.key === key ? at.n : 1
  useEffect(() => {
    // The pause of what is off the screen (useSectionPause) and the bar of sections look for the new ones.
    if (n > 1) window.dispatchEvent(new Event(MOUNTED_EVENT))
    if (n >= total) return
    let over = false
    const next = () => {
      if (over) return
      over = true
      startTransition(() => setAt({ key, n: n + 1 }))
    }
    // The next one starts after the previous one is on the screen, not before.
    let after = 0
    const frame = requestAnimationFrame(() => (after = window.setTimeout(next, 0)))
    const late = window.setTimeout(next, NO_FRAME_MS)
    return () => {
      over = true
      cancelAnimationFrame(frame)
      window.clearTimeout(after)
      window.clearTimeout(late)
    }
  }, [key, n, total])
  return n
}
