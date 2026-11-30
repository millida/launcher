import type { CaseView, DailyStatus, DailyTrackDay, GrantedReward, ItemRef, MonthOffer, PlayChests, Rarity, Rules, SetView, ShopDay } from './rubies'
import type { WeeklyPath, WeeklyReward, WeeklyTask } from '../components/shop/weekly'
import type { InviteOverview } from './referrals'

/*
 * Локальный режим новогоднего события (раздел «Новый год · тест», lib/nyLab).
 * Включает тестировщик; тогда lib/api отдаёт сюда запросы магазина, сезона, письма и приглашения.
 * Ответы считает этот ПК по своим часам события, нажатия («Забрать», письмо, Мастерская, докупка)
 * сохраняются только здесь. На сервер не уходит ничего, что меняет аккаунт: остальные действия
 * магазина в этом режиме отказывают с пояснением.
 *
 * Клетки сезона и вещи — заглушки из components/daily/demoNewYear (дерево лаунчера публичное,
 * настоящая таблица сезона живёт только в службе), картинки — похожие вещи живого каталога.
 */

export const NY_LOCAL_KEY = 'm-ny-local'
const DATA_KEY = 'm-ny-local-data'

export interface LocalConfig {
  /** Время события, которое выбрал тестировщик (ISO), и когда это было по часам ПК: часы идут дальше сами. */
  at: string | null
  setAt: number
  plus: boolean
  diamond: boolean
  invite: 'none' | 'waiting' | 'granted'
}

interface LocalData {
  claimed: string[]
  letter: { mood: string; item: ItemRef } | null
  weekly: Record<string, { stars: number; claimed: number[] }>
  gold: string | null
}

const DEFAULT_CONFIG: LocalConfig = { at: null, setAt: 0, plus: false, diamond: false, invite: 'none' }
const EMPTY: LocalData = { claimed: [], letter: null, weekly: {}, gold: null }

function read<T>(key: string, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null') as T | null
    return v && typeof v === 'object' ? { ...fallback, ...v } : fallback
  } catch {
    return fallback
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* без хранилища локальный режим живёт до перезапуска */
  }
}

export const localConfig = (): LocalConfig => read(NY_LOCAL_KEY, DEFAULT_CONFIG)
export const localOn = (): boolean => {
  try {
    return localStorage.getItem(NY_LOCAL_KEY) !== null
  } catch {
    return false
  }
}
export function setLocalConfig(patch: Partial<LocalConfig> | null) {
  if (patch === null) {
    try {
      localStorage.removeItem(NY_LOCAL_KEY)
    } catch {
      /* нечего выключать */
    }
    return
  }
  write(NY_LOCAL_KEY, { ...localConfig(), ...patch })
}
/** Стереть локальный прогресс: клетки, письмо, Мастерскую. */
export function resetLocalData() {
  write(DATA_KEY, EMPTY)
}
const data = (): LocalData => read(DATA_KEY, EMPTY)
const save = (d: LocalData) => write(DATA_KEY, d)

/* ---------- Часы события ---------- */

const MSK = 3 * 3_600_000
const DAY = 86_400_000
const at = (iso: string) => Date.parse(iso)

/** Даты договора, начало суток по Москве (UTC). */
export const EVENT = {
  start: at('2026-11-30T21:00:00Z'), // 01.12 00:00 МСК: сезон, Мастерская, письмо, достижения
  seasonEnd: at('2026-12-31T21:00:00Z'), // 01.01 00:00 МСК
  letterEnd: at('2026-12-25T21:00:00Z'), // письмо до 25.12 включительно
  fairStart: at('2026-12-13T21:00:00Z'), // ярмарка с 14.12
  inviteEnd: at('2026-12-31T21:00:00Z'), // приглашения до 31.12
  giveEnd: at('2027-01-12T21:00:00Z'), // посох выдаётся до 13.01
  end: at('2027-01-10T21:00:00Z'), // ящик, наборы, ярмарка, достижения, докупка — до 10.01
  workshopEnd: at('2027-01-03T21:00:00Z'), // 5-я неделя по 03.01
}

