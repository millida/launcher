import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../Icon'
import { useT } from '../../i18n'
import { planTitle } from '../../lib/planTitle'
import { marketFit, meterFor, planTopOf, PLAYER_STEPS, PLAYERS_TOP, type MeterUse, type PlanMode, type PlanTop } from '../../lib/hostingPlanNorms'
import { fromPrice, type PlanView } from '../../lib/hostingPlans'
import { PlanIcon, type PlanIconName } from './PlanIcon'
import '../../styles/pixel/plan-fit.css'

/** Воксельный блок ступени — как на странице тарифов millida.net (`planBlockSrc`). */
const BLOCK: Record<string, number> = { free: 39, 'mc-4': 10, 'mc-8': 9, 'mc-12': 1, 'mc-16': 20, 'mc-24': 32, 'mc-32': 22, 'mc-64': 4 }
export const planBlockSrc = (code: string) => '/hosting-blocks/Block' + (BLOCK[code] || 10) + '.png'
const TOP_ICON: Record<PlanTop, PlanIconName> = { vanilla: 'smooth', mods: 'modpack', community: 'players' }

/** Цена «от»: крупно число, «от» — маленьким серым перед ним (правило владельца 10.12.2026). */
export function FromPrice({ p, big = true }: { p: PlanView; big?: boolean }) {
  const t = useT()
  const { text, from } = fromPrice(p)
  return (
    <span className={'pf-price' + (big ? '' : ' is-small')}>
      {from ? <i>{t('price|от')}</i> : null}
      <b>{text}</b>
      <small>{t('/мес')}</small>
    </span>
  )
}

/** Шкала из пяти кубиков: заполненные яркие, пустые тёмные; 1 из 5 — красная, 2 — жёлтая. */
function Meter({ n }: { n: number }) {
  return (
    <span className="pf-meter" data-lv={n} role="img" aria-label={`${n}/5`}>
      {Array.from({ length: 5 }, (_, i) => (
        <i key={i} data-on={i < n ? 'y' : undefined} />
      ))}
    </span>
  )
}

function Toggle({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  const t = useT()
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="pf-toggle" data-on={on ? 'y' : undefined} onClick={() => onChange(!on)}>
      <span className="pf-toggle-t">{on ? t('Да') : t('Нет')}</span>
      <span className="pf-toggle-k" aria-hidden />
    </button>
  )
}

/**
 * Подбор тарифа как на сайте (millida-web `hosting-plan-fit`, #329): ① сколько вас ② моды ③ телефоны и консоли,
 * ниже лента тарифов со шкалами, подходящий подсвечен и выбран. Нормы — `lib/hostingPlanNorms` (копия сайта).
 * Чисел игроков на карточках нет: их заменяют шкалы и «Подходит вам».
 */
