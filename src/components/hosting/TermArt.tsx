import data from './term-art.json'

type Art = { rows: string[]; pal: Record<string, string> }
type Burst = { color: string; cells: number[][] }
const ART = data as unknown as { month: Art; year: Art; fireworks: Burst[] }

function cells({ rows, pal }: Art) {
  const out: { x: number; y: number; w: number; fill: string }[] = []
  rows.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      const fill = pal[row[x]!]
      if (!fill) {
        x++
        continue
      }
      let e = x + 1
      while (e < row.length && row[e] === row[x]) e++
      out.push({ x, y, w: e - x, fill })
      x = e
    }
  })
  return out
}

/** Иконки срока, как на сайте (millida-web `hosting-term-art`): месяц — один человечек, год — компания с салютом. */
export function TermArt({ kind }: { kind: 'month' | 'year' }) {
  const art = ART[kind]
  const w = art.rows[0]!.length
  const h = art.rows.length
  return (
    <svg viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges" aria-hidden focusable="false" className="pf-term-art">
      {kind === 'year'
        ? ART.fireworks.map((b, i) => (
            <g key={i} className={`pf-term-fw is-${i}`} fill={b.color}>
              {b.cells.map(([x, y]) => (
                <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} />
              ))}
            </g>
          ))
        : null}
      {cells(art).map((c) => (
        <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={c.w} height={1} fill={c.fill} />
      ))}
    </svg>
  )
}