/** Время события сейчас: выбранная точка плюс прошедшее с её выбора; без выбора — часы ПК. */
export function eventNow(c = localConfig()): number {
  return c.at ? at(c.at) + (Date.now() - c.setAt) : Date.now()
}
/** Момент события → момент по часам ПК: таймеры экранов считают от Date.now(). */
const toReal = (ms: number, now = eventNow()) => new Date(ms - (now - Date.now())).toISOString()
const mskMidnightAfter = (ms: number) => (Math.floor((ms + MSK) / DAY) + 1) * DAY - MSK

/* ---------- Каталог для картинок ---------- */

type Live = (path: string) => Promise<unknown>
type CatItem = { id: string; name?: string; preview?: string | null; rarity?: string; slot?: string; tags?: string[] }
let catalog: Promise<CatItem[]> | null = null
function cat(live: Live): Promise<CatItem[]> {
  if (!catalog)
    catalog = live('/cosmetics/catalog')
      .then((c) => (c as { items?: CatItem[] } | null)?.items ?? [])
      .catch(() => [])
  return catalog
}

const refFrom = (items: CatItem[], id: string, name: string, rarity: Rarity = 'RARE'): ItemRef => {
  const it = items.find((x) => x.id === id)
  return { code: id, name, slot: it?.slot ?? 'HAT', rarity: (it?.rarity as Rarity) ?? rarity, preview: it?.preview ?? null }
}

/* ---------- Сезон ---------- */

const cellKey = (day: number, row: 'free' | 'plus') => day + ':' + row

/** Сколько клеток открыто к этому моменту: день входа = клетка, вход каждый день. */
const openCells = (now: number) => Math.min(31, Math.floor((now - EVENT.start) / DAY) + 1)

async function season(live: Live, cfg: LocalConfig): Promise<DailyStatus> {
  const { newYearCells } = await import('../components/daily/demoNewYear')
  const now = eventNow(cfg)
  const open = openCells(now)
  const claimed = new Set(data().claimed)
  const plus = cfg.plus || cfg.diamond
  const state = (n: number, row: 'free' | 'plus') =>
    row === 'plus' && !plus ? 'locked' : claimed.has(cellKey(n, row)) ? 'claimed' : n <= open || cfg.diamond ? 'ready' : 'future'
  const track = newYearCells(await cat(live)).map(
    (c, i): DailyTrackDay => ({ day: i + 1, ...c, freeState: state(i + 1, 'free'), plusState: state(i + 1, 'plus') }) as DailyTrackDay,
  )
  const next = toReal(mskMidnightAfter(now), now)
  return {
    claimedToday: !track.some((d) => d.freeState === 'ready' || d.plusState === 'ready'),
    streak: open,
    cycleDay: ((open - 1) % 7) + 1,
    todayRubies: 0,
    todayChest: null,
    graceLeft: 1,
    plus,
    plusMultiplier: 1,
    cycle: [],
    track,
    weekItem: null,
    chests: [],
    nextAt: next,
    season: { id: 'newyear-local', day: open, cells: track.length, theme: 'newyear', endsAt: toReal(EVENT.seasonEnd, now), nextUnlockAt: next },
  }
}

/** «Забрать»: клетка, «всё открытое» или старая ручка «сегодня». Сундуки сезона здесь не настоящие — в «Мои сундуки» не ложатся. */
async function claim(live: Live, cfg: LocalConfig, target: { day: number; row: 'free' | 'plus' } | 'all' | null) {
  const status = await season(live, cfg)
  const track = status.track ?? []
  const ready = (d: DailyTrackDay, row: 'free' | 'plus') => (row === 'free' ? d.freeState : d.plusState) === 'ready'
  const cells: { day: number; row: 'free' | 'plus' }[] = []
  if (target === 'all' || !target) track.forEach((d) => (['free', 'plus'] as const).forEach((row) => ready(d, row) && cells.push({ day: d.day, row })))
  else {
    if (target.row === 'plus' && !status.plus) throw new Error('http 403')
    const d = track[target.day - 1]
    if (d && ready(d, target.row)) cells.push(target)
  }
  const granted: GrantedReward[] = []
  for (const c of cells)
    for (const r of c.row === 'free' ? track[c.day - 1]!.free : track[c.day - 1]!.plus)
      granted.push({ ...r, source: c.row, day: c.day, ...(r.kind === 'FRAGMENTS' && r.assembles ? { unlocked: true } : {}) } as GrantedReward)
  const d = data()
  save({ ...d, claimed: [...new Set([...d.claimed, ...cells.map((c) => cellKey(c.day, c.row))])] })
  const after = await season(live, cfg)
  const balance = ((await live('/rubies/balance').catch(() => null)) as { balance?: number } | null)?.balance ?? 0
  return { ...after, gained: 0, chestId: null, balance, granted }
}

