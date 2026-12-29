import { useMemo } from 'react'
import { PxIcon } from '../PxIcon'
import { useDaily } from '../../state/daily'
import { usePlus } from '../../state/plus'
import { passCols, readyCells, seasonal, seasonDays, seasonOf } from '../daily/track'
import { ladderOf } from '../daily/streak'
import { PassBody } from '../daily/DailyPassModal'
import { NextPass, useNextPass } from '../daily/NextPass'
import { usePlayChests, usePlayChestsLive } from '../../state/playChests'
import { Head } from './parts'
import { questState } from './packQuests'
import type { WeeklyPath } from './weekly'
import type { PackQuest } from '../../lib/rubies'
import { useT } from '../../i18n'
import { passBlock } from '../../lib/openShopAt'
import '../../styles/pixel/fair.css'

/** «Новогодние сундучки» (ТЗ нового года, 7.2): тот же сундук в инеевом цвете, на сугробе. */

/**
 * Задания (ТЗ v3, 06.10.2026): одна большая кнопка-подарок «Забрать» и ряд
 * клеток пропуска значками; закрытые клетки PLUS — замок, клик = окно PLUS.
 * Подарок забирает то, что готово: клетки пропуска, иначе звезду недели,
 * иначе задание сборки.
 */
export function TasksSection({
  on,
  weekly,
  quests,
  busy,
  onWeekly,
  onQuest,
  onPlus,
}: {
  on: boolean
  weekly: WeeklyPath | null
  quests: PackQuest[]
  busy: string
  onWeekly: (at: number) => void
  onQuest: (q: PackQuest) => void
  onPlus: () => void
}) {
  const t = useT()
  const step = weekly?.steps.find((s) => !s.claimed && weekly.stars >= s.at)
  const quest = quests.find((q) => questState(q).kind === 'claim')
  const extra = step
    ? { busy: busy === 'weekly', onClaim: () => onWeekly(step.at) }
    : quest
      ? { busy: busy === 'quest:' + quest.code, onClaim: () => onQuest(quest) }
      : null
  // Декабрь: идёт календарь, и батл-пас января стоит под ним своим блоком (владелец 27.12.2026).
  const calendar = useDaily((s) => !!ladderOf(s.status))
  const plusActive = usePlus((s) => s.active)
  const next = useNextPass(on && calendar)
  return (
    <>
      <section id={calendar ? 'shop-calendar' : 'shop-pass'} className="sv-sec" data-section={calendar ? 'calendar' : 'pass'}>
        <Head title={calendar ? t('Новогодний календарь') : t('Батл-пас')} />
        <div className="card sh-block tk3-card">
          {on ? <PassBody active={on} inline mini onPlus={onPlus} extra={extra} noNext={!!next} /> : <span className="skel sh-skel" style={{ height: '200px' }} />}
        </div>
      </section>
      {next ? (
        <section id="shop-pass" className="sv-sec" data-section="next_pass">
          <Head title={t('Батл-пас')} />
          <div className="card sh-block tk3-card">
            <NextPass next={next} own={plusActive} onPlus={onPlus} />
          </div>
        </section>
      ) : null}
    </>
  )
}

/**
 * «Бонусы» (владелец 06.10.2026, «понятно с одного взгляда»): три слота
 * сундуков за игру на сегодня — «Забери» (светится), «Через 34 мин игры» с
 * полосой, «Забрано ✓»; в шапке «Сундуки за игру · 2 из 3» и когда
 * обновятся. Рядом — подписанные плитки «Подарок дня» и «Пропуск».
 */
export function BonusesSection({ on }: { on: boolean }) {
  const t = useT()
  const view = usePlayChests((s) => s.view)
  const status = useDaily((s) => s.status)
  const dailyBusy = useDaily((s) => s.busy)
  const plusActive = usePlus((s) => s.active)
  usePlayChestsLive(on)
  const own = !!status?.plus || plusActive
  const giftReady = useMemo(() => readyCells(passCols(status, own)).length, [status, own])
  if (!view) return null
  const day = status ? seasonOf(status).day : 0
  // Плитка «Пропуск»: с огоньком — огонёк и путь до финала, иначе день сезона из его настоящей длины (в декабре 31, не 28).
  const ladder = ladderOf(status)
  const days = seasonDays(status)
  const passSub = ladder ? t('Огонёк {n}', { n: ladder.fire }) : days === 28 ? t('День {day} из 28', { day }) : t('День {n}', { n: day }) + ' / ' + days
  const passK = ladder ? Math.min(1, ladder.fire / Math.max(1, ladder.final)) : Math.min(1, day / days)
  return (
    <section id="shop-tasks" className="sv-sec" data-section="tasks">
      <div className="sh-head">
        <h2>{t('Бонусы')}</h2>
      </div>
      <div className="bn">
        <div className="bn-side">
          <button className={'card bn-tile' + (giftReady ? ' is-ready' : '')} disabled={!giftReady || !!dailyBusy} data-track="bonus_gift" onClick={() => void useDaily.getState().claim(seasonal(status) ? 'all' : undefined)}>
            <PxIcon name="gift" size={48} />
            <span className="bn-tile-body">
              <b>{t('Подарок дня')}</b>
              <small>{giftReady ? t('Забери {n}', { n: giftReady }) : t('Завтра новый')}</small>
            </span>
          </button>
          <button className="card bn-tile" data-track="bonus_pass" onClick={() => passBlock()?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
            <PxIcon name="star" size={48} />
            <span className="bn-tile-body">
              <b>{t('Батл-пас')}</b>
              <small>{passSub}</small>
              <span className="bn-bar">
                <i style={{ transform: 'scaleX(' + passK + ')' }} />
              </span>
            </span>
          </button>
        </div>
      </div>
    </section>
  )
}
