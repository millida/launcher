/** Знак Millida в цвет тира (владелец 18.12.2026): жёлтый — PLUS, голубой — DIAMOND. Пиксельная сетка, без размытия. */
const SQ = 'M24 0H352V24H376V352H352V376H24V352H0V24H24Z'
const M =
  'M210.071 120.946H120.949V254.654H254.641L254.642 165.517H299.209V254.654H299.222V299.222H76.3809V120.946H76.3672V76.3774H210.071V120.946ZM210.071 210.084H165.503V165.516H210.071V210.084ZM299.209 120.947H254.656V165.515H210.088V120.947H254.641V76.3784H299.209V120.947Z'

export function TierMark({ tier, size = 22, white = false }: { tier: 'PLUS' | 'DIAMOND'; size?: number; white?: boolean }) {
  // На цветной подложке подписчика — чисто белый силуэт знака, без тёмной плашки (владелец 18.12.2026).
  if (white)
    return (
      <svg className="tier-mark" width={size} height={size} viewBox="0 0 376 376" shapeRendering="crispEdges" aria-hidden="true">
        <path d={M} fill="#ffffff" transform="translate(0 -8)" />
      </svg>
    )
  // DIAMOND — весь голубой: белая плашка знака и голубая буква (владелец 18.12.2026), не жёлтый.
  const fill = tier === 'DIAMOND' ? '#2f8fd0' : '#f5bd2c'
  const ink = tier === 'DIAMOND' ? '#ffffff' : '#2a1a02'
  return (
    <svg className="tier-mark" width={size} height={size} viewBox="0 0 376 376" shapeRendering="crispEdges" aria-hidden="true">
      <path d={SQ} fill={ink} />
      <path d={M} fill={fill} transform="translate(0 -8)" />
    </svg>
  )
}
