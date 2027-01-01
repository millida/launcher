import { Icon } from '../Icon'
import { openAccountAdd } from '../../state/accountAdd'
import { lazy, memo, startTransition, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useStableView } from './stableView'
import { hasMillidaAccount } from '../../lib/api'
import { onRealtime } from '../../lib/realtime'
import { apiErrorText } from '../../lib/apiError'
import {
  buyPack,
  buySet,
  buyShopCard,
  quoteWardrobeWhy,
  giftQuote,
  giftShopItem,
  movedItemPrice,
  newRequestId,
  type GiftQuote,
  type QuoteWhy,
  claimPackQuest,
  loadCases,
  loadPackQuests,
  claimTelegramReward,
  loadTelegramReward,
  unlinkTelegram,
  type TelegramReward,
  claimDiscordReward,
  loadDiscordReward,
  type DiscordReward,
  loadPlusEconomy,
  loadRules,
  loadSets,
  loadShopDay,
  type CaseDrop,
  type CaseView,
  type ItemRef,
  type PackQuest,
  type PlusEconomy,
  type Rules,
  type SetColorwayView,
  type SetView,
  type ShopCard,
  type ShopDay,
  type ShopSource,
  type ShopPack,
  type ShopTier,
  type WeeklyParcel,
  type PackPromo,
} from '../../lib/rubies'
import { loadCosmeticCatalog, type CosmeticItem, type PlusTier } from '../../lib/gameProfile'
import { cardCut, quoteCut } from '../../lib/shopSale'
import { useAccounts } from '../../state/accounts'
import { showToast, useUi } from '../../state/ui'
import { showReward, type RewardEntry } from '../reward/RewardReveal'
import { showLogin } from '../../lib/session'
import { Ruby } from '../Ruby'
import { Guard } from '../Guard'
import { cheapest, shelfOffers } from '../../lib/shelfPrice'
import { MonthOfferBlock, PackArt, PackCount, Packs } from './Packs'
import { SECOND_ART } from './packMath'
import { claimWeeklyStep, loadWeeklyAny, type WeeklyPath } from './weekly'

/** Блоки события (Мастерская, достижения, письмо эльфам): свой чанк, в стартовый набор не входят. */
const EventFeed = lazy(() => import('./EventFeed'))
import { useShopGift } from './giftState'
import { Shard } from './parts'
import { ShardsSection } from './Shards'
import { takeTopUpReturn, useTopUpReturn } from './almostDone'
import { useShopSale } from '../../state/shopSale'
import { settleCase } from '../../lib/shopSale'
import { CreatorBanner, CreatorCode } from './CreatorCode'
import { passBlock } from '../../lib/openShopAt'
import { useDaily } from '../../state/daily'
import { purchaseFlow } from '../../lib/purchaseTrack'
import { track, trackFailure } from '../../lib/telemetry'
import { chestOf, openChest } from './chestOnly'
import { PxIcon } from '../PxIcon'
import { PackPicker } from './PackPicker'
import {
  affordNoticeOn,
  affordNoticedToday,
  markAffordNoticed,
  nowAffordable,
  openPackNeed,
  type PackNeed,
  type PickOption,
} from './packNeed'
import '../../styles/pixel/shop-juice.css'
import { wearNow } from '../../state/wearIntent'
import { questsToShow } from './packQuests'
import { SocialTasks } from './SocialTasks'
import { claimFailure, type TaskFailure, type TaskKind } from './taskRules'
import { OffBadge } from './OffBadge'
import { SetsSection, type SetActs } from './SetsV2'
import { setKey, wornOf } from './setFit'
import { ShopStage } from './ShopStage'
import { setLookBuyer, type Tried } from '../../state/shopLook'
import { liveOffer } from './shelfPicks'
import { useShopLook } from '../../state/shopLook'
import { CaseOpening, CaseStageArt, CasesSection, caseCountOf, casePriceOf, type CaseHow, type CaseMode, type CaseRun } from './Cases'
import { BonusesSection, TasksSection } from './TasksSection'
import { LazyGate, mountShopSection, useSectionPause } from './LazyGate'
import { jumpToSection } from './shopJump'
import { showPlus } from '../../state/plusFlow'
import { TierLavka, TierShelf } from '../plus/TierCards'
import { PlusVsPacks } from '../plus/PlusVsPacks'
import { openRubyTopup, setRubyBalance } from '../../state/rubyTopup'
import { SHOP_SECTIONS } from './ShopNav'
import { PlusChip } from './PlusBanner'
import { ItemShot, ItemStage, TrendSection, type TodayActs } from './Today'
import { CollectionsSection } from './Collections'
import { BuyLabel, BuySheetHost, GapLabel, openSheet, useBuySheet, type SheetDone } from './BuySheet'
import { playBuyMoment, useBuyMoment } from '../../state/buyMoment'
import { itemTones } from './sheetTones'
import { openGiftPicker, openProductGift, type GiftTarget } from './giftPick'
import { GiftPickerHost } from './giftPickerHost'
import { GiftNote } from './GiftNote'
import { topUpFragments } from './topUp'
import { THEME_TONE } from './Sets'
import { PriceRiseTag } from './priceRise'
import { relatedCard } from './related'
import { offerBases } from './showcase'
import { usePlus } from '../../state/plus'
import { usePremiumTheme } from '../../lib/premiumTheme'
import { intlTag, t, useT } from '../../i18n'
import '../../styles/pixel/sets.css'
import '../../styles/pixel/shop2.css'
import '../../styles/pixel/shop-narrow.css'

const err = () => t('Магазин не ответил, попробуй позже')

/** Вещь каталога — плашка мига награды. */
const entry = (it: ItemRef): RewardEntry => ({ name: it.name, preview: it.preview, rarity: it.rarity })
/** «Надеть» — сразу на фигуру (владелец 24.09.2026, 19:56). */
const wearItems = (list: ItemRef[]) => wearNow(list.map((it) => ({ code: it.code, variant: it.variant })))
function keepSame<T>(was: T, next: T): T {
  return JSON.stringify(was) === JSON.stringify(next) ? was : next
}

import { craftItem, FRAGMENTS_CHANGED, loadWorkshop, movedCasePrice, payablePrice, type Workshop } from '../../lib/rubies'
import { SHARDS_CHANGED } from '../feedbackStatus'
import { accountCurrency, affords, openTopup, refreshMoney, rubPerUsd, rubyPackPrice, rubyQuote, shortfallFor, useMoney } from '../../lib/useMoney'
import { loadGap, paidCase, payGap, type GapOffer } from '../../lib/gapPay'
import { heldPay, usePayQr } from '../../lib/payQr'
import { packGap } from './useGap'
import { EffectStage } from './Effects'
import { RARITY_TONE } from './rarity'
import { buyEffect, EFFECTS_CHANGED, equipEffect, type EffectGoods } from './effectsData'
import { payAmount, payItem, payPack, startPay, watchPay } from '../../lib/nyPay'
import { beforePayment } from '../../lib/payGate'
import { formatMoney, isQuote, moneyShortfall, quoteText, scaleQuote, shortfallText, type MoneyShortfall } from '../../lib/money'
import { AuthorCodeField } from './AuthorCodeField'
import { PackCodeField, forgetPackPromo } from './PackPromo'
import { noted } from '../../lib/noted'

/**
 * Last loaded shop per account: a return visit draws the feed at once and
 * refreshes it in place, instead of swapping a skeleton for the whole feed in
 * the middle of the entry animation.
 */
type ShopMemo = {
  who: string
  day: ShopDay
  sets: SetView[] | null
  setsAt: string
  cases: CaseView[] | null
  drops: CaseDrop[]
  casesAt: string
  ofDayPct: number
}
let shopMemo: ShopMemo | null = null
/**
 * Магазин как набор общих блоков (06.10.2026, «один в один»): одно состояние и
 * одни покупки на магазин и на экран персонажа. useShop грузит витрину, наборы,
 * ящики, подписку, мастерскую; ShopBlocks рисует блоки (все или выбранные);
 * ShopOverlays — окно покупки и открытие ящика, только у видимого экрана.
 */
