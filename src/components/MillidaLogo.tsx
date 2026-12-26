/**
 * Официальный пиксельный логотип Millida (как millida.net/millida-trade-logo.svg): ступенчатый срез, без скруглений,
 * в цвет тира — зелёный, PLUS жёлтый, DIAMOND голубой (владелец 18.12.2026). Рисуется на целой сетке, без размытия.
 */
const SQ = 'M24 0H352V24H376V352H352V376H24V352H0V24H24Z'
const M =
  'M210.071 120.946H120.949V254.654H254.641L254.642 165.517H299.209V254.654H299.222V299.222H76.3809V120.946H76.3672V76.3774H210.071V120.946ZM210.071 210.084H165.503V165.516H210.071V210.084ZM299.209 120.947H254.656V165.515H210.088V120.947H254.641V76.3784H299.209V120.947Z'
const FILL = { green: '#5EC64D', plus: '#F5BD2C', diamond: '#3AA6E8' } as const

export function MillidaLogo({ tone = 'green', size = 32, className }: { tone?: keyof typeof FILL; size?: number; className?: string }) {
  const id = 'mlc-' + tone
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 376 376" shapeRendering="crispEdges" aria-hidden="true">
      <defs>
        <clipPath id={id}>
          <path d={SQ} />
        </clipPath>
      </defs>
      <g clipPath={'url(#' + id + ')'}>
        <path d={SQ} fill={FILL[tone]} />
        <rect x="0" y="0" width="376" height="18" fill="#fff" fillOpacity=".3" />
        <rect x="0" y="0" width="18" height="376" fill="#fff" fillOpacity=".1" />
        <rect x="358" y="0" width="18" height="376" fill="#000" fillOpacity=".14" />
        <rect x="0" y="346" width="376" height="30" fill="#000" fillOpacity=".32" />
      </g>
      <g transform="translate(0 -8)">
        <path d={M} fill="#000" fillOpacity=".22" transform="translate(10 10)" />
        <path d={M} fill="#fff" />
      </g>
    </svg>
  )
}
