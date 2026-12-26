import { ShotImg } from './LoopShot'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { Ruby } from '../Ruby'
import { PxIcon } from '../PxIcon'
import { chestOf } from './chestOnly'
import type { ItemRef, Rarity, ShopCard, ShopDay, ShopSource } from '../../lib/rubies'
import { payablePrice } from '../../lib/rubies'
import { loadCosmeticCatalog, loadCosmeticOwned, type CosmeticItem } from '../../lib/gameProfile'
import { focusOf, outfitShot, shotAspect, type OutfitShot } from '../../lib/outfitShotLazy'
import { shopCards } from './wish'
import { openPackNeed } from './packNeed'
import { ItemArt, toneStyle } from './parts'
import { FragBar, RarityChip } from './rarityUi'
import { DayClock, OffBadge, pageShopRail, useRailEdges } from './SetsV2'
import { PriceRiseTag } from './priceRise'
import { SceneBack, ShopStage, usePlayerSkin } from './ShopStage'
import '../../styles/pixel/shop-motion.css'
import '../../styles/pixel/fair.css'
import { priceCut } from '../../lib/shopSale'
import { useShopSale } from '../../state/shopSale'
import { intlTag, useT } from '../../i18n'
import { liveInterval } from '../../lib/liveInterval'

/**
 * «Сегодня» (ТЗ v3 + решение 06.10.2026: витрина дня — крючок ежедневного
 * возврата). Вещь дня крупно, сделка дня со значком скидки, 8 вещей дня и 4
 * «для тебя» в одной сетке; часы — один раз в шапке. Ночной рынок — лишним
 * рядом, только когда идёт; «Хочу» — коротким рядом, если есть желания.
 * Плитка = картинка (вещь на теле — на самом игроке), имя, кнопка цены.
 */

/** Вещи, которые на фигуре не видно целиком: им — плоское превью. Эмоции
 *  (06.10.2026) — на фигуре и в движении, петлёй кадров (LoopShot); питомцы — рядом с игроком. */
const FLAT = new Set(['SPRAY', 'BANNER', 'ICON'])
/** Эффекты и ауры: частицы вокруг всей фигуры, в движении (13.11.2026 — и в ящиках тоже). */
const GLOW = new Set(['EFFECT', 'AURA'])
/** Пауза перед повторным снимком эффекта, у которого не наделись частицы. */
const RETRY_MS = 1500
/** Где стоят ноги в кадре (доля высоты): пол сцены под ними. Крупным планам пол не нужен. */
const FEET: Partial<Record<string, number>> = { body: 0.86, full: 0.82 }

/** Вещь на игроке (снимок 3D), иначе плоское превью. */
export function ItemShot({ item, big, chip = true, still }: { item: ItemRef; big?: boolean; still?: boolean; /** Слово редкости внизу слева. */ chip?: boolean }) {
  const skin = usePlayerSkin()
  const ref = useRef<HTMLSpanElement>(null)
  const [near, setNear] = useState(false)
  const flatSlot = still || FLAT.has(item.slot)
  const [shot, setShot] = useState<OutfitShot | null | undefined>(flatSlot ? null : undefined)
  // Эффект без надетых частиц (картинка частиц не успела прийти) снимается ещё раз, потом — превью.
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (flatSlot || !el || typeof IntersectionObserver === 'undefined') return setNear(true)
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setNear(true), { rootMargin: '300px' })
    io.observe(el)
    return () => io.disconnect()
  }, [flatSlot])
  useEffect(() => {
    if (flatSlot || !skin || !near) return
    let alive = true
    const box = ref.current?.getBoundingClientRect()
    // A moving item first arrives as one frame, its loop follows.
    const show = (r: OutfitShot | null) => alive && setShot(r)
    void outfitShot(skin.url, skin.slim, [item.code], focusOf(item.slot), shotAspect(box?.width ?? 0, box?.height ?? 0), ref.current, show).then(show)
    return () => {
      alive = false
    }
  }, [skin?.url, skin?.slim, near, item.code, flatSlot, retry])
  const bare = !!shot && shot.dressed === 0
  useEffect(() => {
    if (!bare || retry || !GLOW.has(item.slot)) return
    if (import.meta.env.DEV) console.warn('[shop] effect shot came back bare, retrying', item.code)
    const t = setTimeout(() => setRetry(1), RETRY_MS)
    return () => clearTimeout(t)
  }, [bare, retry, item.slot, item.code])
  const flat = shot === null || bare
  return (
    <span ref={ref} className={'sv-shot td-shot' + (flat ? ' is-flat' : '')} style={toneStyle(item)} aria-hidden="true">
      {/* Крупный план — без пола и подиума: они под ногами всего тела. */}
      <SceneBack feet={FEET[focusOf(item.slot)] ?? 1.2} />
      {shot === undefined || flat ? <ItemArt item={item} size={big ? 'lg' : 'md'} /> : <ShotImg shot={shot!} />}
      {chip ? <RarityChip rarity={item.rarity} /> : null}
    </span>
  )
}

