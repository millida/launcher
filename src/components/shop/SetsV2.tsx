import { OffBadge } from './OffBadge'
import { useEffect, useMemo, useRef, useState } from 'react'
import { loadCosmeticCatalog } from '../../lib/gameProfile'
import { useShopTab } from '../../state/shopTab'
import { itemStats, orderSets } from './wardrobeLayout'
import { OwnBadge, useWorn, WearBtn } from './WearBtn'
import { takeOff } from '../../lib/takeOff'
import { Icon } from '../Icon'
import { Ruby } from '../Ruby'
import type { ItemRef, Rarity, SetColorwayView, SetView, ShopPack } from '../../lib/rubies'
import { payablePrice } from '../../lib/rubies'
import { Dots, THEME_TONE, defaultWay } from './Sets'
import { apartSum, setKey, wornOf } from './setFit'
import { SetShot, ShopStage } from './ShopStage'
import { warmOutfitShots } from '../../lib/outfitShotLazy'
import { Countdown, Head } from './parts'
import { pageRail, railEdges, type RailEdge } from '../daily/railScroll'
import { hoverTryProps, pinTry, tryCode } from '../../lib/shopTry'
import { useShopPick } from '../../state/shopPick'
import { useShopSetBuy } from '../../state/shopSetBuy'
import { CardBtn, ShopItemCard } from './ShopItemCard'
import { rarityRank } from './rarity'
import { GapLabel } from './BuySheet'
import { useGapSum } from './useGap'
import { heldPay } from '../../lib/payQr'
import '../../styles/pixel/shop-items.css'
import { intlTag, useT } from '../../i18n'

/**
 * Наборы магазина v3 (06.10.2026, «картинка вместо слов»). Набор всегда на
 * самом игроке: живая сцена у героя и у стенда раздела, у карточек ленты —
 * снимок той же фигуры. Карточка = картинка + одна кнопка с ценой; скидка —
 * значок в углу, время — значок часов.
 */

