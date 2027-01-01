import { useEffect, type ReactNode } from 'react'
import { useGridCols } from '../../lib/useGridCols'
import { Skeleton } from './Skeleton'
import { Section } from './Section'
import { useState } from 'react'
import '../../styles/17-v8-kit.css'

/**
 * Сетка квадратных плиток. Колонок столько, сколько влезает по ширине окна (--cols); на экране ряда видно две строки,
 * `all` показывает всю сетку («Показать все»). `lead` — плитка «+», занимает первое место. Пока `loading` — скелетоны на тех же местах.
 * `onOverflow` сообщает, что часть плиток не поместилась (нужна кнопка «Показать все»).
 */
/** Сколько плиток ряда видно: у `tail` место есть всегда, уступают ему последние из `items`. */
export const tilesShown = (items: number, room: number, tail: boolean): { shown: number; over: boolean } => {
  const free = Math.max(0, room - (tail ? 1 : 0))
  return { shown: Math.min(items, free), over: items > free }
}

export function TileGrid({
  items,
  tail,
  lead,
  leadN,
  rows = 2,
  all = false,
  loading = false,
  onOverflow,
  data,
  attrs,
  children,
  min,
}: {
  items: ReactNode[]
  /** Плитка, которую «Показать все» не прячет: на экране всех сборок её нет. */
  tail?: ReactNode
  lead?: ReactNode
  /** Сколько плиток в `lead` (по умолчанию одна). */
  leadN?: number
  rows?: number
  all?: boolean
  loading?: boolean
  onOverflow?: (over: boolean) => void
  /** data-section для телеметрии/обхода. */
  data?: string
  /** Остальные data-атрибуты (data-src, data-private). */
  attrs?: Record<string, string>
  children?: ReactNode
  /** Минимальная ширина плитки: крупные карточки (серверы) — меньше колонок. */
  min?: number
}) {
  const [ref, cols] = useGridCols<HTMLDivElement>(min)
  const cap = cols * rows
  const room = cap - (lead ? (leadN ?? 1) : 0)
  const fit = tilesShown(items.length, room, !!tail)
  const over = !all && fit.over
  useEffect(() => onOverflow?.(over), [over, onOverflow])
  const shown = all ? items : items.slice(0, fit.shown)
  return (
    <div className="hub-grid v8-grid" ref={ref} data-section={data} {...attrs}>
      {lead}
      {loading && !shown.length ? <Skeleton kind="tile" n={Math.max(0, room)} /> : shown}
      {tail}
      {children}
    </div>
  )
}

/** Ряд целиком: заголовок, две строки плиток, «Показать все» появляется, когда есть что показать. */
export function TileShelf({ id, title, items, tail, lead, leadN, rows, loading, onAll, track, data, attrs, action, min, arrow }: { id?: string; arrow?: boolean; title: ReactNode; items: ReactNode[]; tail?: ReactNode; lead?: ReactNode; leadN?: number; rows?: number; loading?: boolean; onAll: () => void; track?: string; data?: string; attrs?: Record<string, string>; action?: ReactNode; min?: number }) {
  const [over, setOver] = useState(false)
  return (
    <Section id={id} title={title} onAll={over ? onAll : undefined} track={track} action={action} arrow={arrow}>
      <TileGrid items={items} tail={tail} lead={lead} leadN={leadN} rows={rows} loading={loading} onOverflow={setOver} data={data} attrs={attrs} min={min} />
    </Section>
  )
}