export function ItemStage({ item }: { item: ItemRef }) {
  if (FLAT.has(item.slot)) return <ItemShot item={item} big />
  return (
    <>
      <ShopStage on loader still={<ItemShot item={item} big chip={false} still />} items={[item]} placeholder={<ItemShot item={item} big chip={false} />} />
      <RarityChip rarity={item.rarity} />
    </>
  )
}

export interface TodayActs {
  balance: number
  busy: string
  sub: boolean
  onBuy: (card: ShopCard, source: ShopSource) => void
  onWear: (item: ItemRef) => void
}

/**
 * Карточка витрины — та же, что у наборов: картинка 3:4, −N%, слово редкости,
 * имя, кнопка цены. Вещь дня — первая, в золотой рамке.
 */
import { requestTry } from '../../lib/shopTry'

function Tile({ card, source, acts, timer, i = 0, fair }: { card: ShopCard; source: ShopSource; acts: TodayActs; timer?: boolean; i?: number; fair?: boolean }) {
  const t = useT()
  const buy = () => acts.onBuy(card, source)
  // Только из сундуков: цены нет, кнопка ведёт в окно ящика (shop/chestOnly).
  const chest = card.owned ? null : chestOf(card.item)
  return (
    <div
      role="listitem"
      className={
        'sh-card sv-card td-card' +
        (source === 'featured' ? ' is-gold' : '') +
        // Ярмарка (ТЗ нового года, раздел 10): карточка-подарок, золотая — со скидкой 50%.
        (fair ? ' is-fair' + (card.discountPct >= 50 ? ' is-top' : '') : '')
      }
      style={{ ...toneStyle(card.item), ['--i' as string]: i }}
      data-kind="item"
      data-id={card.item.code}
      data-src={source}
    >
      {fair ? <i className="td-bow" aria-hidden="true" /> : null}
      <button className="sv-card-pick" aria-label={card.item.name} disabled={acts.busy === card.item.code} data-track={'shop_pick_' + source} onClick={() => (requestTry(card.item.code) ? undefined : buy())}>
        <ItemShot item={card.item} />
        <span className="sv-corner">{card.discountPct > 0 && !card.owned ? <OffBadge pct={card.discountPct} /> : null}</span>
        {timer && card.leavesAt && source !== 'forYou' ? (
          <span className="td-left">
            <DayClock to={card.leavesAt} />
          </span>
        ) : null}
        {source === 'forYou' ? <span className="td-you">{t('для тебя')}</span> : null}
      </button>
      <b className="sv-card-name">{card.item.name}</b>
      {/* Начатая вещь: сколько фрагментов собрано — отсюда и цена «дособрать» (полная зачёркнута на кнопке). */}
      {!card.owned && card.fragments && card.fragments.have > 0 ? (
        <span className="td-frag">
          <FragBar have={card.fragments.have} need={card.fragments.need} rarity={card.item.rarity} />
        </span>
      ) : null}
      {card.owned ? null : <PriceRiseTag rise={card.item.priceRise} />}
      {card.owned ? (
        <button className="btn md secondary sv-pbtn" data-track="shop_wear" onClick={() => acts.onWear(card.item)}>
          {t('Надеть')}
        </button>
      ) : (
        chest !== null ? (
          <button className="btn md secondary sv-pbtn" data-track={'shop_chest_' + source} onClick={buy}>
            <PxIcon name="chest" size={18} />
            {t('Открыть сундук')}
          </button>
        ) : payablePrice(card.price) ? (
          <button className={'btn md ' + (card.price > acts.balance ? 'secondary' : 'primary') + ' sv-pbtn'} disabled={acts.busy === card.item.code} data-track={'shop_buy_' + source} onClick={buy}>
            <Ruby size={16} />
            {card.price.toLocaleString(intlTag())}
            {card.basePrice > card.price ? <s className="sv-was">{card.basePrice.toLocaleString(intlTag())}</s> : null}
          </button>
        ) : (
          // Служба прислала цену 0 у платной вещи: «◆0» на кнопке обманывает, списано было бы по-настоящему.
          <button className="btn md secondary sv-pbtn" disabled data-track={'shop_noprice_' + source}>
            {t('Цена уточняется')}
          </button>
        )
      )}
    </div>
  )
}

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Лента карточек как у наборов: один ряд, прокрутка вбок, стрелки по краям. */
export function CardRail({ cards, acts, label, auto, fair }: { cards: [ShopCard, ShopSource][]; acts: TodayActs; label: string; /** Сама листает по карточке раз в 4 с (пауза под мышью). */ auto?: boolean; /** Карточки новогодней ярмарки — подарки. */ fair?: boolean }) {
  const t = useT()
  const rail = useRef<HTMLDivElement>(null)
  const hold = useRef(false)
  const [live, setLive] = useState(false)
  useEffect(() => {
    const el = rail.current
    if (!auto || !el || reducedMotion()) return
    let seen = true
    const io = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((es) => setLive((seen = es.some((e) => e.isIntersecting))))
    io?.observe(el)
    const stopTimer = liveInterval(() => {
      if (hold.current || !seen) return
      // Ровно к началу следующей карточки: шаг «ширина + зазор» копил
      // ошибку, и лента вставала с обрезанной карточкой слева.
      const cards = [...el.querySelectorAll<HTMLElement>('.td-card')]
      const base = cards[0]?.offsetLeft ?? 0
      const next = cards.find((c) => c.offsetLeft - base > el.scrollLeft + 4)
      if (!next || el.scrollLeft + el.clientWidth >= el.scrollWidth - 4) el.scrollTo({ left: 0, behavior: 'smooth' })
      else el.scrollTo({ left: next.offsetLeft - base, behavior: 'smooth' })
    }, 4000)
    return () => {
      stopTimer()
      io?.disconnect()
    }
  }, [auto, cards.length])
  const scroll = (dir: 1 | -1) => pageShopRail(rail, dir)
  const edge = useRailEdges(rail, cards.length)
  return (
    <div
      className={'sv-rail-wrap td-rail' + (live ? ' is-live' : '')}
      onPointerEnter={() => (hold.current = true)}
      onPointerLeave={() => (hold.current = false)}
      onFocus={() => (hold.current = true)}
      onBlur={() => (hold.current = false)}
    >
      <div className="sv-rail" ref={rail} role="list" aria-label={label}>
        {cards.map(([c, src], i) => (
          <Tile key={src + c.item.code} card={c} source={src} acts={acts} timer={auto} i={i} fair={fair} />
        ))}
      </div>
      {edge.l ? (
        <button className="sv-rail-btn is-l" aria-label={t('Назад')} data-track="today_prev" onClick={() => scroll(-1)}>
          <Icon id="i-arrow-l" />
        </button>
      ) : null}
      {edge.r ? (
        <button className="sv-rail-btn is-r" aria-label={t('Дальше')} data-track="today_next" onClick={() => scroll(1)}>
          <Icon id="i-arrow-r" />
        </button>
      ) : null}
    </div>
  )
}