export function PlanFit({
  plans,
  pickedCode,
  onPick,
  players,
  onPlayers,
  mode,
  onMode,
  lockedMode,
  crossplay,
  onCrossplay,
  afterPlayers,
  compact,
  part,
}: {
  plans: PlanView[] | null
  pickedCode: string
  onPick: (code: string) => void
  players: number
  onPlayers: (n: number) => void
  mode: PlanMode
  onMode: (m: PlanMode) => void
  /** Режим задан выбором (сборка — моды): второго вопроса нет. */
  lockedMode?: PlanMode
  crossplay: boolean
  onCrossplay: (on: boolean) => void
  /** Блок сразу под вопросом «Сколько вас?» (мастер комнат ставит сюда название и версию). */
  afterPlayers?: ReactNode
  /** Только «Сколько вас?» и карточки: без вопроса про телефоны. */
  compact?: boolean
  /** Мастер «Новый сервер» показывает вопросы и ленту тарифов на разных шагах. */
  part?: 'questions' | 'plans'
}) {
  const t = useT()
  const strip = useRef<HTMLDivElement | null>(null)
  const [page, setPage] = useState(0)
  const [atEnd, setAtEnd] = useState(false)
  const m = lockedMode ?? mode
  const advised = plans?.length ? marketFit(plans, players, m, crossplay) : null
  const advisedCode = advised?.code ?? ''

  useEffect(() => {
    const box = strip.current
    const card = advisedCode && box?.querySelector<HTMLElement>(`[data-code="${advisedCode}"]`)
    if (!box || !card) return
    box.scrollTo({ left: card.offsetLeft - (box.clientWidth - card.offsetWidth) / 2, behavior: 'smooth' })
  }, [advisedCode, plans])
  useEffect(() => {
    const box = strip.current
    if (!box) return
    const onScroll = () => {
      const first = box.firstElementChild as HTMLElement | null
      setPage(Math.round(box.scrollLeft / (first ? first.offsetWidth + 12 : box.clientWidth)))
      setAtEnd(Math.abs(box.scrollLeft) + box.clientWidth >= box.scrollWidth - 2)
    }
    onScroll()
    box.addEventListener('scroll', onScroll, { passive: true })
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onScroll)
    resize?.observe(box)
    return () => {
      box.removeEventListener('scroll', onScroll)
      resize?.disconnect()
    }
  }, [plans])
  const slide = (dir: 1 | -1) => {
    const box = strip.current
    const first = box?.firstElementChild as HTMLElement | null
    if (box && first) box.scrollBy({ left: dir * (first.offsetWidth + 12), behavior: 'smooth' })
  }
  // Ответ на вопрос сразу выбирает подходящий тариф.
  const repick = (next: { players?: number; mode?: PlanMode; crossplay?: boolean }) => {
    if (!plans?.length) return
    const hit = marketFit(plans, next.players ?? players, lockedMode ?? next.mode ?? mode, next.crossplay ?? crossplay)
    if (hit) onPick(hit.code)
  }

  const idx = Math.max(0, PLAYER_STEPS.findIndex((s) => s >= players))
  const rows: { use: MeterUse; label: string }[] = [
    { use: 'smooth', label: t('Плавность') },
    { use: 'modpack', label: t('Моды') },
    { use: 'world', label: t('Большой мир') },
    { use: 'geyser', label: t('Телефоны') },
  ]

  return (
    <div className={"pf" + (compact ? " pf-three" : "")}>
      {part !== 'plans' ? <ol className="pf-qs">
        <li className="pf-q">
          <span className="pf-num">1</span>
          <PlanIcon name="players" size={28} />
          <span className="pf-q-t">{t('Сколько вас?')}</span>
          <label className="pf-slider">
            <b>{players >= PLAYERS_TOP ? `${PLAYERS_TOP}+` : players}</b>
            <input
              type="range"
              min={0}
              max={PLAYER_STEPS.length - 1}
              step={1}
              value={idx}
              aria-label={t('Сколько вас?')}
              onChange={(e) => {
                const n = PLAYER_STEPS[Number(e.target.value)] ?? PLAYER_STEPS[0]!
                onPlayers(n)
                repick({ players: n })
              }}
              style={{ ['--v' as string]: `${(idx / (PLAYER_STEPS.length - 1)) * 100}%` }}
            />
          </label>
        </li>
        {afterPlayers ? <li className="pf-extra">{afterPlayers}</li> : null}
        {!lockedMode ? (
          <li className="pf-q">
            <span className="pf-num">2</span>
            <PlanIcon name="modpack" size={28} />
            <span className="pf-q-t">{t('Будете играть с модами?')}</span>
            <Toggle
              label={t('Будете играть с модами?')}
              on={mode === 'mods'}
              onChange={(next) => {
                const nm: PlanMode = next ? 'mods' : 'vanilla'
                onMode(nm)
                repick({ mode: nm })
              }}
            />
          </li>
        ) : null}
        {compact ? null : <li className="pf-q">
          <span className="pf-num">{lockedMode ? 2 : 3}</span>
          <PlanIcon name="geyser" size={28} />
          <span className="pf-q-t">{t('Можно заходить с телефонов и консолей?')}</span>
          <Toggle
            label={t('Можно заходить с телефонов и консолей?')}
            on={crossplay}
            onChange={(next) => {
              onCrossplay(next)
              repick({ crossplay: next })
            }}
          />
        </li>}
      </ol> : null}

      {part !== 'questions' ? <>
      <div className="pf-strip">
        <button type="button" className="pf-arrow is-prev" aria-label={t('Назад')} disabled={page <= 0} onClick={() => slide(-1)}>
          <Icon id="i-chev-l" />
        </button>
        <div className="pf-grid" ref={strip} role="radiogroup" aria-label={t('Тариф')}>
          {plans === null
            ? [0, 1, 2].map((i) => <div key={i} className="pf-cell"><div className="plf-card rooms-skel" aria-hidden="true" /></div>)
            : plans.map((p) => {
                const on = p.code === pickedCode
                const hint = advisedCode === p.code
                const top = planTopOf(p.ramMb)
                return (
                  <div key={p.code} className="pf-cell" data-code={p.code}>
                    {hint ? (
                      <span className="pf-hint">
                        <Icon id="i-chev-d" />
                        {t('Подходит вам')}
                      </span>
                    ) : null}
                    <div
                      role="radio"
                      tabIndex={0}
                      aria-checked={on}
                      className="plf-card"
                      data-plan={p.code}
                      data-on={on ? 'y' : undefined}
                      data-hint={hint ? 'y' : undefined}
                      data-track="plan_fit_pick"
                      onClick={() => onPick(p.code)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onPick(p.code)
                        }
                      }}
                    >
                      {top ? (
                        <span className="pf-flag">
                          <PlanIcon name={TOP_ICON[top]} size={14} />
                          {top === 'vanilla' ? t('Для ванили') : top === 'mods' ? t('Для модов') : t('Для сообщества')}
                        </span>
                      ) : null}
                      <span className="pf-head">
                        <img src={planBlockSrc(p.code)} alt="" width={40} height={40} draggable={false} />
                        <span className="pf-ram">{planTitle(p.name, t)}</span>
                        <FromPrice p={p} />
                      </span>
                      <span className="pf-rows">
                        {rows.map((r) => (
                          <span key={r.use} className="pf-row">
                            <PlanIcon name={r.use} size={16} />
                            <span className="pf-row-t">{r.label}</span>
                            <Meter n={meterFor(p.ramMb, r.use, m, crossplay)} />
                          </span>
                        ))}
                      </span>
                      {on ? (
                        <span className="pf-mark" aria-hidden>
                          <Icon id="i-check" />
                        </span>
                      ) : null}
                    </div>
                  </div>
                )
              })}
        </div>
        <button type="button" className="pf-arrow is-next" aria-label={t('Дальше')} disabled={!plans || atEnd} onClick={() => slide(1)}>
          <Icon id="i-chev-r" />
        </button>
      </div>
      {plans?.length ? (
        <div className="pf-dots" aria-hidden>
          {plans.map((p, i) => (
            <i key={p.code} data-on={i === page ? 'y' : undefined} />
          ))}
        </div>
      ) : null}
      </> : null}
    </div>
  )
}
