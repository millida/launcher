import { RARITY_PALETTE } from './rarityPalette'
import { api } from './api'
import type { Quote } from './money'

/**
 * Семь рангов (модель предметов v3, 24.09.2026). Ранг — у расцветки: базовая
 * расцветка несёт ранг вещи, металл/стихия/свечение — на ранг выше, радуга —
 * на два (потолок — мифическая). Невозможная (RELIC) — только ручной список.
 */
export type Rarity = 'COMMON' | 'UNCOMMON' | 'RARE' | 'EPIC' | 'LEGENDARY' | 'MYTHIC' | 'RELIC'
export type ChestTier = 'COMMON' | 'RARE' | 'EPIC' | 'LEGEND'

export interface RubyBalance {
  balance: number
  earned: number
  spent: number
}

export interface DailyStatus {
  claimedToday: boolean
  streak: number
  cycleDay: number
  todayRubies: number
  todayChest: ChestTier | null
  graceLeft: number
  /** Щиты серии на эту неделю: пропуск дня прощается (1, PLUS — 2). Старая служба полей не шлёт. */
  shields?: number
  shieldsMax?: number
  /** Сегодняшний вход спасён щитом. */
  shieldSaved?: boolean
  /** День серии сегодня (МСК) уже засчитан: окно открывали или играли. Трей не считается. */
  activeToday?: boolean
  /** Вход идёт по подписке: те же дни, но щедрее. Старая служба поля не шлёт. */
  plus?: boolean
  plusMultiplier?: number
  /**
   * Сколько рубинов даёт день. Пока на сервере старая выдача, приезжает одно
   * число `rubies` - лаунчер обновляется раньше службы, и день не должен
   * оставаться без подписи.
   */
  cycle: { day: number; rubiesMin?: number; rubiesMax?: number; rubies?: number; chest: ChestTier | null }[]
  /**
   * Трек наград (схема 23.09.2026): 7 дней, у каждого бесплатная строка и
   * строка PLUS. Подписчик получает обе. Старая служба поля не шлёт — тогда
   * окно рисует прежний трек по `cycle`.
   */
  track?: DailyTrackDay[]
  /** Вещь периода (две недели): собирается из фрагментов, которые дают дни трека. */
  weekItem?: WeekItem | null
  /** ISO-время, когда откроется следующий сундук. */
  nextAt?: string | null
  /**
   * Сезон трека (Battle Pass, 23.09.2026): 28 клеток, каждый день входа
   * открывает следующую. Открытое и не забранное можно забрать до конца
   * сезона. Старая служба поля не шлёт — клиент считает сам (track.ts).
   */
  season?: DailySeason | null
  /**
   * «Мои сундуки»: неоткрытые сундуки игрока (24.09.2026). Сундук из клетки
   * не открывается сам — лежит здесь, пока игрок не нажмёт «Открыть».
   * Старая служба поля не шлёт — блока нет.
   */
  chests?: PendingChest[] | null
  /** Новогодний календарь v3 (01.12.2026): огонёк — дни декабря подряд, награды на вехах огонька. */
  ladder?: DailyLadder | null
  /** Пропуск сезона (служба с SEASON_PASS=1): строка PLUS открыта подписчику и купившему пропуск. Нет поля - пропуска нет. */
  pass?: DailyPass | null
}

export interface DailyPass {
  owned: boolean
  /** Цена в рубинах (A/B: 1 990 или 2 490). */
  price: number
  arm: 'a' | 'b'
  includedInPlus: boolean
  via?: 'plus' | 'pass' | null
}

export interface LadderStep {
  /** Огонёк, на котором стоит веха. */
  at: number
  free: Reward[]
  plus: Reward[]
  freeState: DailyCellState
  plusState: DailyCellState
}

export interface LadderGap {
  missed: number
  /** Огонёк, который сгорел; 0 — опоздал к старту. */
  lost: number
  from: string
  to: string
}

export interface DailyLadder {
  fire: number
  litToday: boolean
  best: number
  /** Самый большой огонёк, до которого ещё можно дойти до конца сезона. */
  reach: number
  final: number
  daysLeft: number
  steps: LadderStep[]
  burn: LadderGap | null
  /** Вернуть огонёк: `cost` — сколько заплатит этот игрок (0 — бесплатно с PLUS). */
  restore: (LadderGap & { price: number; cost: number; fire: number }) | null
  restoreUsed: boolean
  restorePrice: number
  /** PLUS Diamond: весь календарь открыт и выдан сразу. */
  diamond: boolean
}

export interface DailySeason {
  id: string
  /** Сколько клеток открыто (дней входа в сезоне). */
  day: number
  endsAt: string
  /** Когда откроется следующая клетка. */
  nextUnlockAt: string
  /** Сколько клеток в сезоне: новогодний — 31. Нет поля — по присланному треку, не меньше 28. */
  cells?: number
  /** Оформление сезона: `newyear` — зимняя сцена. Нет поля или незнакомое — обычная. */
  theme?: string
}

/**
 * Состояние клетки трека: забрана, можно забрать, PLUS без подписки, день ещё не наступил;
 * `missed` — день прошёл, а PLUS на него сейчас не открыть (с Diamond может стать `ready`).
 */
export type DailyCellState = 'claimed' | 'ready' | 'locked' | 'future' | 'missed'

/** Вещь из каталога косметики так, как её показывает награда. */
export interface RewardItem {
  code: string
  name: string
  slot?: string
  rarity?: Rarity
  /** PNG 160×160 из каталога косметики. */
  preview: string | null
  /** Расцветка (модель v3): имя варианта каталога и её цвет RRGGBB. */
  variant?: string
  color?: string
  /** v3.1: цвет базовой расцветки — превью перекрашивается из него в color. */
  tintFrom?: string
}

/**
 * Награда клетки трека (модель v3, 24.09.2026). Бесплатная строка — осколки,
 * сундуки и две клетки рубинов за сезон; строка PLUS — рубины (оплачены
 * подпиской), фрагменты ранга и конкретная расцветка сезона.
 */
export type Reward =
  | { kind: 'RUBIES'; amount: number }
  /** Осколки — вторая валюта, только за игру (экономика v2, 23.09.2026). */
  | { kind: 'SHARDS'; amount: number }
  | { kind: 'CHEST'; tier: ChestTier }
  /** Фрагменты ранга; вещь (расцветка) — если служба уже знает, во что они лягут. */
  | {
      kind: 'FRAGMENTS'
      amount: number
      rarity?: Rarity
      item?: RewardItem
      /** Вещь сезона: сколько фрагментов накопится к этой клетке и сколько нужно всего. */
      total?: number
      need?: number
      /** Клетка сборки: с этими фрагментами вещь собирается целиком, без доплаты. */
      assembles?: boolean
      /** Вещь только из последней клетки сезона: докупить её нельзя. */
      exclusive?: boolean
    }
  /** Вещь целиком. `only` — зимний эксклюзив платной строки: подпись «Только PLUS» / «Только Diamond» на клетке. */
  | { kind: 'ITEM'; rarity?: Rarity; item?: RewardItem; owned?: boolean; exclusive?: boolean; only?: 'PLUS' | 'DIAMOND'; value?: number; estimated?: boolean }