export function TodaySection({ day, acts, onEnd }: { day: ShopDay; acts: TodayActs; onEnd?: () => void }) {
  const t = useT()
  const d = day.day
  const wished = new Set(day.wishlist)
  const wishes = shopCards(day).filter(([c]) => wished.has(c.item.code) && !c.owned)
  const wishTotal = wishes.reduce((sum, [c]) => sum + (c.price ?? 0), 0)
  const wishShort = wishTotal > day.balance
  const cards: [ShopCard, ShopSource][] = [
    ...(d.featured ? [[d.featured, 'featured'] as [ShopCard, ShopSource]] : []),
    ...(d.deal ? [[d.deal, 'deal'] as [ShopCard, ShopSource]] : []),
    ...d.items.map((c) => [c, 'day'] as [ShopCard, ShopSource]),
    ...d.forYou.map((c) => [c, 'forYou'] as [ShopCard, ShopSource]),
  ]
  return (
    <>
      <section id="shop-day" className="sv-sec" data-section="today_items">
        <div className="sh-head">
          <h2>{t('Скидки дня')}</h2>
          <DayClock to={d.refreshAt} onEnd={onEnd} />
        </div>
        {cards.length ? <CardRail cards={cards} acts={acts} label={t('Скидки дня')} auto /> : null}
      </section>
      {day.nightMarket && day.nightMarket.cards.length ? (
        <section className={'sv-sec' + (day.nightMarket.theme === 'fair' ? ' td-fair' : '')} data-section="night_market">
          {day.nightMarket.theme === 'fair' ? (
            <div className="td-fair-top" aria-hidden="true">
              <span className="td-awning" />
              <span className="td-garland" />
            </div>
          ) : null}
          <div className="sh-head">
            <h2>{day.nightMarket.theme === 'fair' ? t('Новогодняя ярмарка') : t('Ночной рынок')}</h2>
            <DayClock to={day.nightMarket.endsAt} onEnd={onEnd} />
          </div>
          <CardRail
            cards={day.nightMarket.cards.map((c) => [c, 'night'])}
            acts={acts}
            label={day.nightMarket.theme === 'fair' ? t('Новогодняя ярмарка') : t('Ночной рынок')}
            fair={day.nightMarket.theme === 'fair'}
          />
        </section>
      ) : null}
      {/* «Хочу» — только когда в нём что-то есть (владелец 06.10.2026). */}
      {wishes.length ? (
        <section id="shop-wish" className="sv-sec" data-section="wishlist">
          <div className="sh-head td-wish-head">
            <h2>
              <Icon id="i-heart" />
              {t('Хочу')}
            </h2>
            {wishShort ? (
              <button
                className="btn sm primary"
                data-track="wish_topup"
                onClick={() => openPackNeed({ target: wishTotal, from: 'wish', title: t('на всё из «Хочу»') })}
              >
                {t('Пополнить')}
              </button>
            ) : null}
          </div>
          <CardRail cards={wishes} acts={acts} label={t('Хочу')} />
        </section>
      ) : null}
    </>
  )
}

