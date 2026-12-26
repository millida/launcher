import { useEscClose } from '../ModalX'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { Icon } from '../Icon'
import { PxIcon } from '../PxIcon'
import { Ruby } from '../Ruby'
import { PlusMark } from '../premium/PlusMark'
import type { DailyLadder, LadderStep, Reward } from '../../lib/rubies'
import { intlTag, useT } from '../../i18n'
import { plusPrice, useMoney } from '../../lib/useMoney'
import { SeasonScene, useFlights } from './SeasonPass'
import { useRail } from './useRail'
import { RewardArt, rarityTone, rewardTitle } from './rewards'
import { daysWord, timerText, type Row } from './track'
import { burnSeen, daysTo, goalOf, lostRewards, markBurnSeen, nextStep, stepValue } from './streak'
import '../../styles/pixel/pass.css'
import '../../styles/pixel/streak.css'

/**
 * Новогодний календарь v3 (01.12.2026): огонёк — дни декабря подряд, награды стоят на 10 вехах огонька,
 * 21-й огонёк — «Крылья ангела» всем. Пропуск сжигает огонёк; вернуть его можно раз за сезон — за рубины
 * или бесплатно с PLUS. Diamond открывает весь календарь сразу. Всё, что на экране, — из `ladder` ответа службы.
 */

const num = (n: number) => n.toLocaleString(intlTag())

const nameOf = (list: readonly Reward[]) =>
  list.map((r) => (r.kind === 'ITEM' ? r.item?.name ?? '' : rewardTitle(r))).filter(Boolean).join(' + ')

/** Огонёк рядом с текстом: иконка отдельным элементом, не символ в строке. */
const Flame = ({ off }: { off?: boolean }) => (
  <span className={'sp-ic' + (off ? ' off' : '')} aria-hidden="true">
    <Icon id="i-flame" />
  </span>
)

/** Цена награды зачёркнута, рядом — что она стоит игроку. */
function Price({ list, row, own }: { list: readonly Reward[]; row: Row; own: boolean }) {
  const t = useT()
  const { value, estimated } = stepValue(list)
  if (!value) return null
  return (
    <span className="sp-price">
      <s aria-label={estimated ? t('Оценка: {n} рубинов', { n: num(value) }) : t('{n} рубинов', { n: num(value) })}>
        {estimated ? <i aria-hidden="true">≈</i> : null}
        <Ruby size={12} />
        {num(value)}
      </s>
      <b>{row === 'plus' && !own ? t('С PLUS') : t('Бесплатно')}</b>
    </span>
  )
}

function Art({ list, size }: { list: readonly Reward[]; size: number }) {
  const many = list.length > 1
  return (
    <span className={'sp-art' + (many ? ' many' : '')} style={list[0] ? ({ '--ra-tone': rarityTone(list[0]) } as CSSProperties) : undefined}>
      {list.map((r, i) => (
        <RewardArt key={i} reward={r} size={many ? Math.round(size * 0.72) : size} />
      ))}
    </span>
  )
}

function StepCard({
  step,
  row,
  ladder,
  own,
  busy,
  onClaim,
  onPlus,
}: {
  step: LadderStep
  row: Row
  ladder: DailyLadder
  own: boolean
  busy: boolean
  onClaim: (el: HTMLElement) => void
  onPlus: () => void
}) {
  const t = useT()
  const list = row === 'free' ? step.free : step.plus
  const state = row === 'free' ? step.freeState : step.plusState
  const reached = ladder.diamond || ladder.best >= step.at
  const shut = !reached && state !== 'missed' && state !== 'claimed'
  const name = nameOf(list)
  const fin = step.at === ladder.final
  const cls = 'sp-card ' + row + ' ' + state + (shut ? ' shut' : '') + (fin ? ' fin' : '')
  const tag =
    state === 'ready' ? (
      <b className="sp-take">{t('Забрать')}</b>
    ) : state === 'claimed' ? (
      <span className="sp-tag got">
        <Icon id="i-check" />
        {t('Получено')}
      </span>
    ) : state === 'missed' ? (
      <span className="sp-tag lost">
        <Flame off />
        {t('Потеряно')}
      </span>
    ) : shut ? (
      <span className="sp-tag need">
        <Flame />
        {t('Нужно {n} подряд', { n: step.at })}
      </span>
    ) : (
      <span className="sp-tag plus">
        <Icon id="i-crown" />
        {t('Открыть PLUS')}
      </span>
    )
  const inner = (
    <>
      <span className="sp-art-box">
        <Art list={list} size={row === 'plus' ? (list.length > 1 ? 66 : 84) : 56} />
        {shut ? (
          <span className="sp-lock" aria-hidden="true">
            <Icon id="i-lock" />
          </span>
        ) : null}
        {state === 'claimed' ? (
          <span className="sp-got" aria-hidden="true">
            <Icon id="i-check" />
          </span>
        ) : null}
      </span>
      <span className="sp-name">{name}</span>
      <Price list={list} row={row} own={own} />
      {tag}
    </>
  )
  const label = (row === 'plus' ? 'PLUS · ' : '') + t('Огонёк {n}', { n: step.at }) + ': ' + name
  if (state === 'ready' || state === 'locked') {
    return (
      <button
        type="button"
        className={cls}
        disabled={busy && state === 'ready'}
        aria-label={state === 'ready' ? t('Забрать — {what}', { what: label }) : t('Только с PLUS — {what}', { what: label })}
        data-track={state === 'ready' ? 'nyfire_claim' : 'nyfire_locked'}
        data-id={row + ':' + step.at}
        onClick={(e) => (state === 'ready' ? onClaim(e.currentTarget) : onPlus())}
      >
        {inner}
      </button>
    )
  }
  return (
    <span className={cls} aria-label={label} data-id={row + ':' + step.at}>
      {inner}
    </span>
  )
}