export interface DailyTrackDay {
  day: number
  free: Reward[]
  plus: Reward[]
  freeState?: DailyCellState
  plusState?: DailyCellState
}

export interface WeekItem extends RewardItem {
  have: number
  need: number
  owned: boolean
  endsAt: string
}

export type GrantedReward = Reward & {
  source: 'free' | 'plus'
  /** Клетка сезона, из которой пришла награда (1…28). */
  day?: number
  /** Сундук: его id в «Моих сундуках». */
  chestId?: string
  /** Фрагменты ушли в рубины: вещь периода уже есть. */
  convertedRubies?: number
  /** Этими фрагментами вещь периода собрана. */
  unlocked?: boolean
}

export interface DailyClaim extends DailyStatus {
  gained: number
  chestId: string | null
  balance: number
  /** Что пришло, по порядку: сначала бесплатное, потом PLUS. Старая служба не шлёт. */
  granted?: GrantedReward[]
  /** Фрагментов хватило — вещь периода теперь в инвентаре (праздничный кадр). */
  weekItemUnlocked?: RewardItem | null
}

export interface PendingChest {
  id: string
  tier: ChestTier
  /** DAILY | DAILY_PLUS | PROMO | creator | playtime:hours50 … — подпись «откуда» в «Моих сундуках». */
  source: string
  title: string
  createdAt: string
  /** Клетка бонуса, из которой сундук (1…28). Старая служба не шлёт — подпись датой. */
  day?: number
  /** `newyear` — «Новогодний сундучок»: пул хранится в самом сундуке, открытый в январе даёт зимние фрагменты. */
  theme?: string
  /** Купленный и ещё не открытый ящик магазина (id ящика). Нет поля — это сундук пропуска, награды или за игру. Служба пока не шлёт. */
  caseId?: string
}

export interface OpenedChest {
  id: string
  tier: ChestTier
  openedAt: string
  duplicate: boolean
  rubiesInstead: number | null
  item: { code: string; name: string; previewUrl: string | null } | null
}

export interface ChestItemRef {
  code: string
  name: string
  slot: string
  previewUrl: string | null
}

/** Расцветка в выпадении сундука: имя варианта и цвет RRGGBB. */
export interface ChestVariant {
  name: string
  color: string
  /** v3.1: цвет базовой расцветки — превью перекрашивается из него. */
  from?: string
}

/**
 * Строка выпадения сундука (модель v3). Слот ранга COMMON..EPIC — FRAGMENTS:
 * фрагменты одной расцветки, `have/need` — прогресс после сундука,
 * `completed` — расцветка собрана сейчас, `item: null` — всё этого ранга
 * есть, фрагменты ушли осколками (`shards`). Слот LEGENDARY и выше — ITEM:
 * расцветка целиком. RUBIES — горсть рубинов эпического и легендарного сундука.
 */
export type ChestDrop =
  | { kind: 'SHARDS'; amount: number }
  | { kind: 'RUBIES'; amount: number }
  | {
      kind: 'ITEM'
      rarity: Rarity
      item: ChestItemRef | null
      variant?: ChestVariant | null
      duplicate: boolean
      shards: number
      rubies?: number
    }
  | {
      kind: 'FRAGMENTS'
      rarity: Rarity
      item: ChestItemRef | null
      variant?: ChestVariant | null
      amount: number
      have: number
      need: number
      completed: boolean
      shards: number
      /** Докупить недостающее, рубинов: вещь собирается только покупкой остатка. Старая служба не шлёт. */
      topUp?: number
    }

export interface ChestOpenResult {
  chestId: string
  tier: ChestTier
  /** Старые поля — первая вещь сундука: их читают лаунчеры до 24.09.2026. */
  rarity: Rarity
  item: ChestItemRef | null
  duplicate: boolean
  rubies: number
  /** Осколки всего: бонус и повторы (экономика v2). Старая служба не шлёт. */
  shards?: number
  pity: boolean
  /** Сундуков до гарантии: эпической и выше, легендарной и выше (v3.1). */
  pityLeft?: { epic: number; legend: number }
  /** Сколько ударов до открытия. Старая служба не шлёт — берём по уровню. */
  hits?: number
  /** Всё, что выпало, по порядку. Старая служба не шлёт — собираем из полей выше. */
  drops?: ChestDrop[]
  proof: { serverSeedHash: string; clientSeed: string; nonce: number; rolledValue: number }
}

export interface ShopItem {
  code: string
  name: string
  slot: string
  rarity: Rarity
  rarityTitle: string
  priceRubies: number
  priceKopecks: number
  previewUrl: string | null
  owned: boolean
}

export interface RubyPack {
  code: string
  title: string
  rubies: number
  kopecks: number
  bonus: number
}

/** Что даёт строка сезона целиком. */
export interface SeasonRow {
  rubies: number
  shards?: number
  chests: Partial<Record<ChestTier, number>>
}

/** Сезон, который ещё не начался: что в нём и когда. С началом служба его не шлёт. */
export interface NextSeason {
  theme?: string
  startsAt: string
  cells: number
  free: SeasonRow & { items?: RewardItem[] }
  plus: SeasonRow & { items?: RewardItem[] }
}

