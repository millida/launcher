import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { fit, volFor, type Vol } from './px3d/px3d'

export function Icon({
  id,
  className = 'icon',
  style,
  flat = false,
}: {
  id: string
  className?: string
  style?: CSSProperties
  /** Плоский значок даже там, где есть объёмный (значок-действие в кнопке). */
  flat?: boolean
}) {
  const vol = flat ? null : volFor(id)
  if (vol) return <VolIcon id={id} vol={vol} className={className} style={style} />
  return (
    <svg className={className} style={style}>
      <use href={'#' + id} />
    </svg>
  )
}

/**
 * Размер значка задаёт CSS. Коробку меряем один раз: объёмный рисунок встаёт
 * только целой клеткой от 2 (в 22 px и больше). В кнопках 14–18 px клетка
 * была бы 1, объём там не читается — остаётся плоский значок.
 */
function VolIcon({ id, vol, className, style }: { id: string; vol: Vol; className: string; style?: CSSProperties }) {
  const ref = useRef<SVGSVGElement>(null)
  const [box, setBox] = useState<[number, number] | null>(null)
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect()
    if (r && r.width >= 1 && r.height >= 1) setBox([Math.round(r.width), Math.round(r.height)])
  }, [])
  const at = box ? fit(vol, box[0], box[1]) : null
  if (!box || !at || at.cell < 2) {
    return (
      <svg ref={ref} className={className} style={style}>
        <use href={'#' + id} />
      </svg>
    )
  }
  return (
    <svg ref={ref} className={className + ' vol'} style={style} viewBox={`0 0 ${box[0]} ${box[1]}`} shapeRendering="crispEdges" overflow="visible">
      <g stroke="none" transform={`translate(${at.ox} ${at.oy}) scale(${at.cell})`}>
        {vol.paths.map((p) => (
          <path key={p.fill} fill={p.fill} d={p.d} />
        ))}
      </g>
    </svg>
  )
}
