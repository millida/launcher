import { useDaily } from '../../state/daily'
import { memo, useCallback, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../Icon'
import { PxIcon } from '../PxIcon'
import { PlusMark } from '../premium/PlusMark'
import { seasonEnd } from '../../lib/festive'
import { useCountdown } from './useCountdown'
import { eventLeft, milestonesOf, TRACK_DAYS, timerText, type CellState, type PassCol, type Row, type TrackReward } from './track'
import { useRail } from './useRail'
import { fragmentCount, rarityTone, rewardLabel, rewardRarity, rewardTitle, RewardArt } from './rewards'
import type { Rarity } from '../../lib/rubies'
import { PassPrize } from './PassPrize'
import '../../styles/pixel/pass.css'
import { intlTag, useT } from '../../i18n'
import { Ruby } from '../Ruby'
import type { DailyPass } from '../../lib/rubies'
import { liteOn as liteNow } from '../../lib/liteMode'

/**
 * Пропуск сезона v4 (06.10.2026, «как в Brawl Stars и на Majestic»):
 * герой сезона со шкалой дней, под ним лента крупных карточек —
 * сверху бесплатная награда, по центру номер дня на линии прогресса, снизу
 * PLUS (золото, у закрытых — корона-замок). Сегодняшний столбец светится,
 * забранное — с галочкой. Забор: награда летит в баланс, дальше общий миг.
 * Данные и запросы — прежние (`useDaily`), компонент только рисует.
 */

type Fly = { id: number; reward: TrackReward; x: number; y: number; dx: number; dy: number; delay: number }

/** Куда летит награда: рубины — в баланс, сундуки — в «Мои сундуки». */
function flyTarget(r: TrackReward): DOMRect | null {
  const sel = r.kind === 'CHEST' ? ['.mc-cell', '[data-cur="rubies"]'] : ['[data-cur="rubies"]', '.sh-bal']
  for (const s of sel) {
    const el = document.querySelector<HTMLElement>(s)
    const rect = el?.getBoundingClientRect()
    if (rect && rect.width > 0) return rect
  }
  return null
}

let flyId = 0

/** Полёт наград к балансу: картинка награды по дуге, у цели — вспышка. */
export function useFlights() {
  const [flights, setFlights] = useState<Fly[]>([])
  const launch = (items: { el: HTMLElement | null; reward: TrackReward }[]) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || liteNow()) return
    const next: Fly[] = []
    items.slice(0, 6).forEach(({ el, reward }, i) => {
      const from = el?.querySelector('.ra')?.getBoundingClientRect()
      if (!from) return
      const to = flyTarget(reward)
      const tx = to ? to.left + to.width / 2 : innerWidth - 120
      const ty = to ? to.top + to.height / 2 : 30
      const x = from.left + from.width / 2
      const y = from.top + from.height / 2
      next.push({ id: ++flyId, reward, x, y, dx: tx - x, dy: ty - y, delay: i * 90 })
    })
    if (!next.length) return
    setFlights((f) => [...f, ...next])
    const ids = new Set(next.map((n) => n.id))
    const last = next[next.length - 1].delay
    window.setTimeout(() => {
      document.querySelector('[data-cur="rubies"]')?.classList.add('bp-hit')
      window.setTimeout(() => document.querySelector('[data-cur="rubies"]')?.classList.remove('bp-hit'), 420)
    }, 640 + last)
    window.setTimeout(() => setFlights((f) => f.filter((x) => !ids.has(x.id))), 900 + last)
  }
  const layer = flights.length
    ? createPortal(
        <div className="bp-flights" aria-hidden="true">
          {flights.map((f) => (
            <span
              key={f.id}
              className="bp-fly"
              style={
                {
                  left: f.x + 'px',
                  top: f.y + 'px',
                  '--dx': f.dx + 'px',
                  '--dy': f.dy + 'px',
                  animationDelay: f.delay + 'ms',
                } as CSSProperties
              }
            >
              {f.reward.kind === 'CHEST' ? <PxIcon name="chest" size={48} /> : <RewardArt reward={f.reward} size={52} />}
            </span>
          ))}
        </div>,
        document.body,
      )
    : null
  return { launch, layer }
}