export interface Rules {
  /** Время службы, ISO UTC: по нему идёт новогодняя тема. Старая служба не шлёт. */
  now?: string
  chests: {
    items: {
      tier: ChestTier
      title: string
      /** permille бывает дробным (0,2 ‰ реликвии); bp — базисные пункты, 1/10 000 (v3). */
      chances: { rarity: Rarity; title: string; permille: number; bp?: number }[]
      /** Схема 24.09.2026: удары, вещей внутри, бонус осколков. Старая служба не шлёт. */
      hits?: number
      items?: number
      shards?: { min: number; max: number }
      /** Горсть рубинов с шансом `pct`, %; null — в этом сундуке её нет. */
      rubies?: { pct?: number; min: number; max: number } | null
      /** Шанс целой вещи, %: без оплаты и у платящего (26.09.2026). Старая служба не шлёт. */
      wholePct?: number
      wholePayerPct?: number
    }[]
    pityAfter: number
    /** Платящий — PLUS или пакет рубинов за столько дней. */
    payerWindowDays?: number
    /** Легендарная и выше — раз в столько сундуков (v3.1). */
    pityLegendAfter?: number
    duplicateShare?: number
    /** Модель v2: фрагментов на вещь и в слоте по редкости. */
    fragments?: { need: Partial<Record<Rarity, number>>; drop: Partial<Record<Rarity, [number, number]>> }
  }
  /** Итоги текущего сезона и следующий до его начала: видно и тем, кто не вошёл. Старая служба не шлёт. */
  /** `diamond` — итоги сезона для DIAMOND (владелец 24.12.2026: рубинов больше, чем в PLUS). Старая служба не шлёт. */
  /** `track` — клетки сезона: из них берутся осколки, в итогах строки их служба не шлёт. */
  season?: { cells: number; free: SeasonRow; plus: SeasonRow; diamond?: SeasonRow; next?: NextSeason | null; track?: { free?: { kind: string; amount?: number }[]; plus?: { kind: string; amount?: number }[] }[] }
  packs: {
    /** Модель v3: 7 рубинов за 1 ₽. Старая служба не шлёт. */
    rubiesPerRuble?: number
    rubyKopecks: number
    items: RubyPack[]
    /** Подписка рядом с пакетами: решение у человека одно, и сравнивать надо тут же. */
    plus?: {
      priceKopecks: number
      items: number
      rubiesMin: number
      rubiesMax: number
      sameAs: RubyPack
      /** Сроки и цены подписки. Старая служба не шлёт. */
      terms?: { tier: 'PLUS' | 'DIAMOND'; months: number; priceKopecks: number; discountPct?: number; available?: boolean }[]
    }
  }
}

export interface Inventory {
  items: {
    code: string
    name: string
    slot: string
    rarity: Rarity
    rarityTitle: string
    previewUrl: string | null
    source: string
    since: string
    gift?: { fromUserId: string; from: string; label: string } | null
  }[]
  count: number
  catalogCount: number
  worthRubies: number
  points: number
  byRarity: Record<string, number>
}

export interface ProgressItem {
  code: string
  title: string
  hours: number
  hoursDone: number
  chest: string | null
  rubies: number
  done: boolean
  claimed: boolean
  /** Служба (d722de3c9): за задание будет вещь навсегда. */
  item?: boolean
  /** Какая вещь выпала — только в ответе на забор. */
  granted?: ItemRef
}

export const RARITY_NAMES: Record<Rarity, string> = {
  get COMMON() { return RARITY_PALETTE.COMMON.name() },
  get UNCOMMON() { return RARITY_PALETTE.UNCOMMON.name() },
  get RARE() { return RARITY_PALETTE.RARE.name() },
  get EPIC() { return RARITY_PALETTE.EPIC.name() },
  get LEGENDARY() { return RARITY_PALETTE.LEGENDARY.name() },
  get MYTHIC() { return RARITY_PALETTE.MYTHIC.name() },
  get RELIC() { return RARITY_PALETTE.RELIC.name() },
}

export const loadRules = () => api<Rules>('/rubies/rules')
export const loadBalance = () => api<RubyBalance>('/rubies/balance')
/**
 * `streak=2`: новая служба не засчитывает этим запросом день серии (его шлёт и
 * лаунчер в трее) — день засчитывает POST /rubies/daily/active. Без метки
 * старые лаунчеры получают прежнее поведение.
 */
export const loadDaily = () => api<DailyStatus>('/rubies/daily?streak=2')
/**
 * «Забрать». С клеткой — сезонная схема: `{ day, row }` (row plus без
 * подписки → 403). Без аргумента — старая ручка «забрать сегодня».
 */
export const claimDaily = (cell?: { day: number; row: 'free' | 'plus' }) =>
  api<DailyClaim>('/rubies/daily/claim', cell ? { method: 'POST', body: JSON.stringify(cell) } : { method: 'POST' })
/** Забрать все открытые клетки сезона разом. */
export const claimAllDaily = () => api<DailyClaim>('/rubies/daily/claim-all', { method: 'POST' })
/** Вернуть сгоревший огонёк календаря за рубины (1 раз за сезон). */
/** Купить пропуск сезона за рубины; нехватка - тот же отказ, что в магазине. */
export const buyPass = () => api<{ owned: boolean; price: number; arm: 'a' | 'b'; balance: number }>('/rubies/pass/buy', { method: 'POST' })
export const restoreFire = () => api<DailyStatus & { balance: number }>('/rubies/daily/restore', { method: 'POST' })
export const loadChests = () => api<{ pending: PendingChest[]; opened: OpenedChest[] }>('/rubies/chests')
export const loadShop = (slot?: string) =>
  api<{ items: ShopItem[] }>('/rubies/shop' + (slot ? '?slot=' + encodeURIComponent(slot) : ''))
export const loadInventory = () => api<Inventory>('/rubies/inventory')
/**
 * Сундуки за игру (служба 47ea1c7d8): каждый час игры за сутки — обычный
 * сундук, не больше `limit` (3) в сутки. Забранный сундук открывается
 * обычным путём сундуков (chestId).
 */
export interface PlayChests {
  /** `newyear` — «Новогодние сундучки» декабря: фрагменты из пула новогоднего ящика. */
  theme?: string
  earned: number
  claimed: number
  ready: number
  limit: number
  /** Через сколько секунд игры следующий; null — на сегодня всё. */
  nextInS: number | null
  chest: string
}
export const loadPlayChests = () => api<PlayChests>('/rubies/play-chests')
export const claimPlayChest = () => api<PlayChests & { chestId: string }>('/rubies/play-chests/claim', { method: 'POST' })

export const loadProgress = () => api<{ items: ProgressItem[]; hours: number }>('/rubies/progress')

/**
 * Клиентский сид — вклад игрока в честность броска: сервер обязуется хешем
 * своего сида заранее, а игрок подмешивает свой, и подкрутить результат под
 * конкретного человека становится нечем.
 */
export function openChest(id: string, clientSeed: string) {
  return api<ChestOpenResult>('/rubies/chests/' + encodeURIComponent(id) + '/open', {
    method: 'POST',
    body: JSON.stringify({ clientSeed }),
  })
}

/**
 * Покупка из гардероба: код вещи-расцветки («КОД~имя») и источник `wardrobe` —
 * служба продаёт так любую вещь магазина по базовой цене, а не только витрину
 * дня (без источника отвечала «Этой вещи сейчас нет на витрине»). Служба до
 * этой правки источник не знает («Неизвестная витрина») — тогда прежний запрос.
 */
