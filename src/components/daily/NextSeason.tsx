import { useEffect, useState } from 'react'
import { loadRules, type NextSeason as Next, type RewardItem, type Rules } from '../../lib/rubies'
import { useDaily } from '../../state/daily'
import { PlusMark } from '../premium/PlusMark'
import { PxIcon } from '../PxIcon'
import { Ruby } from '../Ruby'
import { Timer } from '../shop/parts'
import { ChestArt } from './ChestArt'
import { chestCount, nextSeasonOf } from './plusPass'
import { RewardArt } from './rewards'
import { daysWord, isNewYear } from './track'
import { intlTag, t, useT } from '../../i18n'
import '../../styles/pixel/next-season.css'

const TTL_MS = 10 * 60_000
let cache: { at: number; rules: Promise<Rules> } | null = null
const rulesOnce = () => {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    const rules = loadRules()
    cache = { at: Date.now(), rules }
    rules.catch(() => (cache = null))
  }
  return cache.rules
}

const seasonName = (theme?: string) => (theme === 'newyear' ? t('Новогодний адвент') : t('Новый сезон'))
/** День начала по Москве: там граница суток службы, у игрока может быть ещё вчера. */
const startDay = (iso: string) => new Date(iso).toLocaleDateString(intlTag(), { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' })

function RowItems({ items }: { items: RewardItem[] }) {
  // Служба прислала пустой список: вещи ещё скрыты (обкатка у команды) — подарок вместо них, как в договоре.
  if (!items.length)
    return (
      <span className="ns-items">
        <span className="ns-item" title={t('Подарок')}>
          <PxIcon name="gift" size={48} />
        </span>
      </span>
    )
  return (
    <span className="ns-items">
      {items.map((it) => (
        <span key={it.code} className="ns-item" title={it.name}>
          {it.preview ? <RewardArt reward={{ kind: 'ITEM', rarity: it.rarity, item: it }} size={56} /> : <PxIcon name="gift" size={48} />}
        </span>
      ))}
    </span>
  )
}

/** Следующий сезон до его начала: когда, какие вещи и сколько наград. Оформления сезона не включает. */
export default function NextSeason({ active, hold }: { active: boolean; hold?: boolean }) {
  const t = useT()
  const [next, setNext] = useState<Next | null>(null)
  const running = useDaily((s) => isNewYear(s.status))
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!active) return
    let alive = true
    rulesOnce()
      .then(async (r) => {
        const { festiveNow } = await import('../../lib/festive')
        if (alive) setNext(nextSeasonOf(r, festiveNow()))
      })
      .catch(() => undefined)
      .finally(() => alive && setReady(true))
    return () => {
      alive = false
    }
  }, [active])

  // В магазине место держит заглушка, пока правила не пришли: блоки ниже не прыгают.
  if (hold && !ready && !running) return <div className="ns-hold" aria-hidden="true" />
  if (!next || (running && next.theme === 'newyear')) return null
  const started = () => {
    cache = null
    setNext(null)
    void useDaily.getState().load()
  }
  const rows = [
    { id: 'free', label: <b>{t('Бесплатно')}</b>, row: next.free },
    { id: 'plus', label: <PlusMark height={18} />, row: next.plus },
  ]
  return (
    <div className="card ns" data-section="next_season">
      <div className="ns-head">
        <span className="ns-when">{t('С {date}', { date: startDay(next.startsAt) })}</span>
        <b className="ns-title">{seasonName(next.theme)}</b>
        <span className="ns-days">{daysWord(next.cells)}</span>
        <Timer to={next.startsAt} onEnd={started} />
      </div>
      <div className="ns-rows">
        {rows.map(({ id, label, row }) => (
          <div key={id} className={'ns-row is-' + id}>
            <span className="ns-label">{label}</span>
            {row.items ? <RowItems items={row.items} /> : null}
            <span className="ns-sum">
              <span>
                <Ruby size={18} />
                {row.rubies.toLocaleString(intlTag())}
              </span>
              {chestCount(row) ? (
                <span>
                  <ChestArt ready={false} tier="EPIC" size={24} />
                  {chestCount(row)}
                </span>
              ) : null}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