/** Цена «вернуть огонёк»: рубин и число отдельными элементами. */
const Cost = ({ n }: { n: number }) => (
  <span className="sp-cost">
    <Ruby size={16} />
    {num(n)}
  </span>
)

/** «Огонёк погас — серия с нуля»: что сгорело и как вернуть (за рубины или бесплатно с PLUS). */
function FireOut({
  ladder,
  own,
  busy,
  onRestore,
  onPlus,
  onClose,
}: {
  ladder: DailyLadder
  own: boolean
  busy: boolean
  onRestore: () => void
  onPlus: () => void
  onClose: () => void
}) {
  const t = useT()
  useEscClose(onClose)
  const burn = ladder.burn!
  const lost = lostRewards(ladder, own)
  const sum = lost.reduce((n, l) => n + stepValue([l.reward]).value, 0)
  const restore = ladder.restore
  return (
    <div className="sp-out" role="dialog" aria-modal="true" aria-label={t('Огонёк погас')}>
      <div className="sp-out-box">
        <span className="sp-out-flame" aria-hidden="true">
          <Icon id="i-flame" />
        </span>
        <h3>{t('Огонёк погас')}</h3>
        <p className="sp-out-sub">{t('Серия с нуля · было {n} подряд', { n: burn.lost })}</p>
        {lost.length ? (
          <div className="sp-out-lost">
            <span className="sp-out-head">
              <b>{t('Потеряно')}</b>
              {sum ? (
                <s>
                  <Ruby size={12} />
                  {num(sum)}
                </s>
              ) : null}
            </span>
            <div className="sp-out-items">
              {lost.map((l, i) => (
                <span key={i} className="sp-out-item">
                  <RewardArt reward={l.reward} size={52} />
                  <small>
                    <Flame off />
                    {l.at}
                  </small>
                </span>
              ))}
            </div>
          </div>
        ) : null}
        {restore ? (
          <p className="sp-out-how">
            <span>{t('Восстановить:')}</span>
            <Cost n={restore.price} />
            <i aria-hidden="true">·</i>
            <span>{t('или бесплатно с PLUS')}</span>
          </p>
        ) : null}
        <div className="sp-out-act">
          {restore && restore.cost === 0 ? (
            <button className="btn lg primary" disabled={busy} data-track="nyfire_restore_plus" onClick={onRestore}>
              <Icon id="i-flame" />
              {t('Восстановить бесплатно')}
            </button>
          ) : restore ? (
            <>
              <button className="btn lg primary sp-restore-btn" disabled={busy} data-track="nyfire_restore" onClick={onRestore}>
                <Icon id="i-flame" />
                {t('Восстановить')}
                <Cost n={restore.cost} />
              </button>
              <button className="bp-plus sp-out-plus" data-track="nyfire_restore_plus_offer" onClick={onPlus}>
                <Icon id="i-crown" />
                <span>{t('Бесплатно с PLUS')}</span>
              </button>
            </>
          ) : null}
          <button className="btn md secondary" data-track="nyfire_out_close" onClick={onClose}>
            {restore ? t('Начать заново') : t('Понятно')}
          </button>
        </div>
      </div>
    </div>
  )
}