export const buyCosmetic = (code: string, expect?: number, source: ShopSource = 'wardrobe') =>
  api<{ balance: number; granted?: ItemRef[] }>('/rubies/shop/buy', {
    method: 'POST',
    body: JSON.stringify(expect && expect > 0 ? { code, source, expect } : { code, source }),
  }).catch((e) => {
    if (!/неизвестная витрина/i.test(String((e as { message?: string } | null)?.message ?? e))) throw e
    return api<{ balance: number; granted?: ItemRef[] }>('/rubies/shop/buy', { method: 'POST', body: JSON.stringify({ code }) })
  })

export const buyPack = (pack: string, promo?: string) =>
  api<{ pack: string; rubies: number; kopecks: number; balance: number }>('/rubies/packs/buy', {
    method: 'POST',
    body: JSON.stringify(promo ? { pack, promo } : { pack }),
  })

/** A pack priced with a discount code by the server, the same way the purchase will charge it. */
export interface PackPromo {
  code: string
  percent: number
  pack: string
  kopecks: number
  quote: Quote
}

export const previewPackPromo = (pack: string, code: string) =>
  api<PackPromo>('/rubies/packs/promo', { method: 'POST', body: JSON.stringify({ pack, code }) })

export const redeemPromo = (code: string) =>
  api<{ code: string; rubies: number; chest: string | null; item: string | null; balance: number }>(
    '/rubies/promo',
    { method: 'POST', body: JSON.stringify({ code }) },
  )

export const claimProgress = (code: string) =>
  api<ProgressItem>('/rubies/progress/' + encodeURIComponent(code) + '/claim', { method: 'POST' })

/** Случайный клиентский сид: игрок его не вводит, но подмешать обязан. */
export const freshClientSeed = () => Math.random().toString(36).slice(2, 12)

// ─────────────────────────────────────────────────────────────────────────────
// Экономика вещей (контракт 23.09.2026:
// ~/Documents/Claude/Работа/Проекты/millida/analysis/2026-09-23_economy-api-contract.md).
// Старые типы и вызовы выше не трогаем: ими пользуются трек входа и гардероб.
// Деньги — целые рубины, время — ISO UTC, смена дня — 00:00 МСК.
// ─────────────────────────────────────────────────────────────────────────────

/** Вещь каталога так, как её отдают ручки экономики. */
export interface ItemRef {
  code: string
  name: string
  slot: string
  rarity: Rarity
  /** PNG 160×160 из каталога косметики. */
  preview: string | null
  /** Расцветка (v3): что именно выдано или лежит в награде. */
  variant?: string
  color?: string
  /** v3.1: цвет базовой расцветки — превью перекрашивается из него в color. */
  tintFrom?: string
  priceRise?: PriceRise
  /** Только из ящиков (служба, PR #511): цены нет, вместо «Купить» — «Открыть сундук» (shop/chestOnly). */
  caseOnly?: boolean
  /** Код ящика, из которого выпадает вещь «только из ящиков». */
  caseCode?: string
}

export interface PriceRise {
  at: string
  pct: number
}

export type Channel = 'FREE' | 'QUEST' | 'ACHIEVEMENT' | 'HOURS' | 'SEASON' | 'SHOP' | 'PLUS_MONTH' | 'WELCOME' | 'LEGACY'

export interface ShopCard {
  item: ItemRef
  price: number
  basePrice: number
  discountPct: number
  owned: boolean
  /** Когда вещь уходит с витрины: пишем датой, без отсчёта. */
  leavesAt: string
  /** Начатая вещь: «7/20» и сколько рубинов фрагменты уже сняли с цены (не больше половины). */
  fragments?: { have: number; need: number; off: number }
  /** Цена с PLUS: служба шлёт её только тем, у кого подписки нет. */
  plusPrice?: number
  /** Вещь вышла за последние 14 дней (по releasedAt каталога): бейдж «Новое». */
  fresh?: boolean
}

export type ShopSource = 'day' | 'deal' | 'featured' | 'forYou' | 'night' | 'bundle' | 'wardrobe'

export interface ShopBundle {
  id: string
  title: string
  items: ShopCard[]
  /** С учётом уже купленного. */
  price: number
  fullPrice: number
  leavesAt: string
}

export interface XrayOffer {
  id: string
  tier: 'RARE' | 'EPIC'
  /** Вещь внутри видна до оплаты. */
  item: ItemRef
  price: number
  expiresAt: string
  /** Когда появится следующий кейс, если этот уже куплен. */
  nextAt: string | null
}

export interface MonthOffer {
  code: string
  title: string
  rubies: number
  kopecks: number
  oneTime?: boolean
  endsAt: string
  /** Значок выгоды «+N%»: служба считает его сама, иначе клиент — от самого дешёвого пакета. */
  badgePct?: number
  /** Вещь в составе (декабрь — питомец «Олень Бубенчик»): выдаётся вместе с рубинами. */
  item?: ItemRef | null
}

/**
 * Разовый оффер «Второй шаг» (первые 72 ч после первой оплаты): покупается тем
 * же путём, что пакет (POST /rubies/packs/buy, pack:'second'). `null` — оффер
 * недоступен. Зачёркнутой цены у него нет, только значок выгоды и таймер.
 */
export interface SecondOffer {
  code: 'second'
  title: string
  rubies: number
  kopecks: number
  oneTime?: boolean
  endsAt: string
  badgePct?: number
}

export interface ShopPack {
  code: string
  title: string
  /** Итоговое число рубинов — бонус уже внутри. Показываем крупно именно его. */
  rubies: number
  kopecks: number
  /** Рубинов сверх точки отсчёта. Строкой «+N бонусом» не показываем — только для значка. */
  bonus?: number
  /** Значок выгоды «+N%»: 0 у самого маленького пакета, растёт с размером. */
  badgePct?: number
  /** Самый выгодный пакет (Казна): «Выгоднее всего». */
  best?: boolean
  /** Разовый пакет («Стартовый набор», code 'starter'): служба отдаёт его первым, пока не было оплат. */
  oneTime?: boolean
  /** Самый покупаемый обычный пакет за 30 дней — решает служба по оплатам, у одного пакета. */
  popular?: boolean
}

/**
 * Бесплатный подарок дня (правка владельца 23.09.2026: «раз в день меняется —
 * чтобы был смысл каждый день заходить, получать бесплатно и видеть платное»).
 */
export interface ShopGift {
  kind: 'RUBIES' | 'SHARDS' | 'ITEM'
  amount?: number
  item?: ItemRef
  claimed: boolean
  /** Когда появится новый: пишем датой, без отсчёта. */
  refreshAt: string
}