/* ---------- Мастерская ---------- */

/** Недели Мастерской: первая короче (01.12 — вторник), дальше с понедельника. */
function workshopWeek(now: number): { index: number; from: number; to: number; need: number } | null {
  if (now < EVENT.start || now >= EVENT.workshopEnd) return null
  const firstEnd = at('2026-12-06T21:00:00Z')
  if (now < firstEnd) return { index: 0, from: EVENT.start, to: firstEnd, need: 15 }
  const index = Math.min(4, 1 + Math.floor((now - firstEnd) / (7 * DAY)))
  const from = firstEnd + (index - 1) * 7 * DAY
  return { index, from, to: from + 7 * DAY, need: 18 }
}

/** Похожие вещи каталога вместо вещей недель: настоящие откроются в службе по неделям. */
const PRIZES: [string, string][] = [
  ['SNOWMAN', 'Вещь 1-й недели'],
  ['ICE_CROWN', 'Вещь 2-й недели'],
  ['PENGUIN', 'Вещь 3-й недели'],
  ['ICE_STAFF', 'Вещь 4-й недели'],
  ['ICE_HANDS', 'Вещь 5-й недели'],
]

async function workshop(live: Live, cfg: LocalConfig): Promise<WeeklyPath | null> {
  const now = eventNow(cfg)
  const w = workshopWeek(now)
  if (!w) return null
  const items = await cat(live)
  const prizes = PRIZES.map(([id, name]) => refFrom(items, id, name))
  const d = data()
  // Новая неделя начинается с 72 % пути: видно и задания, и докупку последних звёзд.
  const mine = d.weekly[w.index] ?? { stars: Math.ceil(w.need * 0.72), claimed: [] }
  const stars = Math.min(w.need, mine.stars)
  const plusStars = cfg.plus || cfg.diamond
  const tasks: WeeklyTask[] = [
    { code: 'hours', title: 'Тёплые посиделки', stars: plusStars ? 20 : 10, earned: Math.min(stars, plusStars ? 20 : 10), progress: Math.min(10, stars), target: 10, unit: 'ч' },
    { code: 'days', title: 'Каждый день праздник', stars: 3, earned: stars > 10 ? 3 : 0, progress: w.index === 0 ? 4 : 5, target: w.index === 0 ? 4 : 5, unit: 'дн' },
    { code: 'friend', title: 'Гости на праздник', stars: 2, earned: stars > 13 ? 2 : 0, progress: stars > 13 ? 1 : 0, target: 1 },
    { code: 'server', title: 'Новые края', stars: 1, earned: 0, progress: 0, target: 1 },
    { code: 'look', title: 'Праздничный образ', stars: 1, earned: 0, progress: 0, target: 1 },
    { code: 'call', title: 'Поздравь друга', stars: 1, earned: 0, progress: 0, target: 1 },
  ]
  const step = (at: number, reward: WeeklyReward) => ({ at, reward, claimed: mine.claimed.includes(at) })
  const collected = prizes.slice(0, w.index).map((p) => p.code).concat(mine.claimed.includes(w.need) ? [prizes[w.index]!.code] : [])
  const missing = w.need - stars
  const maxBoost = w.index === 0 ? 4 : 5
  return {
    weekKey: w.index,
    resetsAt: toReal(w.to, now),
    stars,
    need: w.need,
    prize: prizes[w.index]!,
    prizePrice: 0,
    steps: [step(7, { kind: 'SHARDS', amount: 30 }), step(14, { kind: 'SHARDS', amount: 50 }), step(w.need, { kind: 'ITEM', item: prizes[w.index]! })],
    tasks,
    plus: plusStars,
    plusHoursBoost: 2,
    boost: missing > 0 && missing <= maxBoost ? { available: true, missing, pricePerStar: 100, price: missing * 100 } : null,
    theme: 'workshop',
    collected,
    gold: collected.length >= 5 && !d.gold ? { choices: prizes } : null,
  }
}

