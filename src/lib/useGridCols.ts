import { useEffect, useState } from 'react'

/** Сетка плиток экрана «Сборки»: минимальная ширина плитки и зазор — те же, что в CSS (--tile-min, --tile-gap в 16-hub-tiles.css). */
export const TILE_MIN = 200
export const TILE_GAP = 14

/** Ширина ряда на экране одна на все сетки: первая её меряет, остальные начинают с готовой. */
let known = 0
const colsOf = (w: number, min: number) => Math.max(2, Math.min(12, Math.floor((w + TILE_GAP) / (min + TILE_GAP))))

/**
 * Сколько плиток влезает в строку при ширине контейнера. Контейнер получает --cols, по нему CSS строит сетку,
 * а блоки режут список до «две строки» — без обрезанных плиток и без скрытых рядов.
 * Ширину читает только ResizeObserver, когда вёрстка уже посчитана: чтение в эффекте каждой из восьми сеток
 * заставляло браузер считать экран восемь раз подряд.
 */
export function useGridCols<T extends HTMLElement>(min = TILE_MIN): [(el: T | null) => void, number] {
  const [el, setEl] = useState<T | null>(null)
  const [cols, setCols] = useState(() => (known ? colsOf(known, min) : 6))
  useEffect(() => {
    if (!el) return
    const put = (w: number) => {
      if (w < 200) return
      known = w
      const n = colsOf(w, min)
      el.style.setProperty('--cols', String(n))
      setCols(n)
    }
    put(known || el.clientWidth)
    const ro = new ResizeObserver(() => put(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [el, min])
  return [setEl, cols]
}