export interface ShopDay {
  balance: number
  shards: number
  plus: boolean
  day: { featured: ShopCard | null; deal: ShopCard | null; items: ShopCard[]; forYou: ShopCard[]; refreshAt: string }
  bundle: ShopBundle | null
  /** `theme: 'fair'` — новогодняя ярмарка (14.12–10.01). */
  nightMarket: { endsAt: string; cards: ShopCard[]; theme?: string } | null
  xray: XrayOffer | null
  packs: ShopPack[]
  /** Предложение месяца (служба 7e81279a7): разовый пакет до конца месяца МСК; null — куплено или нет. */
  monthOffer?: MonthOffer | null
  /** Разовый оффер «Второй шаг» первых 72 ч после первой оплаты; null — недоступен. */
  secondOffer?: SecondOffer | null
  wishlist: string[]
  /** Старая служба поля не шлёт — плитки подарка тогда нет. */
  gift?: ShopGift | null
  /** Уровень подписки (магазин v2, 06.10.2026) и её скидка на всё за рубины. */
  plusTier?: ShopTier
  plusPct?: number
  /** Группы опытов по ключу; опыт не идёт — ключа нет. */
  experiments?: Record<string, string>
}

/** Уровень подписки: нет / PLUS / Diamond. */
export type ShopTier = 'PLUS' | 'DIAMOND' | null

/** Скидка подписки на вещи, наборы и ящики: зеркало PLUS_ITEM_DISCOUNT_PCT службы. */
export const PLUS_ITEM_PCT = 10
export const DIAMOND_ITEM_PCT = 15
export const tierPct = (tier: ShopTier | undefined): number => (tier === 'DIAMOND' ? DIAMOND_ITEM_PCT : tier === 'PLUS' ? PLUS_ITEM_PCT : 0)
/** «С PLUS»: цена без подписки минус скидка PLUS, до десятка рубинов (как у службы). */
export const plusOf = (price: number): number => Math.max(10, Math.round((price * (100 - PLUS_ITEM_PCT)) / 100 / 10) * 10)

/** Прогресс вещи фрагментами и цена докупки остатка в рубинах. Старая служба topUp не шлёт. */
export interface FragmentProgress {
  have: number
  need: number
  topUp?: number
  /** Докупка подорожает: цена потом и когда (ISO, полночь МСК). Служба шлёт за три дня и только у вещей, чья цена изменится. */
  topUpNext?: number
  topUpNextAt?: string
  /** false — докупить нельзя (финальные вещи сезона). Старая служба поля не шлёт: можно. */
  buyable?: boolean
}

export interface FragmentCard extends FragmentProgress {
  item: ItemRef
}

export interface Workshop {
  shards: number
  cap: number
  /** Дневной лимит осколков из сундуков, подарка и фрагментов (сутки МСК). Старая служба не шлёт. */
  today?: { earned: number; limit: number; resetsAt: string }
  /** Начатые вещи: из сундуков фрагменты копятся до need - 1, остаток докупается за рубины (topUp). Вещи сезона потолка не имеют: клетка сборки собирает их целиком. */
  fragments?: FragmentCard[]
  /** Осколочная линия: вещи только за осколки, целиком (09.12.2026). Рубинами их не докупить; линия не вращается (rotatesAt нет). */
  workshop: { items: { item: ItemRef; cost: number; owned: boolean }[]; rotatesAt?: string | null }
}

export interface WeeklyParcel {
  hours: number
  need: number
  ready: boolean
  choices: ItemRef[] | null
  claimedAt: string | null
  resetsAt: string
}

export interface Achievement {
  code: string
  title: string
  points: number
  done: boolean
  progress?: number
  target?: number
  /**
   * Награда v2 (правка владельца 23.09.2026, 21:54: «шмотки ни за что — бред»):
   * мелочь — осколками, вехи — вещью, эксклюзив — только за трудное.
   */
  reward?: { kind: 'SHARDS'; amount: number } | { kind: 'ITEM'; item: ItemRef; exclusive?: boolean }
  /** Точка интереса: какой экран лаунчера открывает «Перейти». */
  go?: 'play' | 'servers' | 'friends' | 'builds' | 'mods' | 'skins' | 'hosting'
  /** Достижение события (`newyear`): свой блок в магазине и свои сроки. */
  group?: string
  startsAt?: string
  endsAt?: string
  /** Засчитано, а вещь ещё рисуется: придёт сама в этот день. */
  rewardAt?: string | null
}

export interface EconomyProgress {
  hours: number
  hourItems: { hours: number; item: ItemRef; owned: boolean; fragments?: FragmentProgress | null }[]
  achievements: Achievement[]
  points: number
  pointItems: { points: number; item: ItemRef; owned: boolean; fragments?: FragmentProgress | null }[]
}

/** Новые поля GET /launcher/plus поверх прежних (PlusStatus). */
export interface PlusEconomy {
  active: boolean
  paidUntil: string | null
  canceled: boolean
  priceKopecks: number
  rubiesOnPay?: number
  shardBoost?: number
  /** Уровень оплаченной подписки (магазин v2). */
  tier?: ShopTier
  /** Тарифы: PLUS и PLUS Diamond (тот же пропуск, награды сразу). */
  offers?: PlusOffer[]
}

export interface PlusOffer {
  tier: 'PLUS' | 'DIAMOND'
  priceKopecks: number
  days: number
}

const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) })

/** Магазин дня. Тот же адрес, что у старой витрины, но новая форма ответа. */
/** Опыты магазина, которые этот лаунчер умеет показать: группу назначает служба. */
const SHOP_EXPERIMENTS = 'gap_buy,shelves_v2'
export const loadShopDay = () => api<ShopDay>('/rubies/shop?exp=' + SHOP_EXPERIMENTS)
/**
 * `expect` — цена, которую видел игрок (как у `buySet`): служба, что его знает,
 * откажет при расхождении вместо того, чтобы молча списать другую сумму
 * (17.11.2026: на кнопке «◆0», списано 300–500).
 */
export const buyShopCard = (code: string, source: ShopSource, bundleId?: string, expect?: number) =>
  api<{ balance: number; granted: ItemRef[] }>('/rubies/shop/buy', post({ code, source, bundleId, ...(expect && expect > 0 ? { expect } : {}) }))

export type QuoteWhy = 'owned' | 'calendar' | 'off'

/** Сколько кодов служба оценивает за один запрос `shop/quote`. */
const QUOTE_BATCH = 40

/**
 * Цена покупки из гардероба — ровно то число, которое `shop/buy` с source=wardrobe примет
 * в `expect` (служба считает скидки PLUS, фрагменты и уже купленную расцветку сама).
 * Своей формулы у лаунчера нет: она расходилась со службой, и игрок с PLUS или фрагментами
 * получал «Цена изменилась» без выхода. null — вещь не продаётся или уже куплена.
 */
