import data from './px3d-plan-icons.json'

/**
 * Объёмные пиксельные значки подбора тарифа — те же рисунки, что на сайте (millida-web
 * `px3d-plan-icons.json`): молния, глобус, сундук, меч, стойка серверов, друзья, кирка, телефон с геймпадом.
 * Формат `{ имя: { rows, pal } }`: одна буква — одна клетка, края резкие.
 */
type Art = { rows: string[]; pal: Record<string, string> }
const ART = data as unknown as Record<string, Art>
export type PlanIconName = 'smooth' | 'world' | 'modpack' | 'plugins' | 'network' | 'geyser' | 'players' | 'pickaxe'

const cache = new Map<string, { w: number; h: number; paths: { fill: string; d: string }[] }>()

function compile(name: PlanIconName) {
  const hit = cache.get(name)
  if (hit) return hit
  const { rows, pal } = ART[name]!
  const by = new Map<string, string[]>()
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
      const list = by.get(fill) ?? []
      list.push(`M${x} ${y}h${e - x}v1h${x - e}z`)
      by.set(fill, list)
      x = e
    }
  })
  const out = { w: rows[0]!.length, h: rows.length, paths: [...by].map(([fill, d]) => ({ fill, d: d.join('') })) }
  cache.set(name, out)
  return out
}

export function PlanIcon({ name, size = 20 }: { name: PlanIconName; size?: number }) {
  const { w, h, paths } = compile(name)
  const side = Math.max(w, h)
  return (
    <svg width={size} height={size} viewBox={`${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`} shapeRendering="crispEdges" aria-hidden focusable="false" style={{ flexShrink: 0 }}>
      {paths.map((p) => (
        <path key={p.fill} d={p.d} fill={p.fill} />
      ))}
    </svg>
  )
}
