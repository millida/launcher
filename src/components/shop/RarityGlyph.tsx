import { useMemo } from 'react'
import { RARITY_PALETTE } from '../../lib/rarityPalette'
import type { Rarity } from '../../lib/rubies'

/*
 * Значок ступени: квадрат 8×8 пикселей, нарисованный в коде (svg, crispEdges). Блик слева сверху, тень справа
 * снизу, срезанные углы. Цвета берутся из RARITY_PALETTE; у Реликвии тело тёмное, кромка и искра золотые.
 */
const SHAPE = [
  '.LLLLLL.',
  'LLCCCCCD',
  'LCCCCCCD',
  'LCCCCCCD',
  'LCCCCCCD',
  'LCCCCCCD',
  'LCCCCCDD',
  '.DDDDDD.',
]

const mix = (hex: string, to: string, k: number): string => {
  const a = parseInt(hex.slice(1), 16)
  const b = parseInt(to.slice(1), 16)
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k)
  return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1)
}

/** Один контур на цвет: по прямоугольнику на полоску значок весил десять узлов, а карточек в ленте сотни. */
type Tone = { d: string; fill: string }

function tones(r: Rarity): Tone[] {
  const tone = RARITY_PALETTE[r].tone
  const pal = r === 'RELIC'
    ? { L: tone, D: mix(tone, '#7a4a10', 0.5), C: '#241236' }
    : { L: mix(tone, '#ffffff', 0.5), D: mix(tone, '#000000', 0.38), C: tone }
  const out = new Map<string, string>()
  const put = (x: number, y: number, w: number, fill: string) => out.set(fill, `${out.get(fill) ?? ''}M${x} ${y}h${w}v1h-${w}z`)
  SHAPE.forEach((row, y) => {
    for (let x = 0; x < 8; ) {
      const ch = row[x]!
      if (ch === '.') { x++; continue }
      let w = 1
      while (x + w < 8 && row[x + w] === ch) w++
      put(x, y, w, pal[ch as 'L' | 'D' | 'C'])
      x += w
    }
  })
  // Реликвия: золотая искра в центре. Остальные ступени — гладкий блок.
  const list = [...out].map(([fill, d]) => ({ fill, d }))
  if (r === 'RELIC') list.push({ fill: tone, d: 'M3 3h2v2h-2z' })
  return list
}

export function RarityGlyph({ rarity, size = 16 }: { rarity: Rarity; size?: number }) {
  const list = useMemo(() => tones(rarity), [rarity])
  return (
    <svg className="rl-glyph" width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">
      {list.map((c, i) => (
        <path key={i} d={c.d} fill={c.fill} />
      ))}
    </svg>
  )
}