export async function quoteWardrobeWhy(codes: string[]): Promise<{ prices: Map<string, number | null>; why: Map<string, QuoteWhy> }> {
  const unique = [...new Set(codes.filter(Boolean))]
  const prices = new Map<string, number | null>()
  const why = new Map<string, QuoteWhy>()
  for (let i = 0; i < unique.length; i += QUOTE_BATCH) {
    const part = unique.slice(i, i + QUOTE_BATCH)
    const res = await api<{ prices: Record<string, number | null>; why?: Record<string, QuoteWhy> }>(
      '/rubies/shop/quote?source=wardrobe&codes=' + part.map(encodeURIComponent).join(','),
    )
    for (const code of part) {
      const v = res?.prices?.[code]
      prices.set(code, payablePrice(v) ? v : null)
      const reason = res?.why?.[code]
      if (reason) why.set(code, reason)
    }
  }
  return { prices, why }
}

export const quoteWardrobe = async (codes: string[]): Promise<Map<string, number | null>> => (await quoteWardrobeWhy(codes)).prices

/** Цена вещи и витрина, на которой служба её по этой цене продаст. */
export interface Offer {
  price: number
  source: ShopSource
}

/** Самая дешёвая полка магазина для каждой вещи; ушедшие и купленные карточки не в счёт. */
export function shelfOffers(shop: ShopDay | null | undefined, now = Date.now()): Map<string, Offer> {
  const out = new Map<string, Offer>()
  const put = (source: ShopSource, cards: (ShopCard | null | undefined)[] | undefined) => {
    for (const c of cards ?? []) {
      if (!c || c.owned || !payablePrice(c.price) || (c.leavesAt && Date.parse(c.leavesAt) <= now)) continue
      const best = out.get(c.item.code)
      if (!best || c.price < best.price) out.set(c.item.code, { price: c.price, source })
    }
  }
  put('featured', [shop?.day?.featured])
  put('deal', [shop?.day?.deal])
  put('day', shop?.day?.items)
  put('forYou', shop?.day?.forYou)
  put('night', shop?.nightMarket?.cards)
  return out
}

/**
 * Вещь из гардероба и примерки стоит столько же, сколько на своей карточке в магазине: скидку дня
 * гардероб не знает и брал за вещь дня полную цену (700 вместо 490). null — не продаётся.
 */
export const cheapest = (shelves: ReadonlyMap<string, Offer>, code: string, wardrobe: number | null | undefined): Offer | null => {
  if (!payablePrice(wardrobe)) return null
  const shelf = shelves.get(code)
  return shelf && shelf.price < wardrobe ? shelf : { price: wardrobe, source: 'wardrobe' }
}

export const loadShelves = () => api<ShopDay>('/rubies/shop').then((shop) => shelfOffers(shop))

/** Витрина не ответила — остаётся цена гардероба: покупка от неё не зависит. */
export async function quoteFitting(codes: string[]): Promise<Map<string, Offer | null>> {
  const [wardrobe, shelves] = await Promise.all([quoteWardrobe(codes), loadShelves().catch(() => new Map<string, Offer>())])
  return new Map([...wardrobe].map(([code, price]) => [code, cheapest(shelves, code, price)] as const))
}

/** Цену меньше единицы рубина за платную вещь не показываем и не продаём: это сбой данных, а не подарок. */
export const payablePrice = (price: number | null | undefined): price is number =>
  typeof price === 'number' && Number.isFinite(price) && price > 0
export interface GiftQuote {
  price: number
  basePrice: number
  discountPct: number
}
export const giftQuote = (code: string) => api<GiftQuote>('/rubies/shop/gift/quote?code=' + encodeURIComponent(code))
export const GIFT_NOTE_MAX = 140
export const giftShopItem = (code: string, to: string, source: ShopSource, requestId: string, message?: string) =>
  api<GiftQuote & { balance: number; to: { userId: string; nickname: string }; granted: ItemRef[] }>(
    '/rubies/shop/gift',
    post({ code, to, source, requestId, ...(message ? { message } : {}) }),
  )
export const claimShopGift = () =>
  api<{ balance: number; shards: number; granted: ShopGift }>('/rubies/shop/gift/claim', { method: 'POST' })
export const wishItem = (code: string, on: boolean) => api<{ wishlist: string[] }>('/rubies/shop/wish', post({ code, on }))
export const buyXray = (id: string) =>
  api<{ balance: number; item: ItemRef; chestId: string }>('/rubies/xray/buy', post({ id }))
/** Прогресс фрагментов изменился (обмен осколков, докупка): гардероб перечитывает его. */
export const FRAGMENTS_CHANGED = 'm-fragments-changed'

export const loadWorkshop = () => api<Workshop>('/rubies/shards')
export const craftItem = (code: string) =>
  api<{ shards: number; item: ItemRef; owned?: boolean; fragments?: FragmentProgress & { amount: number } }>('/rubies/shards/craft', post({ code }))
export const loadWeekly = () => api<WeeklyParcel>('/rubies/weekly')
export const claimWeekly = (code: string) =>
  api<{ item: ItemRef; fragments?: FragmentProgress & { amount: number } }>('/rubies/weekly/claim', post({ code }))
/** «Докупить фрагменты»: единственный путь собрать начатую вещь. Код - вещь-расцветка. */
/** `expect` — цена «Докупить», которую видел игрок: служба, что его знает, откажет при расхождении. */
export const completeFragments = (code: string, expect?: number) =>
  api<{ balance: number; price: number; granted: ItemRef[] }>('/rubies/fragments/complete', post({ code, ...(expect && expect > 0 ? { expect } : {}) }))
export const loadEconomyProgress = () => api<EconomyProgress>('/rubies/progress')
export const loadPlusEconomy = () => api<PlusEconomy>('/launcher/plus')

export interface PackQuest {
  code: string
  title: string
  pack: string
  packName: string
  minutes: number
  needMinutes: number
  done: boolean
  claimed: boolean
  item: ItemRef
  owned: boolean
  fragments: FragmentProgress | null
}
export interface TelegramReward {
  available: boolean
  /** Рубинов за подписку больше нет (с 18.12.2026): всегда 0, награда - вещь `item`. */
  amount: number
  /** Вещь-награда; нет в ответе службы, пока она не отдаёт картинку. */
  item?: ItemRef | null
  claimed: boolean
  linked: boolean
  linkedAs?: string | null
  botUrl: string
  channelUrl: string
}
export const loadTelegramReward = () => api<TelegramReward>('/rubies/telegram')
export const unlinkTelegram = () => api<unknown>('/users/me/tg/unlink', { method: 'POST' })
export const claimTelegramReward = () =>
  api<TelegramReward & { granted: boolean; balance: number | null }>('/rubies/telegram/claim', { method: 'POST' })

