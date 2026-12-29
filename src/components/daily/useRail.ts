import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cellsAhead, pageRail, railEdges, type RailEdge } from './railScroll'

/**
 * Лента прокрутки: колесо листает вбок, мышью можно тащить, стрелки —
 * на `step` пикселей. Клик после перетаскивания гасится, чтобы не открыть PLUS
 * или сундук случайно.
 */
export function useRail(focus: unknown, step: number, focusSel?: string) {
  const ref = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState<RailEdge>({ l: false, r: false })
  const [ahead, setAhead] = useState(0)

  const sync = () => {
    const el = ref.current
    if (!el) return
    const e = railEdges(el, 2)
    setEdge((was) => (was.l === e.l && was.r === e.r ? was : e))
    setAhead(cellsAhead(el))
  }

  // Первая клетка, которую можно забрать (или ближайшая закрытая), — по
  // центру: при открытии и после раскрытия награды.
  useLayoutEffect(() => {
    const el = ref.current
    const now = focusSel ? el?.querySelector<HTMLElement>(focusSel) : null
    if (el && now) {
      const to = now.offsetLeft + now.offsetWidth / 2 - el.clientWidth / 2
      // Ряд встаёт на целую клетку: обрезанный край читается как ошибка (владелец 26.12.2026).
      const starts = [...(now.parentElement?.children ?? [])].map((c) => (c as HTMLElement).offsetLeft - (now.parentElement!.firstElementChild as HTMLElement).offsetLeft)
      el.scrollLeft = starts.reduce((a, b) => (Math.abs(b - to) < Math.abs(a - to) ? b : a), 0)
    }
    sync()
  }, [focus])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    // Вертикальное колесо больше не листает трек вбок (08.10.2026: открыл пропуск — экран «поехал»);
    // вбок — тачпадом, перетаскиванием и стрелками.
    const onWheel = (_e: WheelEvent) => {}
    let x0 = 0
    let s0 = 0
    let id = -1
    let moved = false
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return
      id = e.pointerId
      x0 = e.clientX
      s0 = el.scrollLeft
      moved = false
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return
      const dx = e.clientX - x0
      if (!moved && Math.abs(dx) < 5) return
      if (!moved) {
        moved = true
        el.setPointerCapture(id)
        el.classList.add('drag')
      }
      el.scrollLeft = s0 - dx
    }
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return
      id = -1
      el.classList.remove('drag')
    }
    const click = (e: MouseEvent) => {
      if (!moved) return
      moved = false
      e.stopPropagation()
      e.preventDefault()
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('click', click, true)
    el.addEventListener('scroll', sync, { passive: true })
    const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync)
    size?.observe(el)
    return () => {
      size?.disconnect()
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('click', click, true)
      el.removeEventListener('scroll', sync)
    }
  }, [])

  const page = (dir: 1 | -1) => {
    const el = ref.current
    if (!el) return
    // Шаг 0 — столько целых клеток, сколько видно, без одной: последняя остаётся на экране.
    const cell = el.querySelector<HTMLElement>(':scope > * > *')
    const w = cell ? cell.offsetWidth + 8 : 160
    pageRail(el, dir, step || w * Math.max(1, Math.floor(el.clientWidth / w) - 1))
  }
  return { ref, edge, page, ahead }
}
