import { useEffect, useMemo, useState } from 'react'
import { festiveNow } from '../../lib/festive'
import type { NextSeason } from '../../lib/rubies'
import { useDaily } from '../../state/daily'
import { rulesOnce } from './NextSeason'
import { nextSeasonOf } from './plusPass'
import { SeasonPass } from './SeasonPass'
import type { PassCol } from './track'

const none = () => {}

/** Батл-пас следующего сезона до его начала: тот же вид, клетки закрыты, вместо «Забрать» — сколько осталось. Служба клеток не прислала — его нет. */
export function useNextPass(active: boolean): NextSeason | null {
  const [next, setNext] = useState<NextSeason | null>(null)
  useEffect(() => {
    if (!active) return
    let alive = true
    rulesOnce().then(
      (r) => {
        const n = nextSeasonOf(r, festiveNow())
        if (alive) setNext(n?.track ? n : null)
      },
      () => undefined,
    )
    return () => void (alive = false)
  }, [active])
  return active ? next : null
}

export function NextPass({ next, own, onPlus }: { next: NextSeason; own: boolean; onPlus: () => void }) {
  const cols = useMemo<PassCol[]>(
    () => next.track!.map((c, i) => ({ n: i + 1, cycleDay: (i % 7) + 1, cycle: Math.floor(i / 7), forecast: false, free: c.free, plus: c.plus, freeState: 'future', plusState: own ? 'future' : 'locked' })),
    [next, own],
  )
  const at = Date.parse(next.startsAt)
  // Начался — служба уже отдаёт его как текущий.
  useEffect(() => {
    const ms = at - festiveNow()
    if (ms > 86_400_000) return
    const h = window.setTimeout(() => void useDaily.getState().load(), Math.max(0, ms) + 1000)
    return () => window.clearTimeout(h)
  }, [at])
  return <SeasonPass compact cols={cols} own={own} nextAt={at} busy={false} focus={null} endsAt={null} streak={0} startsAt={next.startsAt} onClaim={none} onClaimAll={none} onPlus={onPlus} />
}
