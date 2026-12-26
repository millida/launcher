import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChipRow, type Chip } from './Sections'

/**
 * Раздел общей ленты гардероба. Заголовок и чипы стоят сразу, а плитки
 * собираются, когда раздел подошёл к экрану: сотни плиток всех разделов сразу не
 * нужны, а `content-visibility` (character.css) не рисует то, что вне экрана.
 * Корень наблюдения — панель, если листается она, иначе окно (узкое окно).
 */
export function FeedSection({
  id,
  title,
  chips,
  chip,
  onChip,
  tools,
  height,
  children,
}: {
  id: string
  title: string
  chips?: Chip[]
  chip?: string
  onChip?: (key: string) => void
  tools?: ReactNode
  /** Высота заглушки до сборки плиток: полоса прокрутки не прыгает. */
  height: number
  children: () => ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') return setNear(true)
    const box = el.closest('.ch-scroll, .ch-panel') as HTMLElement | null
    const root = box && /(auto|scroll)/.test(getComputedStyle(box).overflowY) ? box : null
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true)
          io.disconnect()
        }
      },
      { root, rootMargin: '2400px 0px 2400px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <section ref={ref} id={id} className="ch-feed-sec" data-feed={id}>
      <div className="ch-bar">
        <h3 className="ch-bar-title">{title}</h3>
        {chips && chips.length > 1 && onChip ? <ChipRow chips={chips} active={chip ?? chips[0].key} onPick={onChip} /> : null}
        {tools ? <div className="ch-tools">{tools}</div> : null}
      </div>
      {near ? children() : <span className="skel ch-feed-skel" style={{ height }} aria-hidden="true" />}
    </section>
  )
}
