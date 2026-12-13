import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../Icon'
import { Ruby } from '../Ruby'
import type { ItemRef, SetColorwayView, SetView } from '../../lib/rubies'
import { payablePrice } from '../../lib/rubies'
import { Dots, PxThumb, THEME_TONE, defaultWay } from './Sets'
import { fitSlots } from './setFit'
import { SetShot, ShopStage } from './ShopStage'
import { warmOutfitShots } from '../../lib/outfitShotLazy'
import { Countdown, Head } from './parts'
import { PriceRiseTag, setPriceRise } from './priceRise'
import { pageRail, railEdges, type RailEdge } from '../daily/railScroll'
import { intlTag, useT } from '../../i18n'

/**
 * Наборы магазина v3 (06.10.2026, «картинка вместо слов»). Набор всегда на
 * самом игроке: живая сцена у героя и у стенда раздела, у карточек ленты —
 * снимок той же фигуры. Карточка = картинка + одна кнопка с ценой; скидка —
 * значок в углу, время — значок часов.
 */

export interface SetActs {
  balance: number
  busy: string
  /** Купить: открывает окно подтверждения. */
  onBuy: (set: SetView, way: SetColorwayView) => void
  /** Весь набор свой — надеть. */
  onWear: (set: SetView, way: SetColorwayView) => void
  /** Подписчик: рядом с ценой зачёркнута цена без скидок. */
  sub?: boolean
  onBuyItem?: (item: ItemRef, price: number) => void
  /** Рядом с лентой стоит фигура игрока (гардероб): нажатие на набор ставит его на неё, окна примерки нет. */
  onTry?: (set: SetView, way: SetColorwayView) => void
}

const items = (way: SetColorwayView, set?: SetView) => (set?.bundle ? fitSlots(way) : way.items.map((x) => x.item))
const full = (way: SetColorwayView) => way.have >= way.items.length
const shownOf = (way: SetColorwayView, off: readonly string[], set?: SetView) => items(way, set).filter((it) => !off.includes(it.code))

type WayItem = SetColorwayView['items'][number]

function ItemToggle({ x, off, last, onToggle }: { x: WayItem; off: boolean; last: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={'sv-ci' + (x.owned ? ' own' : '') + (off ? ' is-off' : '')}
      aria-pressed={!off}
      aria-label={x.item.name}
      title={x.item.name}
      disabled={last}
      data-track="set_item_toggle"
      onClick={onToggle}
    >
      <PxThumb item={x.item} />
    </button>
  )
}