export function StreakPass({
  ladder,
  own,
  left,
  busy,
  restoring,
  focus,
  price,
  compact,
  onClaim,
  onClaimAll,
  onRestore,
  onPlus,
  onDiamond,
  onClose,
  below,
}: {
  ladder: DailyLadder
  own: boolean
  /** Мс до следующих суток по Москве. */
  left: number
  busy: boolean
  restoring: boolean
  focus: unknown
  /** Цена PLUS в копейках (0 — не показывать). */
  price: number
  compact?: boolean
  onClaim: (day: number, row: Row) => void
  onClaimAll: () => void
  onRestore: () => void
  onPlus: () => void
  onDiamond: () => void
  onClose?: () => void
  below?: ReactNode
}) {
  const t = useT()
  useMoney()
  const { ref, edge, page } = useRail(focus, 3 * 156, '.sp-col.focus')
  const { launch, layer } = useFlights()
  const [closed, setClosed] = useState<string | null>(null)
  const outSeen = ladder.burn ? closed === ladder.burn.from || burnSeen(ladder.burn.from) : true
  const ready = ladder.steps.flatMap((s) => [
    ...(s.freeState === 'ready' ? [{ day: s.at, row: 'free' as Row }] : []),
    ...(s.plusState === 'ready' ? [{ day: s.at, row: 'plus' as Row }] : []),
  ])
  const goal = goalOf(ladder)
  const next = nextStep(ladder)
  const focusAt = (ladder.steps.find((s) => s.freeState === 'ready' || s.plusState === 'ready') ?? next)?.at
  const showOut = !!ladder.burn && !outSeen && !ladder.diamond
  const diamondPrice = plusPrice('DIAMOND')
  const closeOut = () => {
    if (!ladder.burn) return
    markBurnSeen(ladder.burn.from)
    setClosed(ladder.burn.from)
  }

  const claimCell = (day: number, row: Row, el: HTMLElement) => {
    if (busy) return
    const step = ladder.steps.find((s) => s.at === day)
    const reward = step ? (row === 'free' ? step.free : step.plus)[0] : undefined
    if (reward) launch([{ el, reward }])
    onClaim(day, row)
  }
  const claimAll = () => {
    if (busy || !ready.length) return
    const root = ref.current
    launch(
      ready.flatMap(({ day, row }) => {
        const step = ladder.steps.find((s) => s.at === day)
        const reward = step ? (row === 'free' ? step.free : step.plus)[0] : undefined
        const el = root?.querySelector<HTMLElement>('[data-id="' + row + ':' + day + '"]') ?? null
        return reward ? [{ el, reward }] : []
      }),
    )
    onClaimAll()
  }

  const goalText =
    goal.kind === 'got'
      ? t('крылья твои')
      : goal.kind === 'ready' || (goal.kind === 'ahead' && !goal.days)
        ? t('крылья ждут')
        : goal.kind === 'lost'
          ? t('крылья потеряны')
          : t('до крыльев {days}', { days: daysWord(goal.days) })

  return (
    <div className={'bp newyear sp' + (compact ? ' compact' : '') + (own ? ' own' : '')}>
      <div className="bp-stage">
        <SeasonScene newyear />
        <div className="sp-main">
          <header className="sp-head">
            <div className="sp-fire" aria-label={t('Огонёк: {n} подряд', { n: ladder.fire })}>
              <span className={'sp-flame' + (ladder.fire ? '' : ' out')} aria-hidden="true">
                <Icon id="i-flame" />
              </span>
              <b className="sp-fire-n">{ladder.fire}</b>
              <span className="sp-fire-t">
                <b>{t('подряд')}</b>
                <i aria-hidden="true">·</i>
                <span className={'sp-goal ' + goal.kind}>{goalText}</span>
              </span>
            </div>
            <div className="sp-sub">
            <ul className="sp-legend">
              <li className="got">
                <Icon id="i-check" />
                {t('Получено')}
              </li>
              <li className="wait">
                <PxIcon name="gift" size={18} />
                {t('Ждёт тебя')}
              </li>
              <li className="shut">
                <Icon id="i-lock" />
                {t('Закрыто')}
              </li>
              <li className="lost">
                <Flame off />
                {t('Потеряно')}
              </li>
            </ul>
            {ladder.restore && !ladder.burn && !ladder.diamond ? (
              <button className="sp-late" disabled={busy} data-track="nyfire_restore_late" onClick={onRestore}>
                <Flame />
                <span>{t('Пропущено дней: {n}', { n: ladder.restore.missed })}</span>
                {ladder.restore.cost ? <Cost n={ladder.restore.cost} /> : <b>{t('Бесплатно')}</b>}
              </button>
            ) : null}
            </div>
            <div className="sp-cta">
              {ready.length ? (
                <button className="btn lg primary sp-claim" disabled={busy} data-track="nyfire_claim_all" onClick={claimAll}>
                  <PxIcon name="gift" size={24} />
                  {t('Забрать')}
                  {ready.length > 1 ? <b className="bp-count">{ready.length}</b> : null}
                </button>
              ) : ladder.daysLeft > 1 && !ladder.diamond ? (
                <b className="bp-timer" aria-label={t('Следующий огонёк через {time}', { time: timerText(left) })}>
                  <Icon id="i-flame" />
                  {timerText(left)}
                </b>
              ) : null}
              {!own ? (
                <button className="bp-plus" data-track="plus_subscribe" onClick={onPlus}>
                  <Icon id="i-crown" />
                  <span>{t('Открыть PLUS')}</span>
                  {price && plusPrice('PLUS') ? <small>{t('{price}/мес', { price: plusPrice('PLUS') ?? '' })}</small> : null}
                </button>
              ) : null}
            </div>
            {onClose ? (
              <button className="icon-btn bp-x" aria-label={t('Закрыть')} data-track="close" onClick={onClose}>
                <Icon id="i-x" />
              </button>
            ) : null}
          </header>

          {ladder.diamond ? (
            <div className="sp-diamond on">
              <PxIcon name="gem" size={24} />
              <b>{t('Diamond: весь календарь твой')}</b>
            </div>
          ) : (
            <div className="sp-diamond">
              <PxIcon name="gem" size={24} />
              <b>{t('Diamond — всё сразу')}</b>
              <span className="sp-diamond-sub">{t('Все вехи обеих строк, без огонька')}</span>
              <button className="sp-diamond-btn" data-track="nyfire_diamond" onClick={onDiamond}>
                {t('Открыть Diamond')}
                {diamondPrice ? <small>{t('{price}/мес', { price: diamondPrice })}</small> : null}
              </button>
            </div>
          )}

          <div className="sp-rail">
            <div className="sp-rows" aria-hidden="true">
              <span className="free">
                <PxIcon name="gift" size={24} />
              </span>
              <span className="plus">
                <PlusMark height={18} />
              </span>
            </div>
            <div className="sp-view">
              <div className="sp-scroll" ref={ref}>
                <div className="sp-track">
                  {ladder.steps.map((s) => {
                    const reached = ladder.diamond || ladder.best >= s.at
                    const lost = s.freeState === 'missed'
                    const now = ladder.litToday && ladder.fire === s.at
                    const isNext = !!next && next.at === s.at
                    const wait = daysTo(ladder, s.at)
                    return (
                      <div
                        key={s.at}
                        className={'sp-col' + (s.at === focusAt ? ' focus' : '') + (s.at === ladder.final ? ' fin' : '') + (isNext ? ' next' : '')}
                      >
                        {isNext ? (
                          <span className="sp-flag">
                            <b>{t('Следующая')}</b>
                            <i aria-hidden="true">·</i>
                            {wait ? t('через {n} дн.', { n: wait }) : t('Сегодня')}
                          </span>
                        ) : s.at === ladder.final && s.freeState !== 'claimed' ? (
                          <span className="sp-flag fin">
                            <b>{t('Финал')}</b>
                          </span>
                        ) : null}
                        <StepCard step={s} row="free" ladder={ladder} own={own} busy={busy} onClaim={(el) => claimCell(s.at, 'free', el)} onPlus={onPlus} />
                        <span className={'sp-node' + (reached ? ' on' : '') + (lost ? ' lost' : '') + (now ? ' now' : '')}>
                          <Icon id="i-flame" />
                          <b>{s.at}</b>
                          {!ladder.diamond ? (
                            <span className="sp-in-diamond" aria-label={t('Есть в Diamond')}>
                              <PxIcon name="gem" size={12} />
                            </span>
                          ) : null}
                          {now ? <small>{t('Сегодня')}</small> : null}
                        </span>
                        <StepCard step={s} row="plus" ladder={ladder} own={own} busy={busy} onClaim={(el) => claimCell(s.at, 'plus', el)} onPlus={onPlus} />
                      </div>
                    )
                  })}
                </div>
              </div>
              <button type="button" className="bp-arrow l" aria-label={t('Раньше')} disabled={!edge.l} onClick={() => page(-1)}>
                <Icon id="i-chev-l" />
              </button>
              <button type="button" className="bp-arrow r" aria-label={t('Дальше')} disabled={!edge.r} onClick={() => page(1)}>
                <Icon id="i-chev-r" />
              </button>
            </div>
          </div>
        </div>
        {showOut ? <FireOut ladder={ladder} own={own} busy={busy || restoring} onRestore={onRestore} onPlus={onPlus} onClose={closeOut} /> : null}
      </div>
      {below}
      {layer}
    </div>
  )
}
