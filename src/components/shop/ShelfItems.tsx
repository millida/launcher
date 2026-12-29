import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { RARITY_PALETTE } from '../../lib/rarityPalette'
import { useBackdropLive } from '../../lib/renderGate'
import type { ItemRef } from '../../lib/rubies'
import { ItemCardArt } from './ItemCardArt'

/** Вещи над сундуком на карточке раздела: сменяют друг друга, пока карточка на экране. Одни и те же у ящиков и у бесплатного сундука. */
export function ShelfItems({ list }: { list: ItemRef[] }) {
  const box = useRef<HTMLSpanElement>(null)
  const [at, setAt] = useState(0)
  const [prev, setPrev] = useState(-1)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((es) => setSeen(es.some((e) => e.isIntersecting)))
    io.observe(el)
    return () => io.disconnect()
  }, [])
  // Под открытием сундука полка стоит: смена десяти вещей разом держала окно посреди ролика.
  const live = useBackdropLive()
  const calm = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  useEffect(() => {
    if (!seen || !live || calm || list.length < 2) return
    const id = window.setInterval(() => setAt((n) => { setPrev(n); return (n + 1) % list.length }), 1800)
    return () => window.clearInterval(id)
  }, [seen, live, calm, list.length])
  // Следующая вещь стоит заранее, невидимой: без этого на смене место над сундуком пустело, пока её картинка едет.
  const n = Math.max(1, list.length)
  const cur = list[at % n]
  const shown = [prev >= 0 && prev !== at ? list[prev % n] : undefined, cur, seen && n > 1 ? list[(at + 1) % n] : undefined].filter((it, i, all): it is ItemRef => !!it && all.findIndex((x) => x?.code === it.code) === i)
  return (
    <span ref={box} className="rcs-rot" aria-hidden="true">
      {shown.map((it) => (
        <span key={it.code} className={'rcs-rit ' + (it === cur ? 'on' : it === list[prev % n] ? 'off' : 'next')} style={{ ['--pz' as string]: RARITY_PALETTE[it.rarity].tone } as CSSProperties}>
          <ItemCardArt item={it} />
        </span>
      ))}
    </span>
  )
}