/** Задание «Вступи в Discord Millida» (11.10.2026): пара к подписке на Telegram. */
export interface DiscordReward {
  available: boolean
  /** Всегда 0: награда за вступление - вещь `item`. */
  amount: number
  item?: ItemRef | null
  claimed: boolean
  linked: boolean
  /** Имя привязанного Discord; null — награда забрана или имени нет. Старая служба не шлёт. */
  linkedAs?: string | null
  inviteUrl: string
}
export const loadDiscordReward = () => api<DiscordReward>('/rubies/discord')
export const claimDiscordReward = () =>
  api<DiscordReward & { granted: boolean; balance: number | null }>('/rubies/discord/claim', { method: 'POST' })
/** Ссылка привязки Discord к аккаунту Millida (OAuth на сайте). */
export const discordLinkUrl = () => api<{ url: string }>('/users/me/discord/link-url')

export const loadPackQuests = () => api<{ quests: PackQuest[] }>('/rubies/quests')
export const claimPackQuest = (code: string) =>
  api<{ quest: PackQuest; item: ItemRef | null }>(
    '/rubies/quests/' + encodeURIComponent(code) + '/claim',
    { method: 'POST' },
  )

/**
 * Подарок новичку: вещь целиком («Ангельский нимб»), игрок забирает её сам в магазине
 * (state/welcomeGift). Служба надевает её, если место свободно; повтор ничего не выдаёт.
 */
export interface WelcomeGift {
  item: ItemRef | null
  claimed: boolean
  granted?: boolean
  equipped?: boolean
}
export const loadWelcome = () => api<WelcomeGift>('/rubies/welcome')
export const claimWelcome = () => api<WelcomeGift>('/rubies/welcome/claim', { method: 'POST' })

// ─────────────────────────────────────────────────────────────────────────────
// Наборы и кейсы (02.10.2026, бэкенд: trade-api/launcher/rubies/sets.catalog.ts).
// Набор — образ из вещей одной темы со скидкой; кейс — случайная вещь темы,
// которой у игрока ещё нет, шансы открыты, раз в `pity` открытий — эпическая+.
// ─────────────────────────────────────────────────────────────────────────────

export type SetTheme = 'flame' | 'dark' | 'future' | 'cozy' | 'street'

export interface SetColorwayView {
  /** '' — у набора одна расцветка. */
  name: string
  /** RRGGBB для кружка-переключателя. */
  color: string | null
  items: { item: ItemRef; price: number; owned: boolean }[]
  fullPrice: number
  /** К оплате: 0 — весь набор уже свой. */
  price: number
  discountPct: number
  /** Сколько вещей уже есть. */
  have: number
  /** Цена с PLUS — только тому, у кого подписки нет. */
  plusPrice?: number
  priceRise?: { at: string; price: number }
}

export interface SetView {
  id: string
  title: string
  theme: SetTheme
  ofDay: boolean
  /** Акционный набор (новогодние −30 %): до какого времени продаётся. */
  endsAt?: string
  /** «Новогодний набор»: вся зимняя косметика одной покупкой, цена — округлённая сумма вещей, не скидка. */
  bundle?: boolean
  colorways: SetColorwayView[]
}

export interface CaseOddsView {
  rarity: Rarity
  /** Проценты ×10 (1000 = 100%). */
  weight: number
  left: number
  total: number
}

export interface CaseView {
  /** flame, dark, future, cozy, wings, pets, emotes, mythic. */
  id: string
  title: string
  /** К оплате этим игроком: скидки дня и подписки уже внутри. */
  price: number
  /** Цена без скидок: зачёркнута, если price меньше. */
  basePrice: number
  /** Цена с PLUS — только тому, у кого подписки нет. */
  plusPrice?: number
  /** Ящик дня: −30% до 00:00 МСК. */
  ofDay: boolean
  /** Цвет сундука и обложки, RRGGBB. */
  color: string
  odds: CaseOddsView[]
  /** Открытий до гарантии (1 — следующее). */
  /** Сезонный ящик (новогодний — до 10.01): до какого времени продаётся. */
  endsAt?: string
  /** 0 — полосы гарантии нет (ящики за рубины с 18.12.2026); лаунчер её не рисует. */
  pityLeft: number
  pity: number
  /** Первый платный ящик игрока: `odds` уже показаны для гарантированного открытия (эпическая и выше). */
  firstPaid?: boolean
  /** С какой редкости гарантия: эпическая у обычных, легендарная у мифического. */
  pityFrom: Rarity
  /** Сколько вещей темы ещё нет / всего. */
  left: number
  total: number
  /** Три самые дорогие вещи ящика. */
  cover: ItemRef[]
  /** Тема ящика: по слоту (крылья, питомцы…) или коллекция (вещи одного стиля из разных слотов). Старая служба не шлёт. */
  type?: 'slot' | 'collection'
  /** Шанс «вместо вещи — утешительный приз» сейчас, %: 0 на гарантии, 100 когда вещей не осталось. Старая служба не шлёт. */
  missPct?: number
  /** Промах всё равно приносит дешёвую вещь. */
  cheapItem?: boolean
  /** Бонус каждого открытия сверх награды: вид, от и до. */
  bonus?: { kind: 'shards' | 'rubies'; min: number; max: number }[]
  /** Чем платят: рубины (по умолчанию) или осколки («Осколочный»). */
  currency?: 'rubies' | 'shards'
  /** Какие утешительные призы бывают. */
  consolation?: CaseConsolation[]
  /** Названия наборов темы. */
  sets: string[]
  /** Что выпадает в каждом ящике как минимум (служба 90dde4154): «Редкая+ в каждом ящике». */
  guarantee?: { minRarity: Rarity; label: string }
  /** ×10: одно списание за `price` (9 цен), в десятке точно `floor` и выше. null — ×10 у ящика нет. */
  multi?: { count: number; price: number; basePrice: number; floor: Rarity } | null
  /** Бесплатный первый ящик ещё не взят, и этот ящик подходит. */
  freeAvailable?: boolean
}

/** Недавний редкий выпад: бегущая лента под сеткой ящиков. Только ник и вещь. */
export interface CaseDrop {
  nick: string
  item: ItemRef
  caseId: string
  at: string
}

/** Утешительный приз ящика (служба 5edc63884): вид, от и до, шанс от всех открытий, %. */
export interface CaseConsolation {
  kind: 'shards' | 'rubies'
  min: number
  max: number
  chancePct: number
}

