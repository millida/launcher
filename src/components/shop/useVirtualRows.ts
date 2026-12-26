import { useCallback, useLayoutEffect, useEffect, useRef, useState } from 'react'

/**
 * Виртуальная сетка (QA 06.10.2026, «Что внутри» у «Осколочного» строило ~14 000
 * узлов): сетка `repeat(auto-fill, minmax(minCol, 1fr))` рисует только ряды
 * в окне прокрутки и `overscan` рядов вокруг, остальное — пустые отступы той же
 * высоты. Плитки одной высоты (меряется первая), прокрутка — ближайший предок
 * с overflow auto/scroll. Петли анимаций и снимки вещей живут только у видимых.
 */
export function rowWindow(o: { count: number; cols: number; rowH: number; top: number; height: number; overscan: number }) {
  const rows = Math.ceil(o.count / Math.max(1, o.cols))
  const h = Math.max(1, o.rowH)
  const first = Math.min(rows, Math.max(0, Math.floor(o.top / h) - o.overscan))
  const last = Math.min(rows, Math.ceil((o.top + o.height) / h) + o.overscan)
  return { start: first, end: Math.max(first, last), rows }
}

/** Высота плитки, общая у сеток с одним `kin`: раздел за экраном ещё не нарисовал ни одной карточки, а место занять должен точное. */
const kinH = new Map<string, number>()
const kinAsk = new Set<() => void>()

/** Сколько колонок сетка поставила на самом деле: минимум ширины карточки меняется стилями на узком окне. */
const colsOf = (box: HTMLElement, minCol: number, gap: number) => {
  const tracks = getComputedStyle(box).gridTemplateColumns.split(' ').filter((x) => x.endsWith('px')).length
  return tracks || Math.max(1, Math.floor((box.clientWidth + gap) / (minCol + gap)))
}

export function useVirtualRows(count: number, { minCol, gap, overscan = 2, guess = 230, kin = '' }: { minCol: number; gap: number; overscan?: number; guess?: number; kin?: string }) {
  const [box, setBox] = useState<HTMLElement | null>(null)
  const ref = useCallback((el: HTMLElement | null) => setBox(el), [])
  const [cols, setCols] = useState(4)
  const [rowH, setRowH] = useState(() => kinH.get(kin) ?? guess + gap)
  const tileH = useRef(rowH)
  /**
   * `known`: место сетки измерено, когда карточки уже были. До этого рисуется только пустое место нужной высоты: пока лента
   * стоит на скелетонах, все её разделы «рядом», и каждый строил свои семь рядов — 470 карточек, 9 400 узлов одним
   * куском, 1,2 с на слабом ПК (24.12.2026).
   */
  const [view, setView] = useState({ top: 0, height: 900, known: false })
  const raf = useRef(0)
  const askRef = useRef<() => void>(() => {})
  const measureRef = useRef<() => void>(() => {})
  const countRef = useRef(count)
  countRef.current = count

  // До показа кадра: место меряется по пустым отступам, это десяток элементов, а не сотни карточек.
  useLayoutEffect(() => {
    if (!box) return
    let scroller: HTMLElement | null = box.parentElement
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement
    let wide = -1
    let n = 1
    let own = 0
    const measure = () => {
      raf.current = 0
      if (box.clientWidth !== wide) {
        wide = box.clientWidth
        n = colsOf(box, minCol, gap)
      }
      setCols(n)
      // Пустая сетка держит скелетоны, их высота — не высота карточки.
      const tileHeight = countRef.current ? box.firstElementChild?.getBoundingClientRect().height : 0
      if (tileHeight) tileH.current = tileHeight + gap
      if (kin && tileHeight && Math.abs(own - tileHeight) > 0.5) {
        own = tileHeight
        kinH.set(kin, tileH.current)
        for (const tell of kinAsk) if (tell !== ask) tell()
      } else if (kin && !tileHeight) tileH.current = kinH.get(kin) ?? tileH.current
      setRowH(tileH.current)
      const sr = scroller ? scroller.getBoundingClientRect() : { top: 0, height: window.innerHeight }
      const br = box.getBoundingClientRect()
      const top = sr.top + (scroller?.clientTop ?? 0) - br.top
      const height = scroller?.clientHeight ?? sr.height
      // Перерисовка — только когда сменились сами ряды: на каждый кадр прокрутки сетка строилась заново (23.12.2026: кадры по 233 мс на слабом ПК).
      const rows = (v: { top: number; height: number }) => rowWindow({ count: countRef.current, cols: n, rowH: tileH.current, ...v, overscan })
      setView((previous) => {
        const was = rows(previous)
        const now = rows({ top, height })
        const known = countRef.current > 0
        return previous.known === known && was.start === now.start && was.end === now.end ? previous : { top, height, known }
      })
    }
    // Пересчёт по кадру, но не только: если кадр не пришёл (вкладка в фоне, окно свёрнуто), через 80 мс считаем по таймеру —
    // иначе окно рядов навсегда застывало на старой прокрутке и конец списка не показывался (QA-5 п.1).
    let timer = 0
    const run = () => {
      if (raf.current) cancelAnimationFrame(raf.current)
      window.clearTimeout(timer)
      timer = 0
      measure()
    }
    const ask = () => {
      if (!raf.current) raf.current = requestAnimationFrame(run)
      if (!timer) timer = window.setTimeout(run, 80)
    }
    askRef.current = ask
    measureRef.current = measure
    kinAsk.add(ask)
    measure()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(ask) : null
    ro?.observe(box)
    if (scroller) ro?.observe(scroller)
    const target: HTMLElement | Window = scroller ?? window
    target.addEventListener('scroll', ask, { passive: true })
    window.addEventListener('resize', ask)
    return () => {
      kinAsk.delete(ask)
      ro?.disconnect()
      target.removeEventListener('scroll', ask)
      window.removeEventListener('resize', ask)
      if (raf.current) cancelAnimationFrame(raf.current)
      raf.current = 0
      window.clearTimeout(timer)
    }
  }, [box, minCol, gap, overscan, kin])

  const waiting = count > 0 && !view.known
  useLayoutEffect(() => {
    if (waiting) measureRef.current()
  }, [waiting])

  // Список стал другим (фильтр, поиск): окно рядов пересчитывается сразу, на этом и следующем кадре, не дожидаясь прокрутки.
  useEffect(() => {
    askRef.current()
    const id = window.setTimeout(() => askRef.current(), 60)
    return () => window.clearTimeout(id)
  }, [count])

  const seen = rowWindow({ count, cols, rowH, top: view.top, height: view.height, overscan })
  const w = waiting ? { ...seen, start: 0, end: 0 } : seen
  return {
    ref,
    from: w.start * cols,
    to: Math.min(count, w.end * cols),
    padTop: w.start * rowH,
    padBottom: Math.max(0, (w.rows - w.end) * rowH),
  }
}
