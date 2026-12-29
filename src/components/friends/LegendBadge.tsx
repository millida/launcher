/** Значок «Легенда» за 50 приведённых друзей: крылатая звезда, 16×14 точек. Левая половина, правая — её зеркало. */
const HALF = [
  '.......K',
  '......KL',
  'KK....KL',
  'KWK..KGL',
  'KWWKKKLL',
  'KBWWKLLL',
  '.KWWWKLL',
  '.KBWWKGL',
  '..KBWKGG',
  '...KKGGG',
  '....KGGD',
  '....KGDK',
  '....KDK.',
  '....KK..',
]
const TONE: Record<string, string> = { K: '#3a1c00', G: '#ffc933', L: '#fff0b0', D: '#d98a00', W: '#ffffff', B: '#9cc8ff' }
const LEGEND_W = 16
const LEGEND_H = HALF.length
/** Код значка в ответе службы. */
export const LEGEND = 'badge-legend'

const rects = HALF.flatMap((row, y) =>
  [...row, ...[...row].reverse()].flatMap((c, x) => (TONE[c] ? [{ x, y, fill: TONE[c]! }] : [])),
)

/** `size` — ширина; чтобы точки были ровными, бери кратную шестнадцати. */
export function LegendBadge({ size, title }: { size: number; title?: string }) {
  return (
    <svg className="legend-badge" width={size} height={(size * LEGEND_H) / LEGEND_W} viewBox={`0 0 ${LEGEND_W} ${LEGEND_H}`} shapeRendering="crispEdges" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      {rects.map((r) => (
        <rect key={r.x + '.' + r.y} x={r.x} y={r.y} width={1} height={1} fill={r.fill} />
      ))}
    </svg>
  )
}