/** Стрелки ленты видны, только когда туда есть что листать. */
export function useRailEdges(rail: React.RefObject<HTMLDivElement | null>, dep: unknown) {
  const [edge, setEdge] = useState<RailEdge>({ l: false, r: false })
  useEffect(() => {
    const el = rail.current
    if (!el) return
    const upd = () => {
      const { l, r } = railEdges(el, 4)
      setEdge((prev) => (prev.l === l && prev.r === r ? prev : { l, r }))
    }
    upd()
    el.addEventListener('scroll', upd, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(upd)
    ro?.observe(el)
    return () => {
      el.removeEventListener('scroll', upd)
      ro?.disconnect()
    }
  }, [rail, dep])
  return edge
}

export function pageShopRail(rail: React.RefObject<HTMLDivElement | null>, dir: 1 | -1) {
  const el = rail.current
  if (el) pageRail(el, dir, el.clientWidth - 120)
}

/** «−40%» в углу картинки. */
export function OffBadge({ pct }: { pct: number }) {
  if (!pct) return null
  return <span className="sv-off">−{pct}%</span>
}

/** Часы + «10ч»: только у «дня». */
export function DayClock({ to, onEnd }: { to: string; onEnd?: () => void }) {
  if (!to) return null
  return (
    <span className="sv-clock">
      <Icon id="i-clock" />
      <b>
        <Countdown to={to} onEnd={onEnd} />
      </b>
    </span>
  )
}

/** Кнопка цены: «◆1 020»; набор свой — «Надеть». */
function PriceBtn({ set, way, acts, size = 'md' }: { set: SetView; way: SetColorwayView; acts: SetActs; size?: 'md' | 'lg' }) {
  const t = useT()
  if (full(way))
    return (
      <button className={'btn ' + size + ' secondary sv-pbtn'} data-track="set_wear" onClick={(e) => (e.stopPropagation(), acts.onWear(set, way))}>
        {t('Надеть')}
      </button>
    )
  // Не весь набор свой, а цена 0: сбой данных службы, не бесплатный набор — продавать нечего.
  if (!payablePrice(way.price))
    return (
      <button className={'btn ' + size + ' secondary sv-pbtn'} disabled data-track="set_noprice">
        {t('Цена уточняется')}
      </button>
    )
  return (
    <button
      className={'btn ' + size + ' primary sv-pbtn'}
      disabled={acts.busy === set.id}
      data-track="set_buy"
      onClick={(e) => (e.stopPropagation(), acts.onBuy(set, way))}
    >
      <Ruby size={size === 'lg' ? 22 : 16} />
      {way.price.toLocaleString(intlTag())}
      {way.fullPrice > way.price ? <s className="sv-was">{way.fullPrice.toLocaleString(intlTag())}</s> : null}
    </button>
  )
}

/** Стенд: живая фигура в наборе, имя, кружки расцветок, кнопка цены. */
function Stand({
  set,
  way,
  onPick,
  refreshAt,
  onEnd,
  on,
  hero,
  acts,
  shown,
}: {
  set: SetView
  way: SetColorwayView
  onPick: (name: string) => void
  refreshAt: string
  onEnd?: () => void
  on: boolean
  hero?: boolean
  acts: SetActs
  shown?: ItemRef[]
}) {
  const t = useT()
  return (
    <div className={'card sv-stand' + (hero ? ' is-hero' : '')} style={{ ['--sh-tone' as string]: THEME_TONE[set.theme] }} data-kind="set" data-id={set.id}>
      <ShopStage on={on} items={shown ?? items(way, set)} />
      <span className="sv-corner">
        {hero && !set.bundle ? <span className="sv-daytag">{t('Набор дня')}</span> : null}
        {!full(way) ? <OffBadge pct={way.discountPct} /> : null}
        {set.ofDay ? <DayClock to={refreshAt} onEnd={onEnd} /> : set.endsAt ? <DayClock to={set.endsAt} onEnd={onEnd} /> : null}
      </span>
      <div className="sv-stand-foot">
        <span className="sv-stand-id">
          <b className="sv-stand-name">{set.title}</b>
          <Dots set={set} way={way} onPick={onPick} size="lg" />
        </span>
        <PriceBtn set={set} way={way} acts={acts} size="lg" />
      </div>
    </div>
  )
}

/** Набор дня в первом экране. */
export function HeroSet({ set, refreshAt, onEnd, on, acts }: { set: SetView; refreshAt: string; onEnd?: () => void; on: boolean; acts: SetActs }) {
  const [name, setName] = useState<string | null>(null)
  const way = set.colorways.find((c) => c.name === name) ?? defaultWay(set)
  return <Stand set={set} way={way} onPick={setName} refreshAt={refreshAt} onEnd={onEnd} on={on} hero acts={acts} />
}

/** Карточка ленты: снимок «ты в наборе», имя, кнопка цены. Клик — стенд переодевается. */
function SetCard({
  set,
  way,
  picked,
  onPick,
  acts,
  off,
  onToggle,
}: {
  set: SetView
  way: SetColorwayView
  picked: boolean
  onPick: () => void
  acts: SetActs
  off: readonly string[]
  onToggle: (code: string) => void
}) {
  const t = useT()
  const shown = shownOf(way, off, set)
  return (
    <div
      role="listitem"
      className={'sh-card sv-card' + (picked ? ' on' : '')}
      style={{ ['--sh-tone' as string]: THEME_TONE[set.theme] }}
      data-kind="set"
      data-id={set.id}
    >
      <button className="sv-card-pick" aria-pressed={picked} aria-label={set.title} data-track="set_open" onClick={onPick}>
        <SetShot items={shown} />
        <span className="sv-corner">
          {!full(way) ? <OffBadge pct={way.discountPct} /> : null}
          {set.endsAt ? <DayClock to={set.endsAt} /> : null}
        </span>
        <span className="sv-card-look">
          <Icon id="i-eye" />
        </span>
      </button>
      <b className="sv-card-name">{set.title}</b>
      {/* Что даёт набор — вещи значками (07.10.2026: «сразу видно, что в нём»). */}
      <span className="sv-card-items" aria-label={t('Вещей: {n}', { n: way.items.length })}>
        {(set.bundle ? [...way.items].sort((a, b) => b.price - a.price) : way.items).slice(0, 5).map((x) => {
          const hidden = off.includes(x.item.code)
          return <ItemToggle key={x.item.code} x={x} off={hidden} last={!hidden && shown.length === 1} onToggle={() => onToggle(x.item.code)} />
        })}
        {set.bundle && way.items.length > 5 ? <b className="sv-more">+{way.items.length - 5}</b> : null}
      </span>
      {!full(way) ? <PriceRiseTag rise={setPriceRise(way.priceRise, way.price)} then={way.priceRise?.price} /> : null}
      <PriceBtn set={set} way={way} acts={acts} />
    </div>
  )
}

/**
 * Раздел «Наборы» (07.10.2026): лента карточек — фигура в наборе, вещи значками,
 * цена. Клик — окно примерки: живая 3D-фигура на тебе, расцветки, цена. Стенда
 * рядом с лентой больше нет: он повторял выбранную карточку («дракон дважды»).
 */
export function SetsSection({ sets, refreshAt, onEnd, on, acts }: { sets: SetView[] | null; refreshAt: string; onEnd?: () => void; on: boolean; acts: SetActs }) {
  const t = useT()
  const [openId, setOpenId] = useState<string | null>(null)
  const [pick, setPick] = useState<Record<string, string>>({})
  const [off, setOff] = useState<Record<string, string[]>>({})
  const offOf = (set: SetView) => off[set.id] ?? []
  const toggle = (set: SetView, code: string) =>
    setOff((was) => {
      const list = was[set.id] ?? []
      return { ...was, [set.id]: list.includes(code) ? list.filter((c) => c !== code) : [...list, code] }
    })
  const rail = useRef<HTMLDivElement>(null)
  const wayOf = (set: SetView) => set.colorways.find((c) => c.name === pick[set.id]) ?? defaultWay(set)
  const open = sets?.find((s) => s.id === openId) ?? null
  const scroll = (dir: 1 | -1) => pageShopRail(rail, dir)
  const edge = useRailEdges(rail, sets?.length)
  // Снимки «ты в наборе»: 3D-модуль и каталог — заранее, пока игрок листает верх.
  useEffect(() => {
    if (on) warmOutfitShots()
  }, [on])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopImmediatePropagation(), setOpenId(null))
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open])
  return (
    <section id="shop-sets" className="sv-sec" data-section="sets">
      <Head title={t('Наборы')} />
      {!sets ? (
        <div className="sv-sets" aria-hidden="true">
          <span className="skel sv-skel-rail" />
        </div>
      ) : (
        <div className="sv-rail-wrap sv-rail-only">
          <div className="sv-rail" ref={rail} role="list" aria-label={t('Наборы')}>
            {[...sets].sort((a, b) => Number(!!b.bundle) - Number(!!a.bundle)).map((set) => (
              <SetCard
                key={set.id}
                set={set}
                way={wayOf(set)}
                picked={set.id === openId}
                onPick={() => (acts.onTry ? acts.onTry(set, wayOf(set)) : setOpenId(set.id))}
                acts={acts}
                off={offOf(set)}
                onToggle={(code) => toggle(set, code)}
              />
            ))}
          </div>
          {edge.l ? (
            <button className="sv-rail-btn is-l" aria-label={t('Назад')} data-track="sets_prev" onClick={() => scroll(-1)}>
              <Icon id="i-arrow-l" />
            </button>
          ) : null}
          {edge.r ? (
            <button className="sv-rail-btn is-r" aria-label={t('Дальше')} data-track="sets_next" onClick={() => scroll(1)}>
              <Icon id="i-arrow-r" />
            </button>
          ) : null}
        </div>
      )}
      {open
        ? createPortal(
            <div className="modal-bg open vis sv-try-bg" onMouseDown={(e) => e.target === e.currentTarget && setOpenId(null)}>
              <div className="sv-try" role="dialog" aria-label={open.title}>
                <button className="sv-try-x" aria-label={t('Закрыть')} onClick={() => setOpenId(null)}>
                  <Icon id="i-x" />
                </button>
                <Stand set={open} way={wayOf(open)} onPick={(name) => setPick((p) => ({ ...p, [open.id]: name }))} refreshAt={refreshAt} onEnd={onEnd} on={on} acts={acts} shown={shownOf(wayOf(open), offOf(open), open)} />
                <ul className="sv-try-items">
                  {wayOf(open).items.map((x) => {
                    const hidden = offOf(open).includes(x.item.code)
                    const last = !hidden && shownOf(wayOf(open), offOf(open), open).length === 1
                    return (
                      <li key={x.item.code} className={x.owned ? 'own' : ''}>
                        <ItemToggle x={x} off={hidden} last={last} onToggle={() => toggle(open, x.item.code)} />
                        <b>{x.item.name}</b>
                        {x.owned ? (
                          <Icon id="i-check" />
                        ) : acts.onBuyItem && x.price > 0 ? (
                          <button
                            className="btn sm secondary sv-pbtn"
                            disabled={acts.busy === x.item.code}
                            data-track="set_buy_item"
                            onClick={() => (setOpenId(null), acts.onBuyItem?.(x.item, x.price))}
                          >
                            <Ruby size={14} />
                            {x.price.toLocaleString(intlTag())}
                          </button>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              </div>
            </div>,
            document.body,
          )
        : null}
    </section>
  )
}