export interface SetActs {
  balance: number
  packs: readonly ShopPack[]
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

const items = (way: SetColorwayView, set?: SetView) => wornOf(set, way)
const full = (way: SetColorwayView) => way.have >= way.items.length
const shownOf = (way: SetColorwayView, off: readonly string[], set?: SetView) => items(way, set).filter((it) => !off.includes(it.code))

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
export { OffBadge }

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

/** Свой набор: надет ли он целиком и что делает кнопка — «Надеть» или «Снять». */
function useSetWear(set: SetView, way: SetColorwayView, acts: SetActs) {
  const on = useWorn()
  const codes = wornOf(set, way).map((it) => it.code)
  const worn = codes.length > 0 && codes.every((c) => on.has(c))
  return { worn, go: () => (worn ? void takeOff(...codes) : acts.onWear(set, way)) }
}

/** Кнопка цены: «◆1 020»; набор свой — «Надеть» или «Снять». */
function PriceBtn({ set, way, acts, size = 'md' }: { set: SetView; way: SetColorwayView; acts: SetActs; size?: 'md' | 'lg' }) {
  const t = useT()
  const wear = useSetWear(set, way, acts)
  if (full(way)) return <WearBtn worn={wear.worn} size={size} className="sv-pbtn" track="set_wear" onClick={wear.go} />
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
      {apartSum(way) > way.price ? <s className="sv-was">{apartSum(way).toLocaleString(intlTag())}</s> : null}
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
const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

function topRarity(way: SetColorwayView) {
  return way.items.reduce<Rarity>((best, x) => rarityRank(x.item.rarity) > rarityRank(best) ? x.item.rarity : best, 'COMMON')
}

function SetCard({
  set,
  way,
  picked,
  onPick,
  acts,
  off,
  onToggle,
  sameOff,
}: {
  set: SetView
  way: SetColorwayView
  picked: boolean
  onPick: () => void
  /** Общая скидка раздела (в заголовке): такая же на карточке не повторяется. */
  sameOff?: number
  acts: SetActs
  off: readonly string[]
  onToggle: (code: string) => void
}) {
  const t = useT()
  void onToggle
  const shown = shownOf(way, off, set)
  // Та же карточка, что у вещей (владелец 18.12.2026): подложка цвета редкости, название по центру, плашка, цена.
  const top = topRarity(way)
  const own = full(way)
  const wear = useSetWear(set, way, acts)
  return (
    <div {...hoverTryProps(shown.map((it) => tryCode(it)), THEME_TONE[set.theme])} style={{ display: 'block', minWidth: 0 }}>
      <ShopItemCard
        art={<SetShot items={shown} />}
        name={set.title}
        rarity={top}
        selected={picked}
        pressed={picked}
        dataId={set.id}
        kind="set"
        onPick={onPick}
        hint={own ? undefined : t('Открыть')}
        act={
          own ? (
            <WearBtn worn={wear.worn} size="sm" track="set_tile_wear" onClick={wear.go} />
          ) : payablePrice(way.price) ? (
            <CardBtn track="set_tile_price" id={set.id} onClick={onPick}>
              <Ruby size={18} />
              {way.price.toLocaleString(intlTag())}
              {apartSum(way) > way.price ? <s className="sv-was">{apartSum(way).toLocaleString(intlTag())}</s> : null}
            </CardBtn>
          ) : undefined
        }
        price={own || payablePrice(way.price) ? undefined : <em>{t('Цена уточняется')}</em>}
        extra={
          <span className="sv-corner sic-corner">
            {own ? <OwnBadge worn={wear.worn} /> : null}
            {!own && way.discountPct !== sameOff ? <OffBadge pct={way.discountPct} /> : null}
            {set.endsAt ? <DayClock to={set.endsAt} /> : null}
          </span>
        }
      />
    </div>
  )
}

/** Узкий экран: фигуры справа нет, персонаж встаёт над списком вещей. */
function useNarrow() {
  const q = '(max-width: 760px)'
  const [n, setN] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches)
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return
    const m = matchMedia(q)
    const f = () => setN(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return n
}

/** Цена набора, скидка от суммы вещей поштучно и одна кнопка: стоит под персонажем (справа или на узком экране над списком). */
export function SetBuy({ set, way, acts, onPick }: { set: SetView; way: SetColorwayView; acts: SetActs; onPick: (name: string) => void }) {
  const t = useT()
  const own = full(way)
  const sum = apartSum(way)
  const pct = !own && way.price > 0 && sum > way.price ? Math.round((1 - way.price / sum) * 100) : 0
  const noPrice = !own && !payablePrice(way.price)
  const wear = useSetWear(set, way, acts)
  const target = useMemo(() => (own || noPrice ? null : { setId: set.id, ...(way.name ? { colorway: way.name } : {}) }), [own, noPrice, set.id, way.name])
  const gap = useGapSum(target, way.price, acts.balance, acts.packs)
  return (
    <div className="sd-buyblock" style={{ ['--sh-tone' as string]: THEME_TONE[set.theme] }}>
      <b className="sd-bname">{set.title}</b>
      {own ? null : (
        <div className="sd-price">
          <Ruby size={32} />
          <b>{way.price.toLocaleString(intlTag())}</b>
          {pct ? <span className="sv-off sd-off">−{pct}%</span> : null}
        </div>
      )}
      <Dots set={set} way={way} onPick={onPick} size="lg" />
      {own ? (
        <WearBtn worn={wear.worn} size="lg" className="sd-buy" track="set_wear" onClick={wear.go} />
      ) : (
        <button className="btn lg sd-buy primary" disabled={noPrice || acts.busy === set.id} data-track="set_buy" onClick={() => acts.onBuy(set, way)}>
          {noPrice ? t('Цена уточняется') : heldPay(setKey(set, way)) ? t('Продолжить оплату') : gap ? <GapLabel short={gap.short} sum={gap.sum} /> : t('Купить набор')}
        </button>
      )}
    </div>
  )
}

/**
 * Выбранный набор (владелец 18.12.2026): персонаж справа уже в наборе целиком, а под ним — цена, скидка и «Купить набор»;
 * слева только вещи карточками с ценой «отдельно». Покупка — прежний acts.onBuy / onWear.
 */
function SetDetail({ set, way, acts, shown, on, onPick, onClose }: { set: SetView; way: SetColorwayView; acts: SetActs; shown: ItemRef[]; on: boolean; onPick: (name: string) => void; onClose: () => void }) {
  const t = useT()
  const narrow = useNarrow()
  const tone = THEME_TONE[set.theme]
  const setBuy = useShopSetBuy((s) => s.set)
  // Справа от списка стоит колонка фигуры: блок покупки рисует она. Узкий экран — блок тут, под персонажем.
  useEffect(() => {
    if (narrow) return
    setBuy(<SetBuy set={set} way={way} acts={acts} onPick={onPick} />)
    return () => setBuy(null)
  })
  return (
    <div className="sd" style={{ ['--sh-tone' as string]: tone }} data-id={set.id}>
      {narrow ? (
        <>
          <div className="sd-stage">
            <ShopStage on={on} items={shown} />
          </div>
          <SetBuy set={set} way={way} acts={acts} onPick={onPick} />
        </>
      ) : null}
      <div className="sd-head">
        <b>{set.title}</b>
        <button className="sd-x" aria-label={t('Закрыть')} data-track="set_close" onClick={onClose}>
          <Icon id="i-x" />
        </button>
      </div>
      <div className="sd-list" role="list">
        {way.items.map((x, i) => (
          <div key={x.item.code} className="sd-cell" {...hoverTryProps(tryCode(x.item), tone)}>
            <ShopItemCard
              item={x.item}
              name={x.item.name}
              rarity={x.item.rarity}
              static
              index={i}
              price={
                x.owned ? (
                  <em>{t('Куплено')}</em>
                ) : (
                  <>
                    <Ruby size={14} />
                    {x.price.toLocaleString(intlTag())}
                    <small className="sd-sep">{t('отдельно')}</small>
                  </>
                )
              }
            />
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Раздел «Наборы» (07.10.2026): лента карточек — фигура в наборе, вещи значками,
 * цена. Клик — окно примерки: живая 3D-фигура на тебе, расцветки, цена. Стенда
 * рядом с лентой больше нет: он повторял выбранную карточку («дракон дважды»).
 */
export function SetsSection({ sets, on, acts }: { sets: SetView[] | null; refreshAt: string; onEnd?: () => void; on: boolean; acts: SetActs }) {
  const t = useT()
  const [openId, setOpenId] = useState<string | null>(null)
  const sec = useRef<HTMLElement>(null)
  const [pick, setPick] = useState<Record<string, string>>({})
  const [off, setOff] = useState<Record<string, string[]>>({})
  const offOf = (set: SetView) => off[set.id] ?? []
  const toggle = (set: SetView, code: string) =>
    setOff((was) => {
      const list = was[set.id] ?? []
      return { ...was, [set.id]: list.includes(code) ? list.filter((c) => c !== code) : [...list, code] }
    })
  const sort = useShopTab((s) => s.sort)
  const [stats, setStats] = useState(() => itemStats([]))
  useEffect(() => {
    if (!on) return
    let live = true
    // Общий кеш с ItemsCatalog, без отдельных запросов для каждого набора.
    void loadCosmeticCatalog().then(({ items }) => {
      if (live) setStats(itemStats(items))
    }).catch(() => { /* Цены и редкость доступны и без каталога. */ })
    return () => { live = false }
  }, [on])
  const wayOf = useMemo(() => (set: SetView) => set.colorways.find((c) => c.name === pick[set.id]) ?? defaultWay(set), [pick])
  const ordered = useMemo(() => orderSets(sets ?? [], sort, wayOf, stats, (way) => rarityRank(topRarity(way)), rarityRank('EPIC')), [sets, sort, wayOf, stats])
  // «−20%» на каждой карточке — шум (ресёрч 20.12): общая скидка раздела одной плашкой у заголовка,
  // на карточке остаётся только скидка, отличная от общей (−40% среди −20%).
  const sameOff = useMemo(() => {
    const sale = ordered.filter((s) => !full(wayOf(s))).map((s) => wayOf(s).discountPct).filter((p) => p > 0)
    const count = new Map<number, number>()
    for (const p of sale) count.set(p, (count.get(p) ?? 0) + 1)
    const [pct, n] = [...count].sort((a, b) => b[1] - a[1])[0] ?? [0, 0]
    return sale.length > 1 && n / sale.length >= 0.6 ? pct : 0
  }, [ordered, wayOf])
  const open = sets?.find((s) => s.id === openId) ?? null
  // Снимки «ты в наборе»: 3D-модуль и каталог — заранее, пока игрок листает верх.
  useEffect(() => {
    if (on) warmOutfitShots()
  }, [on])
  // Игрок выбрал вещь в каталоге — набор закрывается: под фигурой цена этой вещи, а не «Купить набор».
  useEffect(() => {
    if (!openId || acts.onTry) return
    const was = useShopPick.getState().pick?.id
    return useShopPick.subscribe((s) => s.pick && s.pick.id !== was && setOpenId(null))
  }, [openId, acts.onTry])
  // Выбранный набор стоит на фигуре справа целиком, пока он открыт.
  const openWay = open ? wayOf(open) : null
  const openCodes = open && openWay ? shownOf(openWay, offOf(open), open).map((it) => tryCode(it)).join(',') : ''
  useEffect(() => {
    if (!open || acts.onTry) return
    pinTry(openCodes.split(','), THEME_TONE[open.theme])
    // Своя секция, не первый #shop-sets в документе: у скрытого гардероба тот же id, и прокрутка уходила туда (20.12: «нажал — ничего»).
    window.setTimeout(() => sec.current?.querySelector('.sd')?.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' }), 60)
    return () => pinTry(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open?.id, openCodes])
  return (
    <section ref={sec} id="shop-sets" className="sv-sec" data-section="sets">
      <Head title={t('Наборы')}>{sameOff ? <OffBadge pct={sameOff} /> : null}</Head>
      {!sets ? (
        <div className="sv-sets" aria-hidden="true">
          <span className="skel sv-skel-rail" />
        </div>
      ) : (
        <div className="sv-sets-grid">
          {open && !acts.onTry ? (
            <SetDetail set={open} way={wayOf(open)} acts={acts} shown={shownOf(wayOf(open), offOf(open), open)} on={on} onPick={(name) => setPick((p) => ({ ...p, [open.id]: name }))} onClose={() => setOpenId(null)} />
          ) : null}
          <div id={acts.onTry ? undefined : 'shop-sets-list'} className="sv-sets-list" role="list" aria-label={t('Наборы')}>
            {ordered.map((set) => (
              <SetCard
                key={set.id}
                set={set}
                way={wayOf(set)}
                picked={set.id === openId}
                onPick={() => (acts.onTry ? acts.onTry(set, wayOf(set)) : setOpenId((id) => (id === set.id ? null : set.id)))}
                acts={acts}
                off={offOf(set)}
                onToggle={(code) => toggle(set, code)}
                sameOff={sameOff}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