export interface CaseContents {
  id: string
  items: { item: ItemRef; owned: boolean; chance: number }[]
  missPct?: number
  consolation?: CaseConsolation[]
}

/**
 * Награда открытия (контракт службы, ветка коллеги): ящик отдаёт несколько
 * наград по очереди — вещь, дешёвая вещь (`cheap`, вместо промаха: вещь и
 * сумма), рубины, осколки. Старая служба шлёт одну — собираем из kind/item.
 */
export interface CaseReward {
  /** fragments — только сундуки бонуса: фрагменты вещи. */
  kind: 'item' | 'cheap' | 'rubies' | 'shards' | 'fragments'
  item?: ItemRef
  amount?: number
  /** Фрагменты: сколько собрано из скольких; done — этим открытием вещь собрана целиком. */
  frag?: { have: number; need: number; done?: boolean }
  /** Вещь уже была — пришла осколками/рубинами. */
  dup?: boolean
  rarityName?: string
}

export interface CaseOpened {
  balance: number
  /** Сколько списано (скидки дня и подписки внутри). */
  price?: number
  /** item — вещь; shards и rubies — утешительный приз; cheap — дешёвая вещь вместо промаха. */
  kind?: 'item' | 'cheap' | 'shards' | 'rubies'
  /** Все награды открытия по порядку (первая — главная). */
  rewards?: CaseReward[]
  /** Для shards и rubies: сколько выдано. */
  amount?: number
  /** Для shards: сколько осколков теперь на счёте. */
  shards?: number
  /** Для shards: упёрлись в потолок — остаток выдан рубинами. */
  rubies?: number
  /** Вещь — только при kind 'item'. */
  item?: ItemRef
  rarityName?: string
  top: boolean
  pityLeft: number
  /** Сколько ящиков открыто этим запросом: 1 или 10. */
  count?: number
  /** Каждый ящик отдельно: у ×10 десять, у одиночного один. Старая служба не шлёт. */
  opens?: CaseOpenView[]
  /** Лучшая редкость среди выпавших вещей. */
  best?: Rarity
  /** ×10: последняя карта поднята до гарантии десятки. */
  multiFloorUsed?: boolean
}

/** Один ящик из ответа открытия: награды по порядку, главная редкость, сбросил ли счётчик гарантии. */
export interface CaseOpenView {
  rewards: CaseReward[]
  kind: 'item' | 'cheap' | 'rubies' | 'shards'
  rarity?: Rarity
  top: boolean
}

/** Сундук, купленный в игре (`later` у cases/open): итог тот же, что вернуло само открытие. Ничего не списывает, повторять можно. */
export const loadBoughtCase = (requestId: string) => api<CaseOpened>('/rubies/bought-cases/' + encodeURIComponent(requestId))
/** Показали: сундук уходит из списка ждущих, а вещи в игре перестают быть спрятанными. */
export const seenBoughtCase = (requestId: string) => api<unknown>('/rubies/bought-cases/' + encodeURIComponent(requestId) + '/seen', post({}))

export const loadSets = () => api<{ sets: SetView[]; refreshAt: string; plusTier?: ShopTier }>('/rubies/sets')
/** `expect` — цена, которую видел игрок: изменилась — служба откажет, и магазин обновится. */
export const buySet = (setId: string, colorway: string, expect: number) =>
  api<{ balance: number; price: number; granted: ItemRef[] }>('/rubies/sets/buy', post({ setId, colorway, expect }))
export const loadCases = () => api<{ cases: CaseView[]; drops?: CaseDrop[]; refreshAt?: string; ofDayPct?: number }>('/rubies/cases')
export const loadCaseContents = (id: string) => api<CaseContents>('/rubies/cases/' + encodeURIComponent(id))
/**
 * `requestId` — новый на каждое открытие: повтор запроса не спишет рубины дважды.
 * `count: 10` — десять ящиков одним списанием; `free` — бесплатный первый ящик.
 * `expectedPrice` — цена, которую видел игрок: изменилась — служба ответит 409 PRICE_CHANGED с новой ценой и ничего не спишет.
 */
export const openCase = (caseId: string, requestId: string, opt: { count?: 1 | 10; free?: boolean; expectedPrice?: number } = {}) =>
  api<CaseOpened>(
    '/rubies/cases/open',
    post({
      caseId,
      requestId,
      ...(opt.count === 10 ? { count: 10 } : {}),
      ...(opt.free ? { free: true } : {}),
      ...(typeof opt.expectedPrice === 'number' ? { expectedPrice: opt.expectedPrice } : {}),
    }),
  )
/**
 * Служба отказала в открытии ящика, потому что цена изменилась (409 PRICE_CHANGED), и ничего не списала.
 * Через ядро лаунчера код не доезжает (приходит строка «http 409: Цена изменилась: N»), в браузере он есть у ошибки.
 * null - это другой отказ; price null - новой цены не прочитать.
 */
export function movedCasePrice(e: unknown): { price: number | null } | null {
  const x = e as { code?: string; price?: number; message?: string } | null
  if (x && x.code === 'PRICE_CHANGED') return { price: typeof x.price === 'number' ? x.price : null }
  const m = /^(?:Error: )?http 409: Цена изменилась: (\d{1,9})/.exec(String(x && x.message ? x.message : e ?? ''))
  return m ? { price: Number(m[1]) } : null
}
/** Служба не продала вещь, потому что её цена уже другая (скидка кончилась), и ничего не списала. Новую цену называет `shop/quote`. */
export const movedItemPrice = (e: unknown): boolean => /Цена вещи изменилась/.test(String((e as { message?: string } | null)?.message ?? e ?? ''))
/** Ящики ответа по одному: из `opens`, иначе один ящик из старых плоских полей. */
export function opensOf(res: CaseOpened): CaseOpenView[] {
  if (res.opens && res.opens.length) return res.opens
  const rewards = rewardsOf(res)
  const main = rewards[0]
  return [{ rewards, kind: (res.kind ?? 'item') as CaseOpenView['kind'], rarity: main?.item?.rarity, top: res.top }]
}
/** Награды открытия: из `rewards`, иначе из одного ответа старой службы. */
export function rewardsOf(res: CaseOpened): CaseReward[] {
  if (res.rewards && res.rewards.length) return res.rewards
  const kind = res.kind ?? 'item'
  if (kind === 'item' || kind === 'cheap') return res.item ? [{ kind, item: res.item, amount: res.amount }] : []
  return [{ kind, amount: res.amount ?? 0 }]
}

export const newRequestId = (): string => {
  const c = typeof crypto !== 'undefined' ? crypto : undefined
  return c && 'randomUUID' in c ? c.randomUUID().replace(/-/g, '') : Math.random().toString(16).slice(2) + Date.now().toString(16)
}