export function useShop(on: boolean) {
  useMoney()
  const signedIn = hasMillidaAccount()
  // Куда прокрутить ленту (тост «Пополнить» → к пакетам).
  const anchor = useShopGift((st) => st.tab)
  const who = useAccounts((st) => st.list.find((a) => a.kind === 'millida' || a.kind === 'tg')?.id ?? '')
  const [memo] = useState(() => (signedIn && shopMemo?.who === who ? shopMemo : null))
  const [day, setDay] = useState<ShopDay | null>(memo?.day ?? null)
  const [weekly, setWeekly] = useState<WeeklyPath | null>(null)
  const [parcel, setParcel] = useState<WeeklyParcel | null>(null)
  const [quests, setQuests] = useState<PackQuest[]>([])
  const [telegram, setTelegram] = useState<TelegramReward | null>(null)
  const [discord, setDiscord] = useState<DiscordReward | null>(null)
  const [plus, setPlus] = useState<PlusEconomy | null>(null)
  const [rules, setRules] = useState<Rules | null>(null)
  const [busy, setBusy] = useState('')
  const [sets, setSets] = useState<SetView[] | null>(memo?.sets ?? null)
  const [setsAt, setSetsAt] = useState(memo?.setsAt ?? '')
  const [cases, setCases] = useState<CaseView[] | null>(memo?.cases ?? null)
  const [drops, setDrops] = useState<CaseDrop[]>(memo?.drops ?? [])
  const [casesAt, setCasesAt] = useState(memo?.casesAt ?? '')
  const [ofDayPct, setOfDayPct] = useState(memo?.ofDayPct ?? 30)
  const [opening, setOpening] = useState<CaseRun | null>(null)
  const caseResult = useRef<ReturnType<typeof purchaseFlow> | null>(null)
  const [error, setError] = useState('')
  /** Счётчик в шапке «подпрыгивает», когда в него прилетела награда. */
  const [bump, setBump] = useState(false)
  const bumpTimer = useRef(0)
  /** Вещь, которую предложить купить, как только пополнение покроет её цену. */
  const pendingBuy = useRef<PackNeed['item'] | null>(null)
  /** Ящик, который открыть сам, как только пополнение покроет его цену (не дольше 10 минут). */
  const pendingCase = useRef<{ c: CaseView; mode: CaseMode; at: number } | null>(null)
  const claimed = useDaily((st) => st.reveal)

  // Service answers redraw the shop as a transition: React renders it in short slices instead of one long task
  // per answer (about ten of them arrive while the screen opens).
  const reloadShop = () =>
    loadShopDay()
      .then((d) => {
        startTransition(() => {
          setDay(d)
          setError('')
        })
        useShopGift.getState().setDay(d)
        return d
      })
      .catch((e) => {
        trackFailure('shop', e, { step: 'load' })
        setError(apiErrorText(e, err()))
        return null
      })

  const reloadSets = () =>
    loadSets()
      .then((r) =>
        startTransition(() => {
          setSets(r.sets)
          setSetsAt(r.refreshAt)
        }),
      )
      .catch((e) => {
        trackFailure('shop', e, { step: 'sets' })
        setSets((was) => was ?? [])
      })
  const reloadCases = () =>
    loadCases()
      .then((r) =>
        startTransition(() => {
          setCases(r.cases)
          setDrops(r.drops ?? [])
          setCasesAt(r.refreshAt ?? '')
          setOfDayPct(r.ofDayPct ?? 30)
        }),
      )
      .catch((e) => {
        trackFailure('shop', e, { step: 'cases' })
        setCases((was) => was ?? [])
      })

  useEffect(() => {
    if (!on) return
    loadRules()
      .then((r) => startTransition(() => setRules(r)))
      .catch(() => setRules(null))
    if (!signedIn) return
    void useDaily.getState().load()
    void reloadShop().then((d) => {
      if (d) useShopGift.getState().seeWishes(d)
    })
    void reloadSets()
    void reloadCases()
    loadPlusEconomy()
      .then((p) => startTransition(() => setPlus(p)))
      .catch(() => setPlus(null))
    loadPackQuests()
      .then((r) => startTransition(() => setQuests(questsToShow(r))))
      .catch(() => setQuests([]))
  }, [on, signedIn])

  // Распродажа кончилась: сундуки возвращают прежнюю цену сразу, остальное перечитываем вразнобой — конец у всех в одну секунду.
  const sale = useShopSale()
  const hadSale = useRef(false)
  useEffect(() => {
    if (sale) return void (hadSale.current = true)
    if (!hadSale.current) return
    hadSale.current = false
    setCases((was) => was?.map(settleCase) ?? was)
    const id = window.setTimeout(() => {
      void reloadShop()
      void reloadCases()
    }, 500 + Math.random() * 5_000)
    return () => window.clearTimeout(id)
  }, [sale])

  useEffect(() => {
    setWeekly(null)
    setParcel(null)
    if (!on || !signedIn) return
    let current = true
    loadWeeklyAny()
      .then((result) => {
        if (!current) return
        setWeekly(result?.path ?? null)
        setParcel(result?.parcel ?? null)
      })
      .catch((error) => {
        if (current) trackFailure('shop', error, { step: 'weekly' })
      })
    return () => { current = false }
  }, [on, signedIn, who])

  useEffect(() => {
    if (!on || !signedIn) return
    const reload = () => {
      // Сбой сети не прячет задание посреди шага: остаётся то, что было видно.
      // The same answer on every window focus keeps the old object, so the shop does not redraw.
      loadTelegramReward()
        .then((r) => startTransition(() => setTelegram((was) => keepSame(was, r))))
        .catch(noted('shop-tasks'))
      loadDiscordReward()
        .then((r) => startTransition(() => setDiscord((was) => keepSame(was, r))))
        .catch(noted('shop-tasks'))
    }
    reload()
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [on, signedIn])

  useEffect(() => {
    if (!on || !signedIn) return
    const refresh = () => void refreshMoney()
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [on, signedIn])

  useEffect(() => {
    if (!on || !signedIn) return
    return onRealtime('account', () => void loadPlusEconomy().then(setPlus).catch(() => undefined))
  }, [on, signedIn])

  useEffect(() => () => window.clearTimeout(bumpTimer.current), [])

  useEffect(() => {
    if (signedIn && day) shopMemo = { who, day, sets, setsAt, cases, drops, casesAt, ofDayPct }
  }, [signedIn, who, day, sets, setsAt, cases, drops, casesAt, ofDayPct])

  const balance = day?.balance ?? 0
  useEffect(() => {
    if (day) setRubyBalance(day.balance)
  }, [day?.balance])
  /** Уровень подписки: из магазина, иначе из экрана подписки. */
  const tier: ShopTier = day?.plusTier !== undefined ? day.plusTier : plus?.active ? plus.tier ?? 'PLUS' : day?.plus ? 'PLUS' : null
  useEffect(() => {
    if (day || plus) usePlus.getState().setTier(tier)
  }, [tier, !!day, !!plus])

  const scrollTo = (id: string) => window.setTimeout(() => void mountShopSection(id).then(() => jumpToSection(() => document.getElementById(id), id)), 80)
  // Пакеты рубинов живут на вкладке «Рубины»: якорь переключает вкладку (Rubies.tsx), эффект ниже докручивает (ревью 16.12)
  const toPacks = () => openRubyTopup()
  /** Осколки не продаются: их дают задания пропуска. */
  const toTasks = () => scrollTo(passBlock()?.id ?? 'shop-tasks')

  // Прокрутка по просьбе снаружи («Пополнить», «Задания») — один раз, потом якорь сбрасывается.
  useEffect(() => {
    if (!on || !day || anchor === 'today') return
    scrollTo(anchor === 'rubies' ? 'shop-rubies' : anchor === 'progress' ? 'shop-tasks' : passBlock()?.id ?? 'shop-pass')
    useShopGift.getState().setTab('today')
  }, [on, anchor, !!day])

  /** Бонус забран: рубины — сразу в шапку, счётчик подпрыгивает. */
  const lastClaim = useRef<typeof claimed>(null)
  useEffect(() => {
    if (!claimed || claimed === lastClaim.current) return
    lastClaim.current = claimed
    const got = claimed.granted ?? []
    const rub = got.reduce((n, g) => n + (g.kind === 'RUBIES' ? g.amount : 0), 0)
    if (rub) setDay((d) => (d ? { ...d, balance: d.balance + rub } : d))
    if (got.some((g) => g.kind === 'CHEST')) void useDaily.getState().load()
    window.clearTimeout(bumpTimer.current)
    bumpTimer.current = window.setTimeout(() => {
      setBump(rub > 0)
      bumpTimer.current = window.setTimeout(() => setBump(false), 600)
    }, 400)
  }, [claimed])

  /** Не хватает рубинов: окно выбора пакета под эту нехватку (вместо прокрутки к ряду). */
  const short = (price: number, result: ReturnType<typeof purchaseFlow>, need: Partial<PackNeed> = {}) => {
    if (price <= balance) return false
    result(false, 'insufficient')
    openPackNeed({ target: price, from: need.from ?? 'shortfall', item: need.item, title: need.title })
    return true
  }

  const balanceRef = useRef(balance)
  balanceRef.current = balance

  /** Подарок другу: цена — из ответа службы (личные скидки дарящего не действуют), повтор нажатия не списывает дважды. */
  const giftTo = async (item: ItemRef, source: ShopSource, friend: GiftTarget) => {
    let quote: GiftQuote
    try {
      quote = await giftQuote(item.code)
    } catch (e) {
      showToast(apiErrorText(e, t('Не удалось узнать цену подарка')), 'error')
      return
    }
    if (quote.price > balanceRef.current) {
      openPackNeed({ target: quote.price, from: 'gift', title: item.name })
      return
    }
    const requestId = newRequestId()
    let note = ''
    openSheet({
      kind: 'gift',
      name: t('Подарить «{item}» другу {nick}', { item: item.name, nick: friend.nickname }),
      tone: RARITY_TONE[item.rarity],
      art: <ItemShot item={item} big />,
      confirm: <BuyLabel verb={t('Подарить за')} price={quote.price} />,
      note: <GiftNote onChange={(text) => (note = text)} />,
      run: async () => {
        try {
          const res = await giftShopItem(item.code, friend.userId, source, requestId, note)
          setDay((d) => (d ? { ...d, balance: res.balance } : d))
          showToast(t('Подарок отправлен {name}', { name: res.to?.nickname || friend.nickname }), 'ok')
          return null
        } catch (e) {
          const text = apiErrorText(e, t('Не удалось подарить. Попробуй ещё раз'))
          showToast(text, 'error')
          if (text === t('Не хватает рубинов')) openPackNeed({ target: quote.price, from: 'gift', title: item.name })
          throw e
        }
      },
    })
  }

  const doGift = (item: ItemRef, source: ShopSource) => {
    if (!signedIn) return showLogin()
    openGiftPicker(item.name, (friend) => void giftTo(item, source, friend))
  }

  /** Своя вещь витрины: то же окно, главная кнопка «Надеть», рядом «Подарить». */
  const doOwned = (card: ShopCard, source: ShopSource) =>
    openSheet({
      kind: 'item_owned',
      name: card.item.name,
      tone: RARITY_TONE[card.item.rarity],
      art: <ItemStage item={card.item} />,
      confirm: t('Надеть'),
      wear: 'on',
      gift: () => doGift(card.item, source),
      run: async () => {
        wearItems([card.item])
        return null
      },
    })

  /** Расцветки вещи из каталога: первая — та, что на карточке витрины, остальные — по своей цене. */
  const colorwaysOf = async (code: string): Promise<CosmeticItem[]> => {
    const base = code.split('~')[0]
    const catalog = await loadCosmeticCatalog().catch(() => null)
    return (catalog?.items ?? []).filter((c) => c.baseId === base)
  }

  /** Вещь только из ящиков: окно с вещью, главная кнопка ведёт в окно её ящика. Цены и подарка нет. */
  const doChestItem = (item: ItemRef, chest: string) =>
    openSheet({
      kind: 'chest',
      name: item.name,
      tone: RARITY_TONE[item.rarity],
      art: <ItemStage item={item} />,
      confirm: (
        <>
          <PxIcon name="chest" size={18} />
          {t('Открыть сундук')}
        </>
      ),
      tryCode: item.code,
      run: async () => {
        openChest(chest)
        return null
      },
    })

  /** Вещь витрины: окно с вещью на игроке, после оплаты — вспышка и «Надеть». */
  // Пока тянем расцветки и цену службы, карточка занята: без этого нажатие молчало секунды, и вещь жали повторно.
  const doBuy = async (shown: ShopCard, source: ShopSource, after?: () => void) => {
    if (!signedIn) return showLogin()
    setBusy(shown.item.code)
    try {
      await doBuyInner(shown, source, after)
    } finally {
      setBusy((b) => (b === shown.item.code ? '' : b))
    }
  }

  const doBuyInner = async (shown: ShopCard, source: ShopSource, after?: () => void) => {
    if (!signedIn) return showLogin()
    if (shown.owned) return doOwned(shown, source)
    // Реликвия и «только из ящиков» не продаются: в окне вместо «Купить» — «Открыть сундук» (владелец 20.12.2026).
    const chest = chestOf(shown.item)
    if (chest !== null) return doChestItem(shown.item, chest)
    // Другие расцветки и всё, что покупается из гардероба, стоят столько, сколько скажет служба
    // (shop/quote): её число она же примет в expect. Своей формулы скидок здесь нет.
    const ways = await colorwaysOf(shown.item.code)
    const others = ways.filter((w) => w.id !== shown.item.code).map((w) => w.id)
    const ask = source === 'wardrobe' ? [shown.item.code, ...others] : others
    const answer = ask.length ? await quoteWardrobeWhy(ask).catch(() => null) : { prices: new Map<string, number | null>(), why: new Map<string, QuoteWhy>() }
    const shelves = shelfOffers(day)
    const offers = answer ? new Map([...answer.prices].map(([code, price]) => [code, cheapest(shelves, code, price)] as const)) : null
    let card = shown
    let from = source
    if (source === 'wardrobe') {
      if (!offers) {
        showToast(t('Не удалось узнать цену, попробуй ещё раз'), 'error')
        return
      }
      const best = offers.get(shown.item.code)
      if (!best) {
        const reason = answer?.why.get(shown.item.code)
        showToast(
          reason === 'owned' ? t('Уже есть у тебя') : reason === 'calendar' ? t('Только в календаре') : reason === 'off' ? t('Снята с продажи') : t('Эта вещь уже твоя или снята с продажи'),
          'error',
        )
        void reloadShop()
        return
      }
      card = { ...shown, price: best.price }
      from = best.source
    }
    if (!payablePrice(card.price)) {
      showToast(t('Цена этой вещи ещё не пришла — обновляю магазин'), 'error')
      void reloadShop()
      return
    }
    const result = purchaseFlow('item', card.item.code, card.price, 'rubies')
    // «Ещё к этому» ищется, пока человек читает окно; не нашлось — кнопки нет.
    const nearby = relatedCard(card.item.code, offerBases(day)).catch(() => null)
    const moreOf = async (got: ItemRef) => {
      const near = await (got.code === card.item.code ? nearby : relatedCard(got.code, offerBases(day)).catch(() => null))
      return near ? { more: { label: t('Ещё к этому'), onClick: () => void doBuy(near[0], near[1]) } } : {}
    }
    // Герой на экране — вещь летит к нему и садится, «Ещё к этому» приходит следом; иначе результат показывает само окно.
    const settle = async (got: ItemRef): Promise<SheetDone | null> => {
      const more = moreOf(got)
      if (playBuyMoment({ items: [got], more: more.then((x) => ('more' in x && x.more ? { label: t('Ещё к этому'), run: x.more.onClick } : null)).catch(() => null) })) return null
      return { onWear: () => wearItems([got]), ...(await more) }
    }
    // Не хватает рубинов — «Докупить 40 рубинов за 100 ₽»: одна оплата, служба докупает рубины и сразу покупает вещь.
    // Сумму и остаток даёт служба (gapPay); без её ответа — пакет, который она возьмёт сама; не рубли — окно пакетов.
    const gaps = new Map<string, GapOffer>()
    const lacks = [{ code: card.item.code, price: card.price, source: from }, ...others.map((code) => ({ code, price: offers?.get(code)?.price ?? 0, source: offers?.get(code)?.source ?? 'wardrobe' }))].filter((x) => x.price > balanceRef.current)
    await Promise.all(
      lacks.map(async (x) => {
        const gap = await loadGap({ code: x.code, source: x.source })
        if (gap?.offer && gap.price === x.price) gaps.set(x.code, gap.offer)
      }),
    )
    // Цена до скидки: у карточки витрины её дала служба, у вещи каталога — каталог. Число покупки сюда не входит, его называет служба.
    const list = (await loadCosmeticCatalog().catch(() => null))?.items ?? []
    const cutOf = (item: ItemRef, price: number, from: ShopSource) => {
      if (from === source && item.code === card.item.code && from !== 'wardrobe') return cardCut(card)
      return quoteCut(list.find((x) => x.id === item.code), price)
    }
    // Скидка кончилась, пока окно было открыто: служба отказала и ничего не списала. То же окно встаёт с новой ценой, платят вторым нажатием.
    const repriced = async (e: unknown, item: ItemRef, price: number): Promise<boolean> => {
      if (!movedItemPrice(e)) return false
      const now = (await quoteWardrobeWhy([item.code]).catch(() => null))?.prices.get(item.code)
      if (!now || now === price) return false
      result(false, 'cancel')
      showToast(t('Цена изменилась — проверь и подтверди'), 'error')
      void reloadShop()
      await doBuy({ ...shown, item, price: now, basePrice: now, discountPct: 0 }, 'wardrobe', after)
      return true
    }
    const view = (item: ItemRef, price: number, from: ShopSource) => {
      const cut = cutOf(item, price, from)
      const short = Math.max(0, price - balanceRef.current)
      const offer = gaps.get(item.code)
      const own = packGap(day?.packs ?? [], short)
      const pack = own?.pack ?? null
      const packSum = own?.sum ?? null
      const sum = offer?.sum ?? packSum
      const left = offer ? offer.left : pack ? balanceRef.current + pack.rubies - price : null
      const held = heldPay(item.code)
      return {
      name: item.name,
      tone: RARITY_TONE[item.rarity],
      price,
      was: cut?.was,
      gap: short && sum ? { short, track: short * 2 > price ? 'buy_gap_card' : 'buy_gap_topup', packs: () => openPackNeed({ target: price, from: 'item', title: item.name }) } : undefined,
      art: (
        <>
          <ItemStage item={item} />
          {cut ? <span className="sv-corner"><OffBadge pct={cut.pct} /></span> : <PriceRiseTag rise={item.priceRise} corner />}
        </>
      ),
      confirm: held ? t('Продолжить оплату') : short && sum ? <GapLabel short={short} sum={sum} /> : <BuyLabel price={price} />,
      tryCode: item.code,
      gift: () => doGift(item, from),
      // Не хватает рубинов: здесь платят деньгами за пакет, значит, и код автора нужен здесь.
      extra: sum && !held ? <AuthorCodeField /> : undefined,
      run: async () => {
        if (held && price > balanceRef.current) {
          usePayQr.getState().open(held)
          return null
        }
        if (price > balanceRef.current) {
          await beforePayment()
          let start: Awaited<ReturnType<typeof payItem>> = null
          try {
            start = offer ? await payGap({ code: item.code, source: from }, price) : pack ? await payItem(item.code, from, pack.code) : null
          } catch (e) {
            if (await repriced(e, item, price)) return null
            result(false, 'error', e)
            showToast(apiErrorText(e, err()), 'error')
            throw e
          }
          if (!start) {
            result(false, 'insufficient')
            openPackNeed({ target: price, from: 'item', title: item.name })
            return null
          }
          if (start.status === 'topup') {
            // Закрыл оплату — окно этой же вещи возвращается с «Продолжить оплату».
            const back = () => reopen(item.code)
            const how = await startPay(start, { code: item.code, name: item.name, art: <ItemShot item={item} chip={false} />, left, back })
            if (!how) {
              result(false, 'error')
              return null
            }
            result(false, 'checkout')
            track('pay_item_open', { item: item.code, pack: offer?.pack ?? pack?.code ?? '', kopecks: start.amountKopecks, gap: !!offer })
            watchPay(
              start.topupId,
              start.amountKopecks,
              () => {
                track('pay_item_done', { item: item.code })
                void refreshMoney()
                void reloadShop()
                if (!playBuyMoment({ items: [item] })) showToast(t('Вещь твоя: {item}', { item: item.name }), 'ok', undefined, { label: t('Надеть'), run: () => wearItems([item]) })
              },
              (paid) => {
                if (!paid || !cut) return showToast(t('Оплата не прошла'), 'error')
                // Деньги дошли после конца скидки: вещь по прежней цене не продана, докупленные рубины у человека.
                void refreshMoney()
                void reloadShop()
                showToast(t('Скидка кончилась, рубины на балансе'), 'ok')
              },
            )
            if (how === 'browser') showToast(t('Оплати в браузере — вещь придёт сама'), 'ok')
            return null
          }
          result(true)
          void refreshMoney()
          if (start.balance !== undefined) setDay((d) => (d ? { ...d, balance: start.balance ?? d.balance } : d))
          void reloadShop()
          after?.()
          return settle(item)
        }
        setBusy(item.code)
        try {
          const res = await buyShopCard(item.code, from, undefined, price)
          result(true)
          setDay((d) => (d ? { ...d, balance: res.balance } : d))
          void reloadShop()
          after?.()
          const got = res.granted[0] ?? item
          return settle(got)
        } catch (e) {
          if (await repriced(e, item, price)) return null
          result(false, 'error', e)
          showToast(apiErrorText(e, err()), 'error')
          throw e
        } finally {
          setBusy('')
        }
      },
    }
    }
    // Расцветка карточки — по коду; если в каталоге её нет под этим кодом, карточкой считается первая.
    // Расцветка без цены службы (не продаётся, уже куплена, служба не ответила) в окно не попадает.
    // Окно открывается на нажатой расцветке (toneAt), а не на первой из каталога (sheetTones.ts).
    const { tones, toneAt } = itemTones(
      ways,
      card.item.code,
      (w) => offers?.get(w.id)?.price ?? null,
      (w, price) => {
        if (price === null) return { color: w.variants?.[0]?.color ?? null, title: w.name, view: () => view(card.item, card.price, from) }
        const item = { ...card.item, code: w.id, name: w.name, rarity: (w.rarity as ItemRef['rarity'] | undefined) ?? card.item.rarity, preview: w.preview ?? card.item.preview }
        return { color: w.variants?.[0]?.color ?? null, title: w.name, view: () => view(item, price, offers?.get(w.id)?.source ?? 'wardrobe') }
      },
    )
    const show = (at: number) =>
      openSheet({
        kind: 'item',
        ...view(card.item, card.price, from),
        onCancel: () => result(false, 'cancel'),
        tones,
        toneAt: at,
      })
    /** Оплату закрыли: то же окно на той же расцветке. */
    const reopen = (code: string) => show(Math.max(0, tones?.findIndex((x) => x.view().tryCode === code) ?? 0))
    show(toneAt)
  }

  /**
   * Эффект убийства или серии: окно с живой петлёй, после покупки — «Надеть». Не хватает рубинов — та же докупка
   * одним нажатием, а эффект покупается сам, когда они придут.
   */
  const pendingFx = useRef<{ fx: EffectGoods; at: number } | null>(null)
  const settleFx = async (fx: EffectGoods): Promise<SheetDone> => {
    const res = await buyEffect(fx.code, fx.price)
    setDay((d) => (d ? { ...d, balance: res.balance } : d))
    window.dispatchEvent(new Event(EFFECTS_CHANGED))
    return {
      onWear: () =>
        void equipEffect(fx.kind, fx.code)
          .then(() => window.dispatchEvent(new Event(EFFECTS_CHANGED)))
          .catch((e) => showToast(apiErrorText(e, err()), 'error')),
    }
  }
  const doBuyFx = (fx: EffectGoods) => {
    if (!signedIn) return showLogin()
    const result = purchaseFlow('effect', fx.code, fx.price, 'rubies')
    const art = (
      <>
        <EffectStage kind={fx.kind} card={fx} />
        {fx.cut ? <span className="sv-corner"><OffBadge pct={fx.cut.pct} /></span> : null}
      </>
    )
    const packs = () => openPackNeed({ target: fx.price, from: 'effect', title: fx.name })
    const ask = () => {
      const short = Math.max(0, fx.price - balanceRef.current)
      const own = packGap(day?.packs ?? [], short)
      const held = heldPay(fx.code)
      openSheet({
        kind: 'effect',
        name: fx.name,
        tone: RARITY_TONE[fx.rarity],
        art,
        note: fx.note ? <p className="bs-since">{t(fx.note)}</p> : undefined,
        price: fx.price,
        was: fx.cut?.was,
        gap: own ? { short, track: 'buy_gap_effect', packs } : undefined,
        confirm: held ? t('Продолжить оплату') : own ? <GapLabel short={short} sum={own.sum} /> : <BuyLabel price={fx.price} />,
        onCancel: () => result(false, 'cancel'),
        run: async () => {
          if (held && short) {
            usePayQr.getState().open(held)
            return null
          }
          if (short && !own) {
            result(false, 'insufficient')
            packs()
            return null
          }
          setBusy('fx:' + fx.code)
          try {
            if (!short) {
              const done = await settleFx(fx)
              result(true)
              return done
            }
            await beforePayment()
            const start = await payPack(own!.pack.code)
            const arrived = () => {
              pendingFx.current = { fx, at: Date.now() }
              void refreshMoney()
              void reloadShop()
            }
            if (start.status === 'bought') {
              arrived()
              return null
            }
            const how = await startPay(start, { code: fx.code, name: fx.name, art, left: balanceRef.current + own!.pack.rubies - fx.price, back: ask })
            if (!how) {
              result(false, 'error')
              return null
            }
            result(false, 'checkout')
            track('pay_item_open', { item: fx.code, pack: own!.pack.code, kopecks: start.amountKopecks, gap: false })
            watchPay(
              start.topupId,
              start.amountKopecks,
              () => {
                track('pay_item_done', { item: fx.code })
                arrived()
              },
              () => showToast(t('Оплата не прошла'), 'error'),
            )
            if (how === 'browser') showToast(t('Оплати в браузере — вещь придёт сама'), 'ok')
            return null
          } catch (e) {
            result(false, 'error', e)
            showToast(apiErrorText(e, err()), 'error')
            // Скидка кончилась при открытом окне: полки эффектов перечитывают цены.
            if (movedItemPrice(e)) window.dispatchEvent(new Event(EFFECTS_CHANGED))
            throw e
          } finally {
            setBusy('')
          }
        },
      })
    }
    ask()
  }
  /** Рубины пришли — эффект, ради которого платили, покупается сам. */
  useEffect(() => {
    const p = pendingFx.current
    if (!p || !day) return
    if (Date.now() - p.at > 600_000) {
      pendingFx.current = null
      return
    }
    if (balance < p.fx.price) return
    pendingFx.current = null
    settleFx(p.fx)
      .then((done) => showToast(t('Вещь твоя: {item}', { item: p.fx.name }), 'ok', undefined, { label: t('Надеть'), run: () => done.onWear?.() }))
      .catch((e) => showToast(apiErrorText(e, err()), 'error'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balance, !!day])

  /** Набор: окно с набором на игроке, после оплаты — вспышка и «Надеть». */
  const doBuySet = (set: SetView, way: SetColorwayView) => {
    if (!signedIn) return showLogin()
    if (!payablePrice(way.price)) {
      showToast(t('Цена набора ещё не пришла — обновляю магазин'), 'error')
      void reloadSets()
      return
    }
    const result = purchaseFlow('bundle', set.id + (way.name ? '~' + way.name : ''), way.price, 'rubies')
    // «Новогодний набор»: на фигуре из каждого места одна вещь, купить и получить — все.
    const all = wornOf(set, way)
    const key = setKey(set, way)
    const art = <ShopStage on items={all} />
    const packs = () => openPackNeed({ target: way.price, from: 'set', title: set.title })
    const ask = async () => {
      const short = Math.max(0, way.price - balanceRef.current)
      const target = { setId: set.id, ...(way.name ? { colorway: way.name } : {}) }
      // Цену недостающего даёт служба; старая служба наборов не знает или опыт выключен — тот же пакет, что у вещи.
      const quote = short ? await loadGap(target) : null
      const offer = quote?.offer && quote.price === way.price ? quote.offer : null
      const own = packGap(day?.packs ?? [], short)
      const held = heldPay(key)
      const sum = offer?.sum ?? own?.sum
      const left = offer ? offer.left : own ? balanceRef.current + own.pack.rubies - way.price : null
      openSheet({
        kind: 'set',
        name: set.title,
        tone: THEME_TONE[set.theme],
        art,
        price: way.price,
        gap: short && sum ? { short, track: 'buy_gap_set', packs } : undefined,
        confirm: held ? t('Продолжить оплату') : short && sum ? <GapLabel short={short} sum={sum} /> : <BuyLabel price={way.price} />,
        extra: short && sum && !held ? <AuthorCodeField /> : undefined,
        onCancel: () => result(false, 'cancel'),
        run: async () => {
          if (held && short) {
            usePayQr.getState().open(held)
            return null
          }
          if (short && !sum) {
            result(false, 'insufficient')
            packs()
            return null
          }
          setBusy(set.id)
          try {
            if (!short) {
              const done = await settleSet(set, way)
              result(true)
              return done
            }
            await beforePayment()
            const start = offer ? await payGap(target, way.price) : await payPack(own!.pack.code)
            // Докупка службы покупает набор сама; рубины пакетом пришли на счёт — набор покупается, как только они видны.
            const arrived = () => {
              if (!offer) pendingSet.current = { set, way, at: Date.now() }
              void refreshMoney()
              void reloadSets()
              void reloadShop()
              if (offer && !playBuyMoment({ items: all, from: set.id })) showToast(t('Вещь твоя: {item}', { item: set.title }), 'ok', undefined, { label: t('Надеть'), run: () => wearItems(all) })
            }
            if (start.status === 'bought') {
              result(true)
              arrived()
              return null
            }
            const how = await startPay(start, { code: key, name: set.title, art, left, back: () => void ask() })
            if (!how) {
              result(false, 'error')
              return null
            }
            result(false, 'checkout')
            track('pay_item_open', { item: key, pack: offer?.pack ?? own?.pack.code ?? '', kopecks: start.amountKopecks, gap: !!offer })
            watchPay(
              start.topupId,
              start.amountKopecks,
              () => {
                track('pay_item_done', { item: key })
                arrived()
              },
              () => showToast(t('Оплата не прошла'), 'error'),
            )
            if (how === 'browser') showToast(t('Оплати в браузере — вещь придёт сама'), 'ok')
            return null
          } catch (e) {
            result(false, 'error', e)
            showToast(apiErrorText(e, err()), 'error')
            void reloadSets()
            throw e
          } finally {
            setBusy('')
          }
        },
      })
    }
    void ask()
  }
  const settleSet = async (set: SetView, way: SetColorwayView): Promise<SheetDone | null> => {
    const all = wornOf(set, way)
    const res = await buySet(set.id, way.name, way.price)
    setDay((d) => (d ? { ...d, balance: res.balance } : d))
    void reloadSets()
    void reloadShop()
    if (playBuyMoment({ items: all, from: set.id })) return null
    return { onWear: () => wearItems(all) }
  }
  /** Рубины за пакет пришли — набор, ради которого платили, покупается сам. */
  const pendingSet = useRef<{ set: SetView; way: SetColorwayView; at: number } | null>(null)
  useEffect(() => {
    const p = pendingSet.current
    if (!p || !day) return
    if (Date.now() - p.at > 600_000) {
      pendingSet.current = null
      return
    }
    if (balance < p.way.price) return
    pendingSet.current = null
    settleSet(p.set, p.way)
      .then((done) => done && showToast(t('Вещь твоя: {item}', { item: p.set.title }), 'ok', undefined, { label: t('Надеть'), run: () => done.onWear?.() }))
      .catch((e) => showToast(apiErrorText(e, err()), 'error'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balance, !!day])
  const doWearSet = (set: SetView, way: SetColorwayView) => wearItems(wornOf(set, way))

  /**
   * «Забрать образ» из примерочной: цены даёт служба (shop/quote), не хватает рубинов — то же окно пополнения, что у вещи;
   * подтверждение одно на весь образ, а платит он по вещам тем же buyShopCard, что и одна вещь (частичная неудача не отменяет купленное).
   */
  const pendingLook = useRef<{ list: Tried[]; at: number } | null>(null)
  const doBuyLook = async (list: Tried[]) => {
    if (!signedIn) return showLogin()
    const answer = await quoteWardrobeWhy(list.map((x) => x.item.code)).catch(() => null)
    if (!answer) return void showToast(t('Не удалось узнать цену, попробуй ещё раз'), 'error')
    const shelves = shelfOffers(day)
    const offerOf = (x: Tried) => cheapest(shelves, x.item.code, answer.prices.get(x.item.code))
    const bill = list.filter((x) => offerOf(x))
    const skipped = list.filter((x) => !bill.includes(x))
    const why = (x: Tried) => {
      const r = answer.why.get(x.item.code)
      return r === 'owned' ? t('уже твоя') : r === 'calendar' ? t('только в календаре') : t('снята с продажи')
    }
    if (!bill.length) {
      showToast(t('Не куплено: {items}', { items: skipped.map((x) => x.item.name + ' (' + why(x) + ')').join(', ') }), 'error')
      void reloadShop()
      return
    }
    const cardOf = (x: Tried) => liveOffer(day, x.item.code, offerOf(x)?.source)
    // Одна вещь с полки дня: то же окно, что у кнопки на её карточке.
    const lone = list.length === 1 ? cardOf(bill[0]!) : null
    if (lone) return doBuy(lone[0], lone[1])
    const priceOf = (x: Tried) => offerOf(x)?.price ?? 0
    const total = bill.reduce((sum, x) => sum + priceOf(x), 0)
    const catalog = (await loadCosmeticCatalog().catch(() => null))?.items ?? []
    const cuts = bill.map((x) => {
      const card = cardOf(x)
      return card ? cardCut(card[0]) : quoteCut(catalog.find((c) => c.id === x.item.code), priceOf(x))
    })
    const cut = cuts.every(Boolean) ? { was: cuts.reduce((sum, c) => sum + c!.was, 0), pct: cuts[0]!.pct } : null
    if (!payablePrice(total)) return void showToast(t('Цена этой вещи ещё не пришла — обновляю магазин'), 'error')
    const result = purchaseFlow('bundle', 'look:' + bill.length, total, 'rubies')
    // Не хватает на весь образ: сразу пополнение на недостающую сумму, после оплаты покупка стартует сама (см. эффект ниже).
    if (short(total, result, { from: 'set', title: t('Образ') })) {
      pendingLook.current = { list: bill, at: Date.now() }
      return
    }
    const all = bill.map((x) => x.item)
    openSheet({
      kind: 'set',
      name: bill.length === 1 ? all[0]!.name : t('Купить {n} вещей за {price}', { n: bill.length, price: total.toLocaleString('ru-RU') }),
      art: (
        <>
          {all.length === 1 ? <ItemStage item={all[0]!} /> : <ShopStage on loader still={<ItemShot item={all[0]!} big chip={false} still />} items={all} />}
          {cut ? <span className="sv-corner"><OffBadge pct={cut.pct} /></span> : null}
        </>
      ),
      ...(cut ? { price: total, was: cut.was } : null),
      confirm: <BuyLabel price={total} />,
      onCancel: () => result(false, 'cancel'),
      run: async () => {
        setBusy('look')
        const got: ItemRef[] = []
        const failed: { name: string; why: string }[] = skipped.map((x) => ({ name: x.item.name, why: why(x) }))
        const moved: Tried[] = []
        let left = balanceRef.current
        try {
          // Покупка по одной вещи тем же buyShopCard: упала одна — остальные идут дальше, купленное не трогаем.
          for (const x of bill) {
            try {
              const res = await buyShopCard(x.item.code, offerOf(x)?.source ?? 'wardrobe', undefined, priceOf(x))
              got.push(res.granted[0] ?? x.item)
              left = res.balance
            } catch (e) {
              if (movedItemPrice(e)) moved.push(x)
              failed.push({ name: x.item.name, why: apiErrorText(e, err()) })
            }
          }
          // Скидка кончилась, пока окно было открыто: ничего не куплено и не списано — окно встаёт с новой ценой.
          if (moved.length && !got.length) {
            result(false, 'cancel')
            showToast(t('Цена изменилась — проверь и подтверди'), 'error')
            void reloadShop()
            await doBuyLook(moved)
            return null
          }
          result(got.length > 0, got.length ? undefined : 'error')
          setDay((d) => (d ? { ...d, balance: left } : d))
          useShopLook.getState().dropCodes(got.map((g) => g.code))
          void reloadShop()
          if (!failed.length && playBuyMoment({ items: got })) return null
          return {
            ...(got.length ? { onWear: () => wearItems(got) } : null),
            // Куплено всё — в окне сама вещь; список нужен, только если что-то не купилось.
            art: !failed.length ? (
              <ShopStage on items={got} />
            ) : (
              <div className="tt-sum" role="status">
                {got.length ? (
                  <p>
                    <b>{t('Куплено')}</b>: {got.map((g) => g.name).join(', ')}
                  </p>
                ) : null}
                {failed.length ? (
                  <p className="bad">
                    <b>{t('Не куплено')}</b>: {failed.map((f) => f.name + ' (' + f.why + ')').join(', ')}
                  </p>
                ) : null}
              </div>
            ),
          }
        } finally {
          setBusy('')
        }
      },
    })
  }
  // Пополнение покрыло образ — запускаем покупку сами.
  useEffect(() => {
    const p = pendingLook.current
    if (!p || !day) return
    if (Date.now() - p.at > 600_000) {
      pendingLook.current = null
      return
    }
    const need = p.list.reduce((sum, x) => sum + x.price, 0)
    if (balance < need) return
    pendingLook.current = null
    void doBuyLook(p.list)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balance, !!day])
  useEffect(() => {
    setLookBuyer((list) => void doBuyLook(list))
    return () => setLookBuyer(null)
  })

  /**
   * Ящик: оверлей открытия сам шлёт запрос; бесплатный первый — так же.
   */
  /**
   * На сундук не хватает рубинов: одно окно «Докупить 1 600 рубинов за 229 ₽», после оплаты сундук открывается сам.
   * Выбор из девяти пакетов остался второй кнопкой: на нём из 1 520 нажатий вышло 5 покупок (21.12.2026).
   */
  const doCaseGap = async (c: CaseView, mode: CaseMode, price: number, result: ReturnType<typeof purchaseFlow>, how: CaseHow) => {
    const lack = price - balanceRef.current
    const packs = () => {
      pendingCase.current = { c, mode, at: Date.now() }
      openPackNeed({ target: price, from: 'case', title: c.title })
    }
    if (how === 'packs') {
      result(false, 'insufficient')
      return packs()
    }
    setBusy(c.id)
    const gap = await loadGap({ caseId: c.id, count: caseCountOf(mode) }).finally(() => setBusy((b) => (b === c.id ? '' : b)))
    const offer = gap?.offer && gap.price === price ? gap.offer : null
    const own = packGap(day?.packs ?? [], lack)
    const pack = own?.pack ?? null
    const sum = offer?.sum ?? own?.sum
    const left = offer ? offer.left : pack ? balanceRef.current + pack.rubies - price : null
    if (!sum) {
      result(false, 'insufficient')
      return packs()
    }
    const pay = async (): Promise<SheetDone | null> => {
      const held = heldPay(c.id)
      if (held) {
        usePayQr.getState().open(held)
        return null
      }
      await beforePayment()
      let start: Awaited<ReturnType<typeof payItem>> = null
      try {
        start = offer ? await payGap({ caseId: c.id, count: caseCountOf(mode) }, price) : pack ? await payPack(pack.code) : null
      } catch (e) {
        result(false, 'error', e)
        showToast(apiErrorText(e, err()), 'error')
        throw e
      }
      if (!start) {
        result(false, 'insufficient')
        packs()
        return null
      }
      // Рубины пришли пакетом — сундук откроет ожидание баланса; куплен этой же оплатой — открываем с её номером.
      const paidAs = paidCase(start)
      const arrived = () => {
        void refreshMoney()
        if (offer) {
          caseResult.current = result
          setOpening({ ...c, mode, paidAs })
          void reloadShop()
          return
        }
        pendingCase.current = { c, mode, at: Date.now() }
        void reloadShop()
      }
      if (start.status === 'bought') {
        arrived()
        return null
      }
      const shown = await startPay(start, { code: c.id, name: c.title, art: <CaseStageArt view={c} size={96} />, left, chest: true, back: ask })
      if (!shown) {
        result(false, 'error')
        return null
      }
      result(false, 'checkout')
      track('pay_item_open', { item: 'case:' + c.id, pack: offer?.pack ?? pack?.code ?? '', kopecks: start.amountKopecks, gap: !!offer })
      watchPay(
        start.topupId,
        start.amountKopecks,
        () => {
          track('pay_item_done', { item: 'case:' + c.id })
          arrived()
        },
        () => showToast(t('Оплата не прошла'), 'error'),
      )
      if (shown === 'browser') showToast(t('Оплати в браузере — сундук откроется сам'), 'ok')
      return null
    }
    const ask = () =>
      openSheet({
        kind: 'case',
        name: c.title,
        art: <CaseStageArt view={c} size={210} />,
        price,
        gap: { short: lack, track: 'buy_gap_case', packs },
        confirm: heldPay(c.id) ? t('Продолжить оплату') : <GapLabel short={lack} sum={sum} />,
        extra: heldPay(c.id) ? undefined : <AuthorCodeField />,
        onCancel: () => result(false, 'cancel'),
        run: pay,
      })
    // Сумму уже показала кнопка окна сундука: второй раз не спрашиваем.
    if (how === 'pay') {
      setBusy(c.id)
      await pay().catch(() => undefined).finally(() => setBusy((b) => (b === c.id ? '' : b)))
      return
    }
    ask()
  }

  const doOpenCase = (c: CaseView, mode: CaseMode = 'one', how: CaseHow = 'ask') => {
    if (!signedIn) return showLogin()
    const shards = c.currency === 'shards'
    const price = casePriceOf(c, mode)
    const result = purchaseFlow('case', c.id + (mode === 'one' ? '' : ':' + mode), price, shards ? 'shards' : 'rubies')
    if (mode === 'free') {
      caseResult.current = result
      setOpening({ ...c, mode })
      return
    }
    if (shards) {
      if (workshop && price > workshop.shards) {
        result(false, 'insufficient')
        return toTasks()
      }
    } else if (price > balanceRef.current) {
      void doCaseGap(c, mode, price, result, how)
      return
    }
    // Ящик открывается сразу, без окна подтверждения: рубины списываются запросом открытия (владелец 20.12.2026).
    caseResult.current = result
    setOpening({ ...c, mode, paidAs: undefined })
  }

  const doWeekly = async (at: number) => {
    setBusy('weekly')
    try {
      const res = await claimWeeklyStep(at)
      setWeekly(res.path)
      setDay((d) => (d ? { ...d, balance: res.balance, shards: res.shards } : d))
      const g = res.granted
      if (g.kind === 'ITEM') showReward({ items: [entry(g.item)], onWear: () => wearItems([g.item]) })
      else showReward({ level: 'small', items: [{ name: t('Осколки'), icon: 'shard' }], title: '+' + g.amount })
    } catch (e) {
      trackFailure('shop', e, { step: 'action' })
      showToast(apiErrorText(e, err()), 'error')
    } finally {
      setBusy('')
    }
  }

  /**
   * «Проверить» у задания «подпишись / вступи». Исход возвращается экрану, а не
   * тостом: плитка сама показывает, что не так, рядом с кнопкой (26.10.2026).
   */
  const claimTask = async (kind: TaskKind): Promise<{ granted: boolean; amount: number } | { failure: TaskFailure }> => {
    const tg = kind === 'telegram'
    setBusy(kind)
    try {
      const res = await (tg ? claimTelegramReward() : claimDiscordReward())
      if (tg) setTelegram(res as TelegramReward)
      else setDiscord(res as DiscordReward)
      if (res.balance !== null) {
        const balance = res.balance
        setDay((d) => (d ? { ...d, balance } : d))
      }
      // Награду показывает сама плитка («Начислено» и +300), а счёт в шапке подпрыгивает:
      // отдельная плашка сверху повторяла бы то же самое второй раз.
      if (res.granted) {
        window.clearTimeout(bumpTimer.current)
        setBump(true)
        bumpTimer.current = window.setTimeout(() => setBump(false), 600)
      }
      return { granted: res.granted, amount: res.amount }
    } catch (e) {
      trackFailure('shop', e, { step: 'action' })
      // Сервер мог сам сказать «сначала привяжи»: свежий вид вернёт плитку на шаг привязки.
      if (tg) void loadTelegramReward().then(setTelegram).catch(noted('shop-tasks'))
      else void loadDiscordReward().then(setDiscord).catch(noted('shop-tasks'))
      return { failure: claimFailure(e) }
    } finally {
      setBusy('')
    }
  }

  const relinkTelegram = async (): Promise<boolean> => {
    setBusy('telegram')
    try {
      await unlinkTelegram()
      setTelegram((was) => (was ? { ...was, linked: false, linkedAs: null } : was))
      void loadTelegramReward().then(setTelegram).catch(noted('shop-tasks'))
      return true
    } catch (e) {
      trackFailure('shop', e, { step: 'tg_relink' })
      showToast(apiErrorText(e, t('Не получилось отвязать Telegram, попробуй ещё раз')), 'error')
      return false
    } finally {
      setBusy('')
    }
  }

  const doPackQuest = async (quest: PackQuest) => {
    setBusy('quest:' + quest.code)
    try {
      const res = await claimPackQuest(quest.code)
      setQuests((list) => list.map((q) => (q.code === res.quest.code ? res.quest : q)))
      const got = res.item
      if (got) showReward({ items: [entry(got)], onWear: () => wearItems([got]) })
    } catch (e) {
      trackFailure('shop', e, { step: 'action' })
      showToast(apiErrorText(e, err()), 'error')
    } finally {
      setBusy('')
    }
  }

  const giftPlus = (want: PlusTier) => {
    if (!signedIn) return showLogin()
    openProductGift(want === 'DIAMOND' ? t('PLUS Diamond на месяц') : t('PLUS на месяц'), { kind: 'PLUS', product: want })
  }

  // Generic entry compares the plans; an explicit choice goes straight to its terms.
  const doPlus = (want?: PlusTier) => showPlus(want ?? tier ?? 'PLUS', want ? 'term' : 'compare')
  // Настройки → «Тема лаунчера» → закрытый PLUS / Diamond: окно покупки здесь.
  const wantPlus = usePremiumTheme((st) => st.wantPlus)
  useEffect(() => {
    if (!on || !wantPlus || !day) return
    usePremiumTheme.setState({ wantPlus: null })
    doPlus(wantPlus)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, wantPlus, !!day])
  /** Свой тариф — продлить и управлять: экран подписки. */
  const doManage = () => {
    if (!signedIn) return showLogin()
    showPlus(tier ?? 'PLUS')
  }

  const doWalletTopUp = (s: MoneyShortfall) => {
    if (!signedIn) return showLogin()
    openTopup(s.topup)
    showToast(s.topup ? t('Пополни счёт на {sum} и вернись за пакетом', { sum: formatMoney(s.topup.amountMinor, s.topup.currency) }) : shortfallText(s), 'ok')
  }

  /**
   * Пакет: окно с мешком рубинов, после оплаты рубины досчитываются. `picked` —
   * покупка через окно выбора пакета: после успеха пишем pack_bought и, если
   * копили на вещь, предлагаем её купить, как только баланса хватит.
   */
  const doPack = async (pack: ShopPack & { item?: ItemRef | null }, art: string, promo: PackPromo | null = null, picked?: { recommended: boolean; target: number; item?: PackNeed['item'] }) => {
    if (!signedIn) return showLogin()
    const result = purchaseFlow('ruby_pack', pack.code, promo?.kopecks ?? pack.kopecks, 'kopecks')
    const quote = promo ? (isQuote(promo.quote) ? promo.quote : scaleQuote(rubyQuote(pack.code), pack.kopecks, promo.kopecks)) : rubyQuote(pack.code)
    // One-time offers (starter, second step, month) are sold to their owner only, the gift service has no such product.
    const giftable = !!day?.packs.some((p) => p.code === pack.code && !p.oneTime)
    let missing: MoneyShortfall | null = null
    if (affords(quote) === false) {
      await refreshMoney()
      missing = shortfallFor(quote)
    }
    // Не хватает денег: одна кнопка «Оплатить N ₽», а не «пополни на сайте, вернись и купи заново».
    // Службе без этой ручки (404) остаётся прежний путь через сайт.
    const payCurrency = accountCurrency()
    const payAsk =
      missing && missing.missingKopecks !== null && (payCurrency === 'RUB' || payCurrency === 'USD')
        ? payAmount(missing.missingKopecks, payCurrency, rubPerUsd())
        : null
    const oneStep = !!payAsk
    const priced = quote && isQuote(quote) && payAsk && quote.displayCurrency === payAsk.currency ? quote : null
    const fromBalance = priced && payAsk ? priced.priceMinor - payAsk.minor : 0
    const done = async (balanceAfter: number, from: number) => {
      result(true)
      if (promo) forgetPackPromo()
      setDay((d) => (d ? { ...d, balance: balanceAfter } : d))
      if (picked) {
        track('pack_bought', { pack: pack.code, recommended: picked.recommended, left: balanceAfter - picked.target })
        if (picked.item) pendingBuy.current = picked.item
      }
      // «Второй шаг» открывается первой оплатой: служба отдаёт его в свежей витрине, предлагаем прямо в окне с рубинами.
      const fresh = pack.code === 'second' ? null : await reloadShop()
      const second = fresh?.secondOffer
      return {
        rubies: { from, to: balanceAfter },
        ...(second
          ? {
              next: {
                label: t('{title}: {n} за {price}', {
                  title: second.title,
                  n: second.rubies.toLocaleString(intlTag()),
                  price: rubyPackPrice(second.code, second.kopecks) ?? '',
                }),
                onClick: () => void doPack(second, SECOND_ART),
              },
            }
          : {}),
      }
    }
    openSheet({
      kind: missing ? 'topup' : 'pack',
      art: (
        <span className="bs-pack">
          <PackArt src={art} size="lg" />
          <PackCount n={pack.rubies} />
        </span>
      ),
      name: pack.item ? t('{title} + {item}', { title: pack.title, item: pack.item.name }) : undefined,
      note:
        priced && payAsk && fromBalance > 0 ? (
          <dl className="bs-split">
            <div>
              <dt>{t('Цена')}</dt>
              <dd>{formatMoney(priced.priceMinor, priced.displayCurrency)}</dd>
            </div>
            <div>
              <dt>{t('С баланса')}</dt>
              <dd>{'\u2212' + formatMoney(fromBalance, payAsk.currency)}</dd>
            </div>
            <div className="is-due">
              <dt>{t('К оплате')}</dt>
              <dd>{formatMoney(payAsk.minor, payAsk.currency)}</dd>
            </div>
          </dl>
        ) : undefined,
      confirm: payAsk
        ? t('Оплатить {sum}', { sum: formatMoney(payAsk.minor, payAsk.currency) })
        : missing?.topup
          ? t('Пополнить {sum}', { sum: formatMoney(missing.topup.amountMinor, missing.topup.currency) })
          : ((promo ? quoteText(quote) : rubyPackPrice(pack.code, pack.kopecks)) ?? ''),
      giftWide: true,
      gift: giftable
        ? () => {
            result(false, 'cancel')
            openProductGift(t('{n} рубинов', { n: pack.rubies.toLocaleString(intlTag()) }), { kind: 'RUBIES', product: pack.code })
          }
        : undefined,
      extra: <PackCodeField key={promo?.code ?? ''} pack={pack.code} applied={promo} onApplied={(next) => void doPack(pack, art, next, picked)} />,
      onCancel: () => result(false, 'cancel'),
      run: async () => {
        await beforePayment()
        if (missing && !oneStep) {
          result(false, 'insufficient')
          doWalletTopUp(missing)
          return null
        }
        setBusy(pack.code)
        const from = balance
        try {
          if (oneStep) {
            const start = await payPack(pack.code, promo?.code).catch((e) => {
              if (/404|not found|нет такой|одним шагом/i.test(String((e as { message?: string })?.message ?? e))) return null
              throw e
            })
            if (!start) {
              result(false, 'insufficient')
              if (missing) doWalletTopUp(missing)
              return null
            }
            if (start.status === 'topup') {
              const how = await startPay(start)
              if (!how) {
                result(false, 'error')
                return null
              }
              result(false, 'checkout')
              track('pay_step_open', { pack: pack.code, kopecks: start.amountKopecks })
              if (picked?.item) pendingBuy.current = picked.item
              watchPay(
                start.topupId,
                start.amountKopecks,
                () => {
                  track('pay_step_done', { pack: pack.code })
                  if (promo) forgetPackPromo()
                  void refreshMoney()
                  void reloadShop().then((d) => {
                    if (!d) return
                    // «Второй шаг» открывается первой оплатой: после оплаты в браузере тот же следующий пакет, что и после оплаты с баланса.
                    const second = pack.code === 'second' ? null : d.secondOffer
                    if (!second) return showToast(t('Рубины пришли: {n}', { n: pack.rubies.toLocaleString(intlTag()) }), 'ok')
                    showToast(
                      t('Рубины пришли: {n}. Следом: {title}, {price}', {
                        n: pack.rubies.toLocaleString(intlTag()),
                        title: second.title,
                        price: rubyPackPrice(second.code, second.kopecks) ?? '',
                      }),
                      'ok',
                      undefined,
                      { label: t('Взять'), run: () => void doPack(second, SECOND_ART) },
                    )
                  })
                },
                () => showToast(t('Оплата не прошла'), 'error'),
              )
              if (how === 'browser') showToast(t('Оплати в браузере, рубины придут сами'), 'ok')
              return null
            }
            return await done(start.balance ?? (await reloadShop())?.balance ?? from, from)
          }
          const res = await buyPack(pack.code, promo?.code)
          return await done(res.balance, from)
        } catch (e) {
          const miss = moneyShortfall(e)
          result(false, miss ? 'insufficient' : 'error', e)
          if (miss) doWalletTopUp(miss)
          else showToast(apiErrorText(e, err()), 'error')
          throw e
        } finally {
          setBusy('')
        }
      },
    })
  }

  /** Мастерская «за осколки». */
  const [workshop, setWorkshop] = useState<Workshop | null>(null)
  useEffect(() => {
    if (!on || !signedIn) return
    let revision = 0
    const reload = () => {
      const mine = ++revision
      void loadWorkshop()
        .then((w) => {
          if (mine === revision) startTransition(() => setWorkshop(w))
        })
        .catch(() => {
          if (mine === 1 && mine === revision) setWorkshop(null)
        })
    }
    reload()
    window.addEventListener(SHARDS_CHANGED, reload)
    window.addEventListener(FRAGMENTS_CHANGED, reload)
    return () => {
      revision++
      window.removeEventListener(SHARDS_CHANGED, reload)
      window.removeEventListener(FRAGMENTS_CHANGED, reload)
    }
  }, [on, signedIn])
  /** Осколки → вещь целиком (осколочная линия): рубинами её не докупить. */
  const doCraft = (w: { item: ItemRef; cost: number }) => {
    if (!signedIn) return showLogin()
    if (workshop && w.cost > workshop.shards) {
      showToast(t('Не хватает осколков'), 'error')
      return toTasks()
    }
    const result = purchaseFlow('craft', w.item.code, w.cost, 'shards')
    openSheet({
      kind: 'craft',
      name: w.item.name,
      tone: RARITY_TONE[w.item.rarity],
      art: <ItemShot item={w.item} big />,
      confirm: <ShardLabel n={w.cost} />,
      onCancel: () => result(false, 'cancel'),
      run: async () => {
        setBusy(w.item.code)
        try {
          const res = await craftItem(w.item.code)
          result(true)
          setWorkshop((was) => (was ? { ...was, shards: res.shards } : was))
          void reloadShop()
          window.dispatchEvent(new Event(FRAGMENTS_CHANGED))
          return { onWear: () => wearItems([res.item]) }
        } catch (e) {
          result(false, 'error', e)
          showToast(apiErrorText(e, err()), 'error')
          throw e
        } finally {
          setBusy('')
        }
      },
    })
  }

  /** Дособрать начатую вещь за рубины: с карточки «За осколки» и из итога обмена. */
  const doTopUpFragments = async (f: { item: ItemRef; topUp?: number; have?: number; need?: number }, from?: 'shop') => {
    if (!signedIn) return showLogin()
    if (!f.topUp || f.topUp <= 0 || busy === f.item.code) return
    useBuySheet.getState().close()
    setBusy(f.item.code)
    try {
      const progress = f.have !== undefined && f.need !== undefined ? { have: f.have, need: f.need } : undefined
      const res = await topUpFragments(f.item, f.topUp, progress, from ? { from, balance: day ? balance : null } : {})
      if (!res) return
      setDay((d) => (d ? { ...d, balance: res.balance } : d))
      const got = res.granted.length ? res.granted : [f.item]
      const seen = playBuyMoment({ items: got, from: f.item.code, collect: true })
      // Карточка «Почти собрано» уходит из ленты, когда из неё уже вылетела вещь.
      window.setTimeout(() => {
        void reloadShop()
        window.dispatchEvent(new Event(FRAGMENTS_CHANGED))
      }, seen ? 900 : 0)
      void refreshMoney()
      if (!seen) showToast(t('{name} собрана', { name: f.item.name }), 'ok', undefined, { label: t('Надеть'), run: () => wearItems(got) })
    } finally {
      setBusy('')
    }
  }


  /** Пополнение покрыло цену вещи, ради которой копили, — сразу предлагаем её купить. */
  useEffect(() => {
    const p = pendingBuy.current
    if (!p || !day || balance < p.card.price) return
    pendingBuy.current = null
    void doBuy(p.card, p.source)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balance, !!day])

  /** Пополнение покрыло цену ящика — открываем его сами (цикл «купил → открыл → ещё»). */
  useEffect(() => {
    const p = pendingCase.current
    if (!p || !day) return
    if (Date.now() - p.at > 600_000) {
      pendingCase.current = null
      return
    }
    if (balance < casePriceOf(p.c, p.mode)) return
    pendingCase.current = null
    doOpenCase(p.c, p.mode)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balance, !!day])

  /** «Теперь хватает»: баланс вырос не покупкой и покрыл вещь из «Хочу»/дня. */
  const prevBal = useRef<number | null>(null)
  useEffect(() => {
    if (!day) return
    const was = prevBal.current
    prevBal.current = balance
    // Первый баланс дня — только базовая точка: рост с нуля при загрузке магазина не считается.
    if (was === null || balance <= was || pendingBuy.current || useTopUpReturn.getState().ret || !affordNoticeOn() || affordNoticedToday(day.day.refreshAt)) return
    const hit = nowAffordable(day, was)
    if (!hit) return
    markAffordNoticed(day.day.refreshAt)
    track('afford_notice_shown', { item: hit.card.item.code })
    showToast(t('Теперь хватает на «{name}»', { name: hit.card.item.name }), 'ok', undefined, {
      label: t('Посмотреть'),
      run: () => {
        track('afford_notice_click', { item: hit.card.item.code })
        useShopGift.getState().setTab('today')
        useUi.getState().setScreen('rubies')
      },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balance, !!day])

  useEffect(() => {
    if (!day || !on) return
    const pending = useTopUpReturn.getState().ret
    if (pending?.from === 'shop' && !document.querySelector('.screen.on [data-almost="' + CSS.escape(pending.code) + '"]')) return
    const back = takeTopUpReturn(balance)
    if (!back) return
    showToast(t('Теперь хватает на «{name}»', { name: back.name }), 'ok')
    if (back.from === 'wardrobe') return void wearNow([{ code: back.code }])
    window.requestAnimationFrame(() => {
      const card = document.querySelector<HTMLElement>('.screen.on [data-almost="' + CSS.escape(back.code) + '"]')
      card?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      card?.querySelector<HTMLButtonElement>('.sic-act .btn')?.focus({ preventScroll: true })
    })
  }, [balance, day, on, workshop])

  /** Покупка из окна выбора пакета: ведёт через то же окно подтверждения, что и пакет. */
  const doNeedBuy = (option: PickOption, need: PackNeed, recommended: boolean) =>
    void doPack(option.pack, option.art, null, { recommended, target: need.target, item: need.item })

  const todayActs: TodayActs = { balance, busy, sub: !!tier, onBuy: (card, source) => void doBuy(card, source), onWear: (it) => wearItems([it]), onBuyFx: doBuyFx, onTopUp: toPacks }
  const doBuySetItem = (item: ItemRef, price: number) =>
    void doBuy({ item, price, basePrice: price, discountPct: 0, owned: false, leavesAt: '' }, 'wardrobe', () => void reloadSets())
  const setActs: SetActs = { balance, packs: day?.packs ?? [], busy, onBuy: doBuySet, onWear: doWearSet, sub: !!tier, onBuyItem: doBuySetItem }
  /** Привычка: 4+ дня подряд — задания ниже ящиков; новичку — сразу под героем. */
  const streak = useDaily((st) => st.status?.streak ?? 0)
  const habit = streak >= 4
  const order = SHOP_SECTIONS.map((x) => x.id as string)
  const dayCase = cases?.find((c) => c.ofDay) ?? null
  const dayList = sets ?? []
  const daySet = dayList.find((x) => x.ofDay) ?? dayList.find((x) => !x.bundle) ?? null

  const plusTile = signedIn ? { onOpen: () => doPlus(), onPick: doPlus, onGift: giftPlus, tier } : undefined

  return {
    on, signedIn, day, setDay, rules, busy, plus, tier, balance, error, bump, sets, setsAt, cases, drops, casesAt, ofDayPct, opening, setOpening, caseResult,
    weekly, setWeekly, parcel, setParcel, quests, telegram, discord, workshop, habit, order, dayCase, daySet, plusTile, todayActs, setActs, scrollTo, toPacks, toTasks, setWorkshop,
    reloadShop, reloadSets, reloadCases, doOpenCase, pendingCase, doWeekly, doPackQuest, claimTask, relinkTelegram, doPlus, doManage, doPack, doCraft, doNeedBuy, doTopUpFragments,
  }
}

export type Shop = ReturnType<typeof useShop>

/** Срок подписки «дд.мм» по Москве для чипа. */
export const plusUntil = (plus: { paidUntil?: string | null } | null | undefined): string =>
  plus?.paidUntil ? new Date(plus.paidUntil).toLocaleDateString(intlTag(), { day: '2-digit', month: '2-digit', timeZone: 'Europe/Moscow' }) : ''

/** «◇ 450» — главная кнопка покупки за осколки. */
function ShardLabel({ n }: { n: number }) {
  const t = useT()
  return (
    <>
      {t('Обменять')}
      <Shard size={18} />
      {n.toLocaleString(intlTag())}
    </>
  )
}

/**
 * Вся лента магазина — одна на экран магазина и на раздел «Магазин» в
 * гардеробе (владелец 06.10.2026: «один в один»): якоря и блоки в одном
 * порядке, одно состояние (useShop). Порядок: рубины с PLUS, набор дня и
 * ящик дня, бонусы, скидки дня, наборы, ящики, за осколки, баннеры, код.
 */
/** chip — чип подписки в шапке «Пополнить рубины» (гардероб: своей верхней панели магазина там нет). */
export type ShopPart = 'plus' | 'rubies' | 'day' | 'sets' | 'cases' | 'effects' | 'more' | 'packs' | 'pass' | 'chests' | 'lavka' | 'authors'

export function ShopFeed({ s, chip = false, onTrySet, part }: { s: Shop; chip?: boolean; /** Экран магазина v8: показывается одна вкладка, остальные не рисуются. */ part?: ShopPart; /** Фигура игрока рядом с лентой: набор примеряется на ней. */ onTrySet?: SetActs['onTry'] }) {
  const t = useT()
  const { on, day, plus, busy, tier, balance, weekly, quests, plusTile } = s
  const signedIn = hasMillidaAccount()
  // Every shop answer and every opening of the screen used to redraw the whole feed in one long task.
  // The blocks below the event render from a deferred copy: React draws them in the background in short
  // slices, and an urgent redraw skips them (FeedRest is memoized on this copy).
  // A fresh `s` arrives on every shop update, so memo on FeedRest never skipped: the view keeps identity until data changes.
  const stableShop = useStableView(s)
  useSectionPause(on)
  const { onTrySet: stableTry } = useStableView({ onTrySet })
  const restNow = useMemo<FeedRestProps>(() => ({ s: stableShop, chip, onTrySet: stableTry }), [stableShop, chip, stableTry])
  const rest = useDeferredValue<FeedRestProps | null>(restNow, null)
  // Лента события приходит позже: пока ждём (≤ 6 с) — держим её место, блоки ниже не прыгают.
  const [eventWait, setEventWait] = useState(true)
  useEffect(() => {
    if (weekly) return setEventWait(false)
    const id = window.setTimeout(() => setEventWait(false), 6000)
    return () => window.clearTimeout(id)
  }, [!!weekly])
  const { reloadShop, doWeekly, doPackQuest, doPlus, doManage, doPack } = s
  // Без входа магазин не отдаёт ни день, ни наборы: показываем публичные коллекции и плашку входа вместо пустых баннеров.
  if (!day && !signedIn)
    return (
      <div className="sh-flow sv-flow">
        <section className="sv-sec sv-guest" data-section="guest">
          <h2>{t('Войди, чтобы купить')}</h2>
          <button className="btn md primary" data-track="shop_guest_login" onClick={() => openAccountAdd('millida')}>
            <Icon id="i-login" />
            {t('Войти')}
          </button>
        </section>
        <Guard what="Коллекции" silent>
          <CollectionsSection acts={s.todayActs} day={s.day} />
        </Guard>
      </div>
    )
  if (!day)
    return (
      <div className="sh-flow" aria-hidden="true">
        <span className="skel sh-skel" style={{ height: '520px' }} />
        <span className="skel sh-skel" style={{ height: '300px' }} />
      </div>
    )
  return (
    <>
      <div className="sh-flow sv-flow">
        {part && part !== 'plus' ? null : plusTile ? <section id="shop-plus" className="sv-sec sv-plus" data-section="plus">
          <div className="sh-head pk-head">
            <h2>{t('Подписка')}</h2>
          </div>
          <Guard what="Подписка" silent>
            <TierShelf season={s.rules?.season} until={plus?.paidUntil} onBuy={doPlus} onGift={plusTile.onGift} />
          </Guard>
        </section> : null}
        {(part && part !== 'lavka') || !plusTile ? null : <section id="shop-lavka" className="sv-sec sv-lavka" data-section="lavka" data-off={part && ''}>
          <Guard what="Лавка PLUS" silent>
            <div className="sh-head pk-head tc-lavka-h">
              <h2>{t('Лавка PLUS')}</h2>
            </div>
            <TierLavka acts={s.todayActs} />
          </Guard>
        </section>}
        {part && part !== 'rubies' && part !== 'packs' ? null : <section id="shop-rubies" className="sv-sec" data-section="rubies" data-off={part && ''}>
          <div className="sh-head pk-head">
            <h2>
              <Ruby size={26} />
              {t('Рубины')}
            </h2>
            {chip ? <PlusChip tier={tier} until={plusUntil(plus)} onClick={tier ? doManage : () => doPlus()} /> : null}
            {/* Баланс — в шапке магазина; здесь только в гардеробе, где своей шапки магазина нет. */}
            {chip ? (
              <span className="sh-bal pk-bal">
                <Ruby size={18} />
                <b>{balance.toLocaleString(intlTag())}</b>
              </span>
            ) : null}
          </div>
          <Guard what="Рубины" silent>
            {tier || !plusTile ? null : <PlusVsPacks rules={s.rules} packs={day.packs} onBuy={doPlus} />}
            <Packs
              packs={day.packs}
              plus={tier || !plusTile ? null : s.rules}
              busy={busy}
              onBuy={(p, art) => void doPack(p, art)}
              second={day.secondOffer}
              onSecond={day.secondOffer ? () => void doPack(day.secondOffer!, SECOND_ART) : undefined}
              onOfferEnd={() => void reloadShop()}
            />
          </Guard>
        </section>}

        {part && part !== 'more' && part !== 'rubies' && part !== 'pass' ? null : <Guard what="Пропуск" silent>
          <TasksSection
            on={on}
            weekly={weekly}
            quests={quests}
            busy={busy}
            onWeekly={(at) => void doWeekly(at)}
            onQuest={(q) => void doPackQuest(q)}
            onPlus={() => (tier ? doManage() : doPlus())}
          />
        </Guard>}

        {part && part !== 'pass' ? null : <Guard what="Событие" silent>
          <div className="sh-event-slot" data-hold={signedIn && eventWait ? '' : undefined}>
            <Suspense fallback={null}>
              <EventFeed s={s} />
            </Suspense>
          </div>
        </Guard>}

        <FeedRest rest={rest} part={part} />
      </div>
    </>
  )
}

type FeedRestProps = { s: Shop; chip: boolean; onTrySet?: SetActs['onTry'] }
/** Какие блоки ленты показывает вкладка; без вкладки — все. */
const PART_OF: Record<string, ShopPart> = { playchests: 'chests', month: 'day', collections: 'day', today: 'day', trend: 'day', bonuses: 'rubies', social: 'rubies', sets: 'sets', cases: 'cases', shards: 'rubies', effects: 'effects', banners: 'authors' }

/** The feed below the event block: rendered from ShopFeed's deferred copy, see there. */
const FeedRest = memo(function FeedRest({ rest, part }: { rest: FeedRestProps | null; part?: ShopPart }) {
  const day = rest?.s.day
  if (!rest || !day) return <span className="skel sh-skel" style={{ height: '300px' }} aria-hidden="true" />
  const { s, onTrySet } = rest
  const { on, busy, tier, balance, sets, setsAt, cases, drops, casesAt, ofDayPct, opening, telegram, discord, todayActs, setActs } = s
  const { reloadShop, reloadSets, doOpenCase, claimTask, relinkTelegram, doPack } = s
  const sh = (k: string) => !part || PART_OF[k] === part
  return (
    <>

      {day.monthOffer && sh('month') ? (
        <Guard what="Предложение месяца" silent>
          <MonthOfferBlock offer={day.monthOffer} packs={day.packs} busy={busy === day.monthOffer.code} onBuy={() => void doPack(day.monthOffer!, '/packs/vault.png')} onEnd={() => void reloadShop()} />
        </Guard>
      ) : null}

      {sh('collections') ? <Guard what="Коллекции" silent>
        <CollectionsSection acts={todayActs} day={day} />
      </Guard> : null}

      {sh('trend') ? <LazyGate slots={[{ id: 'shop-trend', section: 'trend', guess: 520 }]}><Guard what="В тренде" silent>
        <TrendSection acts={todayActs} />
      </Guard></LazyGate> : null}

      {sh('bonuses') ? <LazyGate slots={[{ id: 'shop-tasks', section: 'tasks', guess: 420 }]}><Guard what="Бонусы" silent>
        <BonusesSection on={on} />
      </Guard></LazyGate> : null}

      {sh('social') ? <LazyGate slots={[{ id: 'shop-social', section: 'social_tasks', guess: 300 }]}><Guard what="Задания Telegram и Discord" silent>
        <SocialTasks telegram={telegram} discord={discord} busy={busy} onClaim={claimTask} onRelink={relinkTelegram} />
      </Guard></LazyGate> : null}

      {sh('sets') ? <LazyGate slots={[{ id: 'shop-sets', section: 'sets', guess: 1000 }]}><Guard what="Наборы" silent>
        <SetsSection sets={sets} refreshAt={setsAt} on={on} onEnd={() => void reloadSets()} acts={onTrySet ? { ...setActs, onTry: onTrySet } : setActs} />
      </Guard></LazyGate> : null}

      {sh('cases') ? <LazyGate eager={!!part} slots={[{ id: 'shop-cases', section: 'cases', guess: 420 }]}><Guard what="Ящики" silent>
        <CasesSection packs={day.packs} cases={cases ?? null} shards={s.workshop?.shards} drops={drops} refreshAt={casesAt || undefined} ofDayPct={ofDayPct} balance={balance} busy={!!opening} sub={!!tier} onOpen={doOpenCase} />
      </Guard></LazyGate> : null}

      {sh('shards') ? <LazyGate slots={[{ id: 'shop-shards', section: 'shards', cls: 'card sh-block', tag: 'div', guess: 420 }]}><Guard what="За осколки" silent>
        <ShardsSection s={s} />
      </Guard></LazyGate> : null}

      {sh('banners') ? <div className="sv-banners">
        <Guard what="Стать автором" silent>
          <CreatorBanner />
        </Guard>
        <Guard what="Код автора" silent>
          <CreatorCode />
        </Guard>
      </div> : null}
    </>
  )
})

/** Окно покупки и открытие ящика: рисует только видимый экран. */
const BuyMomentHost = lazy(() => import('./BuyMoment'))

export function ShopOverlays({ s }: { s: Shop }) {
  const t = useT()
  const moment = useBuyMoment((x) => !!x.now)
  const { on, day, busy, opening, setOpening, balance, setDay, caseResult, doOpenCase, toPacks, toTasks, workshop, setWorkshop, reloadCases, reloadSets, doNeedBuy } = s
  const byShards = opening?.currency === 'shards'
  if (!on) return null
  return (
    <>
      <BuySheetHost />
      {moment ? (
        <Suspense fallback={null}>
          <BuyMomentHost wear={(items) => wearNow(items.map((it) => ({ code: it.code, variant: it.variant })), { quiet: true, landed: true })} />
        </Suspense>
      ) : null}
      <GiftPickerHost />
      {day ? <PackPicker day={day} busy={busy} onBuy={doNeedBuy} fragments={workshop?.fragments} onFinish={(f) => void s.doTopUpFragments(f, 'shop')} /> : null}
      {opening ? (
        <CaseOpening
          view={opening}
          balance={byShards ? workshop?.shards ?? Infinity : balance}
          onBalance={(n) => {
            setDay((d) => (d ? { ...d, balance: n } : d))
            // Цена списана с осколков, а награда могла их добавить: сразу вычитаем, потом перечитываем счёт.
            if (byShards) setWorkshop((w) => (w ? { ...w, shards: Math.max(0, w.shards - casePriceOf(opening, opening.mode)) } : w))
            window.dispatchEvent(new Event(SHARDS_CHANGED))
            caseResult.current?.(true)
            caseResult.current = null
          }}
          onFail={(e) => {
            setOpening(null)
            if (e === 'insufficient') {
              // Осколков не хватило: рубины их не заменят, окно пакетов не нужно.
              if (byShards) return toTasks()
              // «Открыть ещё» без денег — сразу окно пополнения; после оплаты ящик откроется сам.
              if (opening) {
                return doOpenCase(opening, 'one')
              }
              showToast(t('Не хватает рубинов'), 'error')
              return toPacks()
            }
            caseResult.current?.(false, 'error', e)
            caseResult.current = null
            // Цена ящика изменилась, пока список был открыт: ничего не списано, показываем новую и обновляем карточку.
            const moved = movedCasePrice(e)
            if (moved) {
              showToast(t('Цена изменилась') + (moved.price !== null ? ': ' + moved.price.toLocaleString(intlTag()) : ''), 'error')
              void reloadCases()
              return
            }
            showToast(apiErrorText(e, err()), 'error')
          }}
          onDone={() => {
            void reloadCases()
            void reloadSets()
          }}
          onClose={() => setOpening(null)}
          onWear={(item) => {
            setOpening(null)
            wearItems([item])
          }}
        />
      ) : null}
    </>
  )
}
