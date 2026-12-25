import type { CSSProperties } from 'react'
import { usePxArt } from './pxArtLoad'
import { Icon } from './Icon'
import { volFor } from './px3d/px3d'

/**
 * Пиксельный значок. Рисунки — в `pxArt.ts`; здесь только отрисовка.
 *
 *   <PxIcon name="clock" />            — встроенный svg (12×12 клеток)
 *   <Icon id="i-clock" />              — то же через общий спрайт
 *
 * `crispEdges` не даёт браузеру сглаживать стыки клеток. Цвет «c» берётся из
 * `color` родителя — крестик в красной кнопке красный, галочка в зелёной зелёная.
 */
export function PxIcon({
  name,
  size,
  className = 'px-icon',
  style,
  title,
}: {
  name: string
  size?: number
  className?: string
  style?: CSSProperties
  title?: string
}) {
  const art = usePxArt()
  // Есть объёмный рисунок (как на сайте) — он, если коробка даёт клетку от 2; иначе плоский.
  if (!title && volFor('i-' + name)) {
    return <Icon id={'i-' + name} className={className} style={size ? { width: size, height: size, ...style } : style} />
  }
  const { w, h } = art ? art.pxSize(name) : { w: 12, h: 12 }
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox={'0 0 ' + w + ' ' + h}
      shapeRendering="crispEdges"
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title ? <title>{title}</title> : null}
      {art ? <PxBody name={name} art={art} /> : null}
    </svg>
  )
}

/**
 * Один контур на цвет. Прямоугольник на каждую строку клеток давал в спрайте 4600 узлов — три четверти документа,
 * и каждый общий пересчёт стилей шёл по ним: 170 мс на слабом ПК.
 */
function PxBody({ name, art }: { name: string; art: typeof import('./pxArt') }) {
  const tones = new Map<string, { fill: string; op?: number; d: string }>()
  for (const r of art.pxRects(name)) {
    const key = r.fill + (r.op ?? '')
    const t = tones.get(key) ?? { fill: r.fill, op: r.op, d: '' }
    t.d += `M${r.x} ${r.y}h${r.w}v1h-${r.w}z`
    tones.set(key, t)
  }
  return (
    <g stroke="none">
      {[...tones].map(([key, t]) => (
        <path key={key} fill={t.fill} fillOpacity={t.op} d={t.d} />
      ))}
    </g>
  )
}

/**
 * Символы для спрайта: `#i-<имя>` на каждый рисунок. Общий `Icon` ссылается на
 * них через <use>, поэтому все старые места `Icon id="i-…"` стали пиксельными
 * без правки разметки.
 */
export function PxSymbols() {
  const art = usePxArt()
  if (!art) return null
  return (
    <>
      {art.PX_NAMES.map((n) => {
        const { w, h } = art.pxSize(n)
        return (
          <symbol key={n} id={'i-' + n} viewBox={'0 0 ' + w + ' ' + h} shapeRendering="crispEdges">
            <PxBody name={n} art={art} />
          </symbol>
        )
      })}
    </>
  )
}