/** Сила свечения клетки: легендарное — золото, эпическое — сильное, редкое — тёплый отсвет. Валюта и фрагменты не светятся. */
type Glow = 'rare' | 'epic' | 'legend'
const GLOW_RANK: Partial<Record<Rarity, Glow>> = { RARE: 'rare', EPIC: 'epic', LEGENDARY: 'legend', MYTHIC: 'legend', RELIC: 'legend' }
const GLOW_ORDER: Glow[] = ['rare', 'epic', 'legend']
function glowOf(list: TrackReward[]): Glow | undefined {
  let best: Glow | undefined
  for (const r of list) {
    if (r.kind === 'RUBIES' || r.kind === 'SHARDS' || r.kind === 'FRAGMENTS') continue
    const g = GLOW_RANK[rewardRarity(r)]
    if (g && (!best || GLOW_ORDER.indexOf(g) > GLOW_ORDER.indexOf(best))) best = g
  }
  return best
}

/** Секундный таймер «через N»: перерисовывает только себя. `reload` — по нулю обновить календарь (раньше это делал родитель). */
function Ticker({ at, reload }: { at: number; reload?: boolean }) {
  const left = useCountdown(at, at > 0, reload ? () => void useDaily.getState().load() : undefined)
  return <>{timerText(left)}</>
}

