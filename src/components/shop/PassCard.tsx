import { useMemo } from 'react'
import { useDaily } from '../../state/daily'
import { usePlus } from '../../state/plus'
import { isNewYear, passCols, readyCells, seasonDays, seasonOf } from '../daily/track'
import { byWorth, prizeName } from '../daily/bonusReward'
import { PrizeArt, prizeCount } from '../daily/PrizeArt'
import type { Reward } from '../../lib/rubies'
import { intlTag, useT } from '../../i18n'
import '../../styles/pixel/pass-card.css'

/** Столько дней вперёд помещается в самом широком окне; в узком лишние прячет pass-card.css. */
const AHEAD = 8
/** Столько плиток видно и в самом узком окне. */
const LEAST = 4

/** Пропуск в ленте магазина — свой блок во всю ширину под PLUS и DIAMOND (владелец 26.12.2026): день, ближайшие награды и вход в полное окно. Открывает его только нажатие. */
export function PassCard({ extra }: { /** Звезда недели или задание сборки, которые можно забрать. */ extra: { busy: boolean; onClaim: () => void } | null }) {
  const t = useT()
  const status = useDaily((s) => s.status)
  const plus = usePlus((s) => s.active)
  const cols = useMemo(() => passCols(status, !!status?.plus || plus), [status, plus])
  if (!status || !cols.length) return null
  const season = seasonOf(status)
  const days = seasonDays(status)
  const ready = readyCells(cols).length
  const ends = new Date(season.endsAt)
  // В новогоднем календаре приз не каждый день: пустые клетки не показываем. Впереди осталось мало — рядом стоят прошлые.
  const prizes = cols.flatMap((c) => {
    const r = [...c.free, ...c.plus].filter((x): x is Reward => x.kind !== 'MYSTERY').sort(byWorth)[0]
    if (!r) return []
    const now = c.freeState === 'ready' || c.plusState === 'ready'
    return [{ n: c.n, r, s: now ? 'now' : c.n <= season.day ? 'past' : undefined }]
  })
  const ahead = prizes.filter((p) => p.s !== 'past').length
  const next = prizes.slice(Math.max(0, prizes.length - Math.max(ahead, LEAST))).slice(0, AHEAD)
  const open = () => useDaily.getState().setModal(true)
  return (
    <section id="shop-pass" className="sv-sec" data-section="pass">
      <div className="pcd" onClick={(e) => !(e.target as Element).closest('button') && open()}>
        <span className="mk-px-ring" aria-hidden="true" />
        <span className="pcd-side">
          <span className="pcd-h">
            <b>{isNewYear(status) ? t('Новогодний календарь') : t('Батл-пас')}</b>
            {Number.isFinite(ends.getTime()) ? <small>{t('до {date}', { date: ends.toLocaleDateString(intlTag(), { day: 'numeric', month: 'long' }) })}</small> : null}
          </span>
          <span className="pcd-day">
            <b>
              {season.day}
              <i>/{days}</i>
            </b>
            <span className="pcd-bar" style={{ ['--k' as string]: Math.min(1, season.day / days) }} aria-hidden="true" />
          </span>
        </span>
        <ul className="pcd-next">
          {next.map((c) => (
            <li key={c.n} title={prizeName(c.r)} data-s={c.s}>
              <span><PrizeArt reward={c.r} size={52} /></span>
              {c.r.kind !== 'FRAGMENTS' && prizeCount(c.r) ? <b>{prizeCount(c.r)}</b> : null}
              <small>{t('День {n}', { n: c.n })}</small>
              <span className="mk-px-ring" aria-hidden="true" />
            </li>
          ))}
        </ul>
        {extra && !ready ? (
          <button type="button" className="btn primary pcd-go" disabled={extra.busy} data-track="pass_card_claim" onClick={extra.onClaim}>
            {t('Забрать')}
          </button>
        ) : (
          <button type="button" className="btn primary pcd-go" data-track="pass_card_open" onClick={open}>
            {t('Открыть')}
          </button>
        )}
      </div>
    </section>
  )
}