function saveWeek(index: number, patch: { stars?: number; claimed?: number[] }) {
  const d = data()
  const cur = d.weekly[index] ?? { stars: 0, claimed: [] }
  save({ ...d, weekly: { ...d.weekly, [index]: { ...cur, ...patch } } })
}

/* ---------- Ответы ---------- */

const refuse = (code: string) => new Error('http 409: ' + code)
const blocked = () => new Error('Локальный режим: действие не отправлено на сервер')
const between = (now: number, from: number, to: number) => now >= from && now < to

export async function nyLocalAnswer<T>(pathname: string, opts: RequestInit | undefined, live: Live): Promise<T> {
  const path = pathname.split('?')[0]!
  const method = (opts?.method || 'GET').toUpperCase()
  let body: Record<string, unknown> = {}
  if (typeof opts?.body === 'string')
    try {
      body = JSON.parse(opts.body) as Record<string, unknown>
    } catch {
      /* пустое тело */
    }
  const cfg = localConfig()
  const now = eventNow(cfg)
  const inSeason = between(now, EVENT.start, EVENT.seasonEnd)
  const inEvent = between(now, EVENT.start, EVENT.end)
  const { nyShopPatch, nyElfLetter } = await import('../components/daily/demoNewYear')
  const liveT = <X,>(p: string) => live(p) as Promise<X | null>
  const out = (v: unknown) => v as T

  if (method !== 'GET') {
    if (path === '/rubies/daily/claim' || path === '/rubies/daily/claim-all') {
      if (!inSeason) throw blocked()
      const cell = body.day ? ({ day: Number(body.day), row: body.row === 'plus' ? 'plus' : 'free' } as const) : null
      return out(await claim(live, cfg, path.endsWith('all') ? 'all' : cell))
    }
    if (path === '/launcher/elf-letter') {
      if (!between(now, EVENT.start, EVENT.letterEnd)) throw refuse('CLOSED')
      if (data().letter) throw refuse('ALREADY_SENT')
      const res = (await nyElfLetter('POST', liveT)) as { item: ItemRef; wishlist: string[] }
      const item = body.mood === 'naughty' ? { ...res.item, name: 'Демо: Уголёк' } : res.item
      save({ ...data(), letter: { mood: String(body.mood), item } })
      return out({ item, wishlist: Array.isArray(body.wishes) ? body.wishes : [] })
    }
    if (path === '/rubies/fragments/complete') {
      if (now >= EVENT.end) throw refuse('SEASON_OVER')
      if (String(body.code).startsWith('demo-ny-3') || String(body.code).startsWith('demo-ny-6')) throw refuse('FINAL_ITEM')
      throw blocked()
    }
    const w = workshopWeek(now)
    if (w && path === '/rubies/weekly/claim' && typeof body.at === 'number') {
      const mine = data().weekly[w.index] ?? { stars: Math.ceil(w.need * 0.72), claimed: [] }
      saveWeek(w.index, { stars: mine.stars, claimed: [...mine.claimed, body.at] })
      const path2 = (await workshop(live, cfg))!
      const granted = path2.steps.find((s) => s.at === body.at)!.reward
      return out({ path: path2, balance: 0, shards: 0, granted })
    }
    if (w && path === '/rubies/weekly/boost') {
      const mine = data().weekly[w.index] ?? { stars: Math.ceil(w.need * 0.72), claimed: [] }
      saveWeek(w.index, { stars: mine.stars + Number(body.stars || 0), claimed: mine.claimed })
      return out({ path: await workshop(live, cfg), balance: 0 })
    }
    if (w && path === '/rubies/weekly/gold') {
      save({ ...data(), gold: String(body.code) })
      const path2 = (await workshop(live, cfg))!
      const item = path2.collected?.length ? (await cat(live)).find((x) => x.id === body.code) : null
      return out({ path: path2, granted: { ...(item ? refFrom([item], item.id, item.name ?? item.id) : path2.prize), color: 'FFD25A' } })
    }
    throw blocked()
  }

  if (path === '/rubies/daily') return out(inSeason ? await season(live, cfg) : await live(pathname))
  if (path === '/launcher/elf-letter') {
    const letter = data().letter
    return out({ open: between(now, EVENT.start, EVENT.letterEnd), endsAt: toReal(EVENT.letterEnd, now), sent: letter ? { mood: letter.mood, wishes: [], item: letter.item } : null })
  }
  if (path === '/rubies/weekly') {
    const path2 = await workshop(live, cfg)
    return out(path2 ?? (await live(pathname)))
  }

  const real = (await live(pathname)) as Record<string, unknown> | null
  if (!real || typeof real !== 'object') return out(real)

  if (path === '/rubies/rules') {
    const r = real as unknown as Rules
    if (now < EVENT.start) {
      const { newYearNext } = await import('../components/daily/demoNewYear')
      const next = newYearNext(await cat(live))
      return out({ ...r, season: { ...next, next: next?.next ? { ...next.next, startsAt: toReal(EVENT.start, now) } : null } })
    }
    return out({ ...r, season: r.season ? { ...r.season, next: null } : r.season })
  }
  if (path === '/rubies/progress') {
    const own = { ...real, achievements: ((real.achievements as { group?: string }[]) ?? []).filter((a) => a.group !== 'newyear') }
    if (!inEvent) return out(own)
    const patched = (await nyShopPatch(path, own, liveT)) as { achievements: Record<string, unknown>[] }
    return out({ ...patched, achievements: patched.achievements.map((a) => (a.group === 'newyear' ? { ...a, endsAt: toReal(EVENT.end, now) } : a)) })
  }
  if (path === '/rubies/play-chests') return out(between(now, EVENT.start, EVENT.seasonEnd) ? { ...(real as unknown as PlayChests), theme: 'newyear' } : real)
  if (path === '/launcher/referrals/me') {
    const r = real as unknown as InviteOverview
    if (now >= EVENT.giveEnd || now < EVENT.start) return out({ ...r, season: null })
    const items = await cat(live)
    return out({ ...r, season: { item: refFrom(items, 'ICE_STAFF', 'Демо: Посох Деда Мороза'), endsAt: toReal(EVENT.inviteEnd, now), state: cfg.invite } })
  }
  if (path === '/rubies/cases') {
    const cases = ((real.cases as CaseView[]) ?? []).filter((c) => c.id !== 'newyear')
    if (!inEvent || !cases[0]) return out({ ...real, cases })
    const ny: CaseView = { ...cases[0], id: 'newyear', title: 'Демо: Новогодний ящик', price: 690, basePrice: 690, ofDay: false, color: '2E7BD6', endsAt: toReal(EVENT.end, now) }
    return out({ ...real, cases: [ny, ...cases] })
  }
  if (path === '/rubies/sets') {
    const sets = ((real.sets as SetView[]) ?? []).filter((s) => !s.id.startsWith('ny_'))
    if (!inEvent || sets.length < 3) return out({ ...real, sets })
    const names: [string, string][] = [['ny_frost', 'Демо: Дед Мороз'], ['ny_tree', 'Демо: Ёлка'], ['ny_walk', 'Демо: Зимняя прогулка']]
    const ny = names.map(([id, title], i) => ({ ...sets[i]!, id, title, ofDay: false, endsAt: toReal(EVENT.end, now) }))
    return out({ ...real, sets: [...ny, ...sets] })
  }
  if (path === '/rubies/shop') {
    const s = real as unknown as ShopDay
    const items = await cat(live)
    const offer: MonthOffer | null = between(now, EVENT.start, EVENT.seasonEnd)
      ? { code: 'ny-month', title: 'Демо: предложение декабря', rubies: 3200, kopecks: 49_900, oneTime: true, endsAt: toReal(EVENT.seasonEnd, now), item: refFrom(items, 'REINDEER', 'Демо: Олень Бубенчик', 'LEGENDARY') }
      : s.monthOffer ?? null
    // Ярмарка: шесть карточек из витрины дня со скидками ярмарки, последняя — золотая −50 %.
    const pool = [...s.day.items, ...s.day.forYou].filter((c) => !c.owned).slice(0, 6)
    const fair = between(now, EVENT.fairStart, EVENT.end) && pool.length
      ? { endsAt: toReal(EVENT.end, now), theme: 'fair', cards: pool.map((c, i) => { const pct = i === pool.length - 1 ? 50 : 30 + (i % 3) * 5; return { ...c, discountPct: pct, price: Math.round((c.basePrice * (100 - pct)) / 100) } }) }
      : s.nightMarket
    return out({ ...s, monthOffer: offer, nightMarket: fair })
  }
  return out(real)
}