/** Метка подборки в каталоге (`tags`) и её раздел в ленте магазина. */
export const TREND_TAG = 'TREND'

/**
 * Карточки подборки из каталога: продаётся только вещь с ценой (цену и ранг
 * новой подборке задают перед запуском — до тех пор её на витрине нет).
 * Покупается по базовой цене, источником `wardrobe`: так служба продаёт любую
 * вещь магазина, а не только витрину дня.
 */
export function tagCards(items: CosmeticItem[], tag: string, owned: ReadonlySet<string>): [ShopCard, ShopSource][] {
  return catalogCards(items.filter((c) => c.tags?.includes(tag)), owned)
}

export function catalogCards(items: CosmeticItem[], owned: ReadonlySet<string>): [ShopCard, ShopSource][] {
  return items
    .filter((c) => (c.priceRubies ?? 0) > 0 || c.caseOnly)
    .map((c) => [
      {
        item: { code: c.id, name: c.name, slot: c.slot, rarity: (c.rarity as Rarity | undefined) ?? 'COMMON', preview: c.preview ?? null, ...(c.priceRise ? { priceRise: c.priceRise } : {}), ...(c.caseOnly ? { caseOnly: true } : {}), ...(c.caseCode ? { caseCode: c.caseCode } : {}) },
        price: c.priceRubies ?? 0,
        basePrice: priceCut(c)?.was ?? c.priceRubies ?? 0,
        discountPct: priceCut(c)?.pct ?? 0,
        owned: owned.has(c.id),
        leavesAt: '',
      },
      'wardrobe',
    ])
}

/** «В тренде»: эмоции из трендов одной лентой. Пустой подборки не видно. */
export function TrendSection({ acts }: { acts: TodayActs }) {
  const t = useT()
  const sale = useShopSale()
  const [items, setItems] = useState<CosmeticItem[]>([])
  const [owned, setOwned] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    let alive = true
    void loadCosmeticCatalog()
      .then((c) => alive && setItems(c.items.filter((i) => i.tags?.includes(TREND_TAG))))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [sale])
  // Купленное перечитывается после каждой покупки: кнопка цены сменяется «Надеть».
  useEffect(() => {
    if (acts.busy || !items.length) return
    let alive = true
    void loadCosmeticOwned()
      .then((r) => alive && setOwned(new Set(r.items)))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [acts.busy, items.length])
  const cards = tagCards(items, TREND_TAG, owned)
  if (!cards.length) return null
  return (
    <section id="shop-trend" className="sv-sec" data-section="trend">
      <div className="sh-head">
        <h2>{t('В тренде')}</h2>
      </div>
      <CardRail cards={cards} acts={acts} label={t('В тренде')} />
    </section>
  )
}
