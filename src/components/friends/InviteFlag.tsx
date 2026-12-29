import type { CSSProperties } from 'react'
import { Head } from '../Head'
import { useT } from '../../i18n'
import type { InviteFriend, InviteTier } from '../../lib/referrals'

/** Картинка знамени (pic-*.png, рядом с ней flag-*.png — текстура для 3D) 160×272, полотно на ней — 128×176 от точки 16, 48. Всё ниже в этих точках. */
const CLOTH = { x: 16, y: 48, w: 128, h: 176 }

/** Лица по числу друзей: сколько в ряд, сторона и промежуток. Стороны кратны восьми, чтобы лицо 8×8 не мылилось. */
const GRIDS = [
  { upTo: 1, cols: 1, face: 80, gap: 0 },
  { upTo: 3, cols: 2, face: 48, gap: 8 },
  { upTo: 5, cols: 2, face: 48, gap: 6 },
  { upTo: 10, cols: 3, face: 32, gap: 6 },
  { upTo: 25, cols: 5, face: 16, gap: 8 },
  { upTo: Infinity, cols: 7, face: 16, gap: 0 },
]

export interface Spot {
  x: number
  y: number
  side: number
}

/** Места лиц: ряды и неполный последний ряд — по центру полотна. */
export function flagSpots(n: number): Spot[] {
  const { cols, face, gap } = GRIDS.find((g) => n <= g.upTo)!
  const rows = Math.ceil(n / cols)
  const span = (k: number) => k * face + (k - 1) * gap
  const top = CLOTH.y + (CLOTH.h - span(rows)) / 2
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / cols)
    const inRow = Math.min(cols, n - row * cols)
    return { x: CLOTH.x + (CLOTH.w - span(inRow)) / 2 + (i % cols) * (face + gap), y: top + row * (face + gap), side: face }
  })
}

/** Знамя ступени: на полотне приведённые друзья. Доиграл час — цветной, ещё играет — тусклый, пустое место ждёт. */
export function InviteFlag({ tier, came }: { tier: InviteTier; came: readonly InviteFriend[] }) {
  const t = useT()
  return (
    <span className="ib-flag" role="img" aria-label={t('{n} из {max}', { n: Math.min(came.length, tier.friends), max: tier.friends })} data-private>
      <img src={'/invite/pic-' + tier.banner + '.png'} alt="" draggable={false} />
      {flagSpots(tier.friends).map((s, i) => {
        const f = came[i]
        return (
          <i key={i} className={f ? f.status : ''} style={{ '--x': s.x, '--y': s.y, '--s': s.side } as CSSProperties}>
            {f ? <Head nick={f.nickname || undefined} size={s.side} /> : null}
          </i>
        )
      })}
    </span>
  )
}