/** День начала по Москве: там граница суток службы, у игрока может быть ещё вчера. */
export const startDay = (iso: string) => new Date(iso).toLocaleDateString(intlTag(), { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' })

/** Время до конца новогоднего сезона или до начала следующего: тикает только этот узел. */
function EventLeft({ at, on }: { at: number; on: boolean }) {
  return <>{eventLeft(useCountdown(at, on))}</>
}

const Card = memo(function Card({
  col,
  row,
  state,
  soonAt,
  big,
  own,
  fin,
  daysLeft,
  fresh,
  main,
  onClaim,
  onLocked,
}: {
  col: PassCol
  row: Row
  state: CellState
  /** Когда откроется эта клетка (мс): секунды считает сам тег, карточка и пропуск целиком раз в секунду не перерисовываются. */
  soonAt: number | null
  big: boolean
  /** Есть подписка PLUS: тогда пропущенная клетка PLUS сгорела, а не «только для PLUS». */
  own: boolean
  /** Финал новогоднего календаря: 1 — 29-е и 30-е (эпики), 2 — 31-е, «Новогодний салют». */
  fin: 0 | 1 | 2
  /** Дней до этого дня календаря; 0 — сегодня или уже было. */
  daysLeft: number
  /** Обычный сезон: награда крупнее, в новогодней сетке прежняя. */
  fresh: boolean
  /** Последняя клетка сезона: главная награда, со своим именем. */
  main: boolean
  /** Один обработчик на все клетки (день и ряд приходят аргументами): иначе каждая перерисовка пропуска будила все 62 карточки. */
  onClaim: (day: number, row: Row, el: HTMLElement) => void
  onLocked: () => void
}) {
  const t = useT()
  const list = row === 'free' ? col.free : col.plus
  const first = list[0]
  const style = first ? ({ '--ra-tone': rarityTone(first) } as CSSProperties) : undefined
  const many = list.length > 1
  // Финал календаря светится сильнее всех: фиолетовым (29, 30) и золотым (31).
  const glow: Glow | undefined = fin === 2 ? 'legend' : fin === 1 ? 'epic' : glowOf(list)
  // Вещь сезона собирается по фрагментам: у каждой награды клетки свой счёт под картинкой.
  const counted = list.some((r) => fragmentCount(r) !== null)
  const built = list.some((r) => r.kind === 'FRAGMENTS' && r.assembles)
  const exclusive = list.some((r) => r.kind === 'FRAGMENTS' && r.assembles && r.exclusive)
  // Зимний эксклюзив платной строки: подпись, кому он достаётся.
  const only = list.find((r) => r.kind === 'ITEM' && r.only)
  const onlyTier = only && only.kind === 'ITEM' ? only.only : undefined
  const tag = (r: TrackReward) => (state === 'claimed' && r.kind === 'FRAGMENTS' && r.assembles ? t('Собрано!') : rewardLabel(r))
  // PLUS — крупнее и богаче, бесплатная — скромнее (владелец 06.10.2026).
  // Вещь одна в клетке: рендер на всю ширину клетки, слово редкости внутри картинки, подписи под ней нет.
  const solo = !many && !counted && first?.kind === 'ITEM' && !!first.item?.code
  const money = !many && (first?.kind === 'RUBIES' || first?.kind === 'SHARDS')
  const size = solo
    ? row === 'plus' ? (big ? 132 : 120) : big ? 100 : 92
    : money
      ? fresh ? (row === 'plus' ? 168 : 132) : row === 'plus' ? 124 : 104
      : counted
    ? many
      ? 44
      : row === 'plus'
        ? 88
        : exclusive
          ? 36
          : 56
    : (row === 'plus' ? (fresh ? 158 : big ? 116 : 104) : fresh ? 104 : big ? 76 : 68) - (many ? (row === 'plus' ? 56 : 24) : 0)
  const title = list.map(rewardTitle).join(', ') + (exclusive ? '. ' + t('Эксклюзив') : '') + (onlyTier ? '. ' + (onlyTier === 'DIAMOND' ? t('Только Diamond') : t('Только PLUS')) : '')
  const label = list.map(tag).join(' + ')
  // Новогодний календарь: день прошёл, забрать нельзя. Бесплатная клетка и клетка подписчика сгорели (пламя);
  // у игрока без PLUS пропущенная клетка PLUS остаётся «только для PLUS» (корона).
  const burned = state === 'missed' && (row === 'free' || own)
  const cls = 'bp-card ' + row + ' ' + state + (big ? ' ms' : '') + (built ? ' built' : '') + (burned ? ' burned' : '') + (fin ? ' fin' + fin : '') + (solo ? ' solo' : '') + (main && solo ? ' is-prize' : '') + (money ? ' money' : '')
  const inner = (
    <>
      {row === 'plus' && state !== 'claimed' ? <i className={main && solo ? 'bp-rays' : 'bp-shine'} aria-hidden="true" /> : null}
      <span className={'bp-art' + (many ? ' many' : '')}>
        {list.map((r, i) =>
          counted ? (
            <span key={i} className="bp-part">
              <RewardArt reward={r} size={size} cell />
              <small>{tag(r)}</small>
            </span>
          ) : main && solo && r.kind === 'ITEM' ? (
            <PassPrize key={i} reward={r} size={size} />
          ) : (
            <RewardArt key={i} reward={r} size={size} cell />
          ),
        )}
      </span>
      {fin === 2 && row === 'free' ? <span className="bp-excl fin">{t('31 декабря')}</span> : null}
      {fin === 2 && row === 'plus' && daysLeft > 0 ? <span className="bp-excl fin">{t('через {n} дн.', { n: daysLeft })}</span> : null}
      {exclusive ? <span className="bp-excl">{t('Эксклюзив')}</span> : null}
      {onlyTier ? <span className="bp-excl">{onlyTier === 'DIAMOND' ? t('Только Diamond') : t('Только PLUS')}</span> : null}
      {state === 'ready' ? (
        <b className="bp-take">{t('Забрать')}</b>
      ) : soonAt ? (
        <b className="bp-tag soon">
          <Icon id="i-clock" />
          <Ticker at={soonAt} />
        </b>
      ) : counted || (solo && !main) ? null : (
        <b className={'bp-tag' + (many ? ' many' : solo || first?.kind === 'CHEST' || first?.kind === 'FRAGMENTS' ? ' word' : '')}>{label || '—'}</b>
      )}
      {burned ? (
        <span className="bp-mark burn">
          <Icon id="i-flame" />
        </span>
      ) : state === 'locked' || state === 'missed' ? (
        <span className="bp-mark lock">
          <Icon id="i-crown" />
        </span>
      ) : state === 'claimed' ? (
        <span className="bp-mark got">
          <Icon id="i-check" />
        </span>
      ) : null}
    </>
  )
  const day = row === 'plus' ? t('PLUS, день {n}: {title}', { n: col.n, title }) : t('день {n}: {title}', { n: col.n, title })
  const aria = burned ? t('{what}, сгорело', { what: day }) : state === 'missed' ? t('{what}, сейчас не открыть', { what: day }) : day
  const slot = 'bp-slot ' + row + ' ' + state
  const glowAttr = state === 'claimed' ? undefined : glow
  if (state === 'ready' || state === 'locked') {
    return (
      <span className={slot} data-glow={glowAttr}>
        <button
          type="button"
          className={cls} data-slot={solo && first?.kind === 'ITEM' ? first.item?.slot : undefined}
          style={style}
          aria-label={state === 'ready' ? t('Забрать — {what}', { what: aria }) : t('Только с PLUS — {what}', { what: aria })}
          data-track={state === 'ready' ? 'daily_claim_cell' : 'daily_locked_cell'}
          data-kind="pass_cell"
          data-id={row + ':' + col.n}
          onClick={(e) => (state === 'ready' ? onClaim(col.n, row, e.currentTarget) : onLocked())}
        >
          {inner}
        </button>
      </span>
    )
  }
  return (
    <span className={slot} data-glow={glowAttr}>
      <span className={cls} data-slot={solo && first?.kind === 'ITEM' ? first.item?.slot : undefined} style={style} aria-label={aria} title={burned ? t('Сгорело') : state === 'missed' ? t('Сейчас не открыть') : undefined}>
        {inner}
      </span>
    </span>
  )
})

/** Искры над сценой: позиции заданы заранее, чтобы кадр не прыгал между рендерами. */
const EMBERS = Array.from({ length: 18 }, (_, i) => ({
  x: (i * 53 + 7) % 100,
  y: 30 + ((i * 37) % 60),
  d: (i % 6) * 0.7,
  s: 3 + (i % 3),
  t: 5 + (i % 4) * 1.3,
}))

/** Слои сцены: новогодний сезон — зимняя ночь с ёлкой и снегом, остальные — закат. */
const sceneDir = (newyear: boolean) => (newyear ? '/season/newyear/' : '/season/')

/**
 * Сцена сезона: пиксельный закат слоями (scripts/season-art.py) — небо с
 * солнцем и лучами, горы, холмы с замком, передний край; искры поднимаются,
 * слои чуть смещаются за курсором (параллакс через --mx/--my героя).
 */
export function SeasonScene({ newyear }: { newyear: boolean }) {
  const dir = sceneDir(newyear)
  if (!newyear)
    return (
      <span className="bp-scene" aria-hidden="true">
        {['sky', 'clouds', 'peaks', 'hills', 'snow-far', 'near', 'snow-near'].map((n) => (
          <i key={n} className={'bp-w ' + n} />
        ))}
      </span>
    )
  return (
    <span className="bp-scene" aria-hidden="true">
      <img className="bp-l sky" src={dir + 'sky.png'} alt="" draggable={false} />
      <img className="bp-l far" src={dir + 'far.png'} alt="" draggable={false} />
      <img className="bp-l mid" src={dir + 'mid.png'} alt="" draggable={false} />
      <span className="bp-embers">
        {EMBERS.map((e, i) => (
          <i
            key={i}
            style={
              {
                left: e.x + '%',
                top: e.y + '%',
                width: e.s + 'px',
                height: e.s + 'px',
                animationDelay: -e.d + 's',
                animationDuration: e.t + 's',
              } as CSSProperties
            }
          />
        ))}
      </span>
      <img className="bp-l near" src={dir + 'near.png'} alt="" draggable={false} />
    </span>
  )
}

// The offset goes on the scene alone: set on the stage, it restyled every card of the track on each mouse move.
const sceneOf = (e: RPointerEvent<HTMLDivElement>) => e.currentTarget.querySelector<HTMLElement>('.bp-scene')

const parallax = (e: RPointerEvent<HTMLDivElement>) => {
  if (e.pointerType !== 'mouse') return
  const scene = sceneOf(e)
  if (!scene) return
  const r = e.currentTarget.getBoundingClientRect()
  scene.style.setProperty('--mx', ((e.clientX - r.left) / r.width - 0.5).toFixed(3))
  scene.style.setProperty('--my', ((e.clientY - r.top) / r.height - 0.5).toFixed(3))
}
const parallaxOff = (e: RPointerEvent<HTMLDivElement>) => {
  const scene = sceneOf(e)
  scene?.style.setProperty('--mx', '0')
  scene?.style.setProperty('--my', '0')
}

export function SeasonPass({
  cols,
  own,
  nextAt,
  busy,
  focus,
  endsAt,
  streak,
  compact,
  newyear = false,
  extra,
  pass,
  onBuyPass,
  onClaim,
  onClaimAll,
  onPlus,
  below,
  tier = null,
  paidUntil = null,
  onRenew,
  startsAt = null,
}: {
  cols: PassCol[]
  own: boolean
  /** Мс до открытия следующей клетки. */
  nextAt: number
  busy: boolean
  focus: unknown
  endsAt: string | null
  streak: number
  /** Магазин: ниже герой и карточки. */
  compact?: boolean
  /** Новогодний сезон: зимняя сцена и своё название. */
  newyear?: boolean
  /** Забрать есть что-то ещё (неделя, задания), когда клетки пусты. */
  extra?: { busy: boolean; onClaim: () => void } | null
  /** Пропуск сезона из ответа службы: нет поля - кнопки нет. */
  pass?: DailyPass | null
  onBuyPass?: () => void
  onClaim: (day: number, row: Row) => void
  onClaimAll: () => void
  onPlus: () => void
  below?: ReactNode
  /** Купленный уровень: плашка «Ты в PLUS / Diamond» в шапке. */
  tier?: 'PLUS' | 'DIAMOND' | null
  /** Конец оплаченного срока (ISO). */
  paidUntil?: string | null
  /** Продление: тот же путь, что у кнопок PLUS в магазине. */
  onRenew?: () => void
  /** Сезон объявлен, но ещё не начался (ISO): вместо «Забрать» — сколько до начала. */
  startsAt?: string | null
}) {
  const t = useT()
  const { ref, edge, page, ahead } = useRail(focus, 0, '.bp-col.focus')
  const { launch, layer } = useFlights()
  const ready = cols.flatMap((c) => [
    ...(c.freeState === 'ready' ? [{ day: c.n, row: 'free' as Row }] : []),
    ...(c.plusState === 'ready' ? [{ day: c.n, row: 'plus' as Row }] : []),
  ])
  const open = cols.reduce((m, c) => (c.freeState !== 'future' ? c.n : m), 0)
  const nextN = cols.find((c) => c.freeState === 'future')?.n ?? 0
  const focusN =
    (cols.find((c) => c.freeState === 'ready' || c.plusState === 'ready') ?? cols.find((c) => c.n === nextN) ?? cols[cols.length - 1])?.n
  // Главная награда обычного сезона стоит отдельно от ленты: между ними видно, сколько дней впереди (владелец 27.12.2026).
  const main = newyear || cols.length < 2 ? null : cols[cols.length - 1]!
  const lane = main ? cols.slice(0, -1) : cols
  const total = cols.length || TRACK_DAYS
  const marks = milestonesOf(cols)
  // Новогодний календарь: 29, 30 и 31 декабря — финал, крупные клетки.
  const finOf = (n: number): 0 | 1 | 2 => (newyear && cols.length === 31 && n >= 29 ? (n === 31 ? 2 : 1) : 0)
  for (const c of cols) if (finOf(c.n)) marks.add(c.n)
  const can = ready.length > 0 || !!extra
  const end = endsAt ? new Date(endsAt) : null
  const endMs = end && Number.isFinite(end.getTime()) ? end.getTime() : seasonEnd(Date.now())
  const endText = end && Number.isFinite(end.getTime()) ? end.toLocaleDateString(intlTag(), { day: 'numeric', month: 'long' }) : ''

  const claimCell = (day: number, row: Row, el: HTMLElement) => {
    if (busy) return
    const col = cols.find((c) => c.n === day)
    const reward = col ? (row === 'free' ? col.free : col.plus)[0] : undefined
    if (reward) launch([{ el, reward }])
    onClaim(day, row)
  }
  const claimCellRef = useRef(claimCell)
  claimCellRef.current = claimCell
  const claimOne = useCallback((day: number, row: Row, el: HTMLElement) => claimCellRef.current(day, row, el), [])
  const lockedRef = useRef(onPlus)
  lockedRef.current = onPlus
  const lockedOne = useCallback(() => lockedRef.current(), [])
  const claimAll = () => {
    if (busy) return
    if (!ready.length) return extra?.onClaim()
    const root = ref.current
    launch(
      ready.flatMap(({ day, row }) => {
        const col = cols.find((c) => c.n === day)
        const reward = col ? (row === 'free' ? col.free : col.plus)[0] : undefined
        const el = root?.querySelector<HTMLElement>('[data-id="' + row + ':' + day + '"]') ?? null
        return reward ? [{ el, reward }] : []
      }),
    )
    onClaimAll()
  }

  const paidEnd = paidUntil ? new Date(paidUntil) : null
  const paidMs = paidEnd && Number.isFinite(paidEnd.getTime()) ? paidEnd.getTime() - Date.now() : null
  const tierDays = paidMs === null ? null : Math.max(0, Math.ceil(paidMs / 86_400_000))
  const badge = !newyear && own && tier ? tier : null
  const ending = !!badge && tierDays !== null && tierDays <= 3
  const tierName = tier === 'DIAMOND' ? 'Diamond' : 'PLUS'
  const paidText = paidEnd && paidMs !== null ? paidEnd.toLocaleDateString(intlTag(), { day: 'numeric', month: 'long' }) : ''

  const column = (c: PassCol) => {
    const done = c.n <= open
    return (
      <div
        key={c.n}
        className={
          'bp-col' +
          (c.n === Math.min(focusN ?? 1, lane.length) ? ' focus' : '') +
          (c.n === open ? ' today' : '') +
          (done ? ' done' : '') +
          (c.n === open + 1 || c.n === 1 ? ' edge' : '') +
          (marks.has(c.n) ? ' ms' : '')
        }
      >
        <Card
          col={c}
          row="free"
          state={c.freeState}
          soonAt={c.n === nextN && !startsAt ? nextAt : null}
          big={marks.has(c.n)}
          own={own}
          fin={finOf(c.n)}
          daysLeft={Math.max(0, c.n - open)}
          fresh={!newyear}
          main={!newyear && c.n === cols.length}
          onClaim={claimOne}
          onLocked={lockedOne}
        />
        <span className={'bp-node' + (done ? ' done' : '') + (c.n < open ? ' past' : '')}>
          <b className="bp-day">{c.n}</b>
        </span>
        <Card
          col={c}
          row="plus"
          state={c.plusState}
          soonAt={null}
          big={marks.has(c.n)}
          own={own}
          fin={finOf(c.n)}
          daysLeft={Math.max(0, c.n - open)}
          fresh={!newyear}
          main={!newyear && c.n === cols.length}
          onClaim={claimOne}
          onLocked={lockedOne}
        />
      </div>
    )
  }

  return (
    <div className={'bp' + (compact ? ' compact' : '') + (own ? ' own' : '') + (badge ? ' tier-' + badge.toLowerCase() : '') + (newyear ? ' newyear' : ' fresh')}>
      <div className="bp-stage" onPointerMove={parallax} onPointerLeave={parallaxOff}>
        <SeasonScene newyear={newyear} />
        <div className="bp-main">
      <div className="bp-hero">
        <div className="bp-hero-main">
          <span className="bp-kicker">
            {t('Сезон')}
            {startsAt ? <i>{t('С {date}', { date: startDay(startsAt) })}</i> : endText && !badge ? <i>{t('до {date}', { date: endText })}</i> : null}
            {streak > 0 ? (
              <i className="bp-streak">
                <Icon id="i-flame" />
                {streak}
              </i>
            ) : null}
          </span>
          {badge ? (
            <div className={'bp-tier ' + (badge === 'DIAMOND' ? 'diamond' : 'plus') + (ending ? ' ending' : '')}>
              <b className="bp-tier-name">
                <Icon id="i-crown" />
                {t('Ты в {tier}', { tier: tierName })}
              </b>
              {paidText ? (
                <small className="bp-tier-until">{ending && tierDays !== null ? t('Кончается через {n} дн.', { n: tierDays }) : t('до {date}', { date: paidText })}</small>
              ) : null}
            </div>
          ) : null}
          <h2 className="bp-title">{newyear ? t('Новогодний календарь') : t('Батл-пас')}</h2>
          {newyear ? (
            <p className="bp-left">
              <span>{t('До конца события')}</span>
              <b>
                <EventLeft at={endMs} on={newyear} />
              </b>
            </p>
          ) : null}
          <div className="bp-progress" aria-label={t('Открыто дней: {n} из {total}', { n: open, total })}>
            <b className="bp-progress-n">
              {open}
              <small>/{total}</small>
            </b>
            <span className="bp-bar" style={{ ['--n' as string]: total }}>
              {cols.map((c) => (
                <i
                  key={c.n}
                  className={
                    c.freeState === 'claimed'
                      ? 'got'
                      : c.freeState === 'ready'
                        ? 'now'
                        : marks.has(c.n)
                          ? 'ms'
                          : ''
                  }
                />
              ))}
            </span>
          </div>
        </div>
        <div className="bp-hero-cta">
          {can ? (
            <button className="btn lg primary bp-claim" disabled={busy || !!extra?.busy} data-track="daily_claim" onClick={claimAll}>
              <PxIcon name="gift" size={24} />
              {t('Забрать')}
              {ready.length > 1 ? <b className="bp-count">{ready.length}</b> : null}
            </button>
          ) : (
            <b className="bp-timer">
              <Icon id="i-clock" />
              {startsAt ? <EventLeft at={nextAt} on /> : <Ticker at={nextAt} reload />}
            </b>
          )}
          {!own && pass && !pass.owned && onBuyPass ? (
            <button className="bp-plus bp-pass" disabled={busy} data-track="season_pass_buy" onClick={onBuyPass}>
              <Ruby size={24} />
              <span>
                {t('Открыть')} · {pass.price.toLocaleString(intlTag())}
              </span>
            </button>
          ) : null}
          {ending && onRenew ? (
            <button className={'bp-plus bp-renew ' + (badge === 'DIAMOND' ? 'diamond' : '')} data-track="plus_renew" onClick={onRenew}>
              <Icon id="i-crown" />
              <span>{t('Продлить')}</span>
            </button>
          ) : null}
          {own && !badge && pass?.includedInPlus && pass.via !== 'pass' ? <b className="bp-incl">{t('Входит в PLUS')}</b> : null}
          {!own ? (
            <button className="bp-plus" data-track="plus_subscribe" onClick={onPlus}>
              <Icon id="i-crown" />
              <span>{t('Открыть PLUS')}</span>
            </button>
          ) : null}
        </div>
      </div>

      <div className="bp-rail">
        <div className="bp-legend" aria-hidden="true">
          <span className="free">
            <PxIcon name="gift" size={24} />
          </span>
          <span className="plus">
            <PlusMark height={20} />
          </span>
        </div>
        <div className="bp-view">
          <div className="bp-run">
            <div className="bp-scroll" ref={ref}>
              <div className="bp-track">{lane.map(column)}</div>
            </div>
            {main ? (
              <>
                <span className={'bp-gap' + (ahead ? ' skip' : '') + (main.n <= open ? ' done' : '')} aria-hidden="true">
                  <i />
                </span>
                {column(main)}
              </>
            ) : null}
          </div>
          <button type="button" className="bp-arrow l" aria-label={t('Раньше')} disabled={!edge.l} onClick={() => page(-1)}>
            <Icon id="i-chev-l" />
          </button>
          {main ? (
            ahead ? (
              <button type="button" className="bp-arrow bp-more" onClick={() => page(1)}>
                <span aria-hidden="true">
                  <Icon id="i-chev-r" />
                  <Icon id="i-chev-r" />
                  <Icon id="i-chev-r" />
                </span>
                {t('Ещё {n}', { n: ahead })}
              </button>
            ) : null
          ) : (
            <button type="button" className="bp-arrow r" aria-label={t('Дальше')} disabled={!edge.r} onClick={() => page(1)}>
              <Icon id="i-chev-r" />
            </button>
          )}
        </div>
      </div>
        </div>
      </div>
      {below}
      {layer}
    </div>
  )
}
