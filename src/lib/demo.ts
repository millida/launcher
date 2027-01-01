/**
 * ДЕМО-ВХОД — ТОЛЬКО ДЛЯ ПРОСМОТРА В БРАУЗЕРЕ (dev).
 *
 * Включается адресом `http://127.0.0.1:5173/?preview=user` и живёт целиком
 * внутри `import.meta.env.DEV`: в релизной сборке ветка вырезается, а сам флаг
 * без параметра `preview=user` остаётся false даже в dev.
 *
 * Зачем: без приложения (Tauri) сессии Millida нет, половина экранов упирается
 * в «Войти», и посмотреть залогиненный вид в браузере нельзя. Здесь лежат
 * ответы только на те адреса, которые сервер отдаёт лишь вошедшему. Всё
 * публичное (рейтинг серверов, каталог сборок, тарифы хостинга, правила и
 * пакеты рубинов, каталог косметики, каталог плащей, витрина скинов) идёт на
 * прод живым запросом — придумывать цены нельзя.
 *
 * Выдуманы здесь только «мои» состояния: баланс, что куплено, стрик, друзья,
 * переписка, один сервер хостинга. Цены берутся из живых публичных ответов.
 */

import { demoClaim, demoStatus, liveItems } from '../components/daily/demoTrack'
import { ladderClaim, ladderRestore, ladderScenario, ladderStatus, liveCalendarItems, type LiveItems } from '../components/daily/demoLadder'
import { isTier } from '../components/daily/chestTier'
import type { DailyClaim, ShopPack } from './rubies'
import { DEMO_WALLET_CHANGED, demoRubyBalance } from './balanceAmount'
import { idbGet, idbSet } from './idbCache'
import type { DemoCatalogItem } from '../components/shop/demoGoods'
import { demoEconomy, demoTier } from '../components/shop/demoShop'
import { RARITY_NAME_SHORT, normRarity } from '../components/shop/rarity'
import { demoSets, demoTitles } from '../components/shop/demoSets'
import { demoWelcome } from '../components/shop/demoWelcome'
import { demoEffectBuy, demoEffectEquip, demoEffectShelves } from '../components/shop/demoEffects'
import { INSUFFICIENT_FUNDS_PREFIX, digitalUsdCents, kopecksForUsdCents, type MoneyView, type PriceList, type Quote } from './money'
import type { CloudBackupsStatus, WorldAutoBackup } from '../ipc/worldBackups'
import type { Tuning } from '../ipc/commands'
import type { CrashInfo } from '../ipc/events'

const demoParam = (): boolean => {
  try {
    if (typeof window === 'undefined' || typeof location === 'undefined') return false
    if ('__TAURI_INTERNALS__' in window) return false
    return new URLSearchParams(location.search).get('preview') === 'user'
  } catch {
    return false
  }
}

/** Демо-вход включён. В релизе всегда false: `import.meta.env.DEV` там константа. */
export const DEMO_USER: boolean = !!import.meta.env.DEV && demoParam()

/** Адрес прода для живых публичных данных. Читаем напрямую, чтобы не замкнуть импорт с api.ts. */
/**
 * Витрина экономики в dev-приложении (VITE_ECONOMY_SHOWCASE=1 в .env.local):
 * пока бэкенд магазина, осколков и PLUS не выкачен, эти ручки отвечают демо на
 * живых вещах каталога — владелец смотрит новый магазин в своём приложении, не
 * трогая аккаунт. Только dev: в релизе ветка вырезается сборкой.
 */
export const ECONOMY_SHOWCASE: boolean = !!import.meta.env.DEV && import.meta.env.VITE_ECONOMY_SHOWCASE === '1'
/**
 * Витрина пати в dev-приложении (VITE_PARTY_SHOWCASE=1 в .env.local): второго игрока под
 * рукой нет, поэтому ручки /party отвечают сценарием — нажал «Найти пати», через три
 * секунды «нашёлся» напарник, пишет в чат и зовёт в PvP. Только dev.
 */
export const PARTY_SHOWCASE: boolean = !!import.meta.env.DEV && import.meta.env.VITE_PARTY_SHOWCASE === '1'
const PARTY_PATHS = /^\/party(\/.*)?$/
const ECONOMY_PATHS = /^\/(rubies\/(balance|wishlist|topup|shop(\/.*)?|xray\/.*|shards(\/.*)?|weekly(\/.*)?|progress|welcome(\/claim)?)|launcher\/plus|launcher\/creator-code(\/checkout)?|creator-codes\/(public\/[^/]+|suggest))$/

function apiBase(): string {
  try {
    // В приложении без демо-входа прод напрямую режется CORS — идём через прокси Vite.
    if (ECONOMY_SHOWCASE && !DEMO_USER) return localStorage.getItem('m-api') || '/papi/v2'
    return localStorage.getItem('m-api') || 'https://api.millida.net/v2'
  } catch {
    return 'https://api.millida.net/v2'
  }
}

/** ?preview=user&money=intl shows a foreign account: dollars on any interface language. */
const demoForeign = (): boolean => {
  try {
    return new URLSearchParams(location.search).get('money') === 'intl'
  } catch {
    return false
  }
}

const DEMO_RUB_PER_USD = 90

const demoQuote = (rubKopecks: number): Quote => {
  if (!demoForeign()) return { displayCurrency: 'RUB', priceMinor: rubKopecks, chargeKopecks: rubKopecks }
  const cents = digitalUsdCents(rubKopecks)
  return { displayCurrency: 'USD', priceMinor: cents, chargeKopecks: kopecksForUsdCents(cents, DEMO_RUB_PER_USD) }
}

function demoMoney(): MoneyView {
  const usd = demoForeign()
  // ?preview=user&bal=154000 — any ruble balance, to check how long sums sit in the header.
  const bal = Number(new URLSearchParams(location.search).get('bal'))
  const DEMO_BALANCE_KOPECKS = bal > 0 ? Math.round(bal * 100) : DEMO_BALANCE_KOPECKS_DEFAULT
  return {
    region: usd ? 'INTL' : 'RU',
    displayCurrency: usd ? 'USD' : 'RUB',
    balance: {
      kopecks: DEMO_BALANCE_KOPECKS,
      displayMinor: usd ? Math.floor(DEMO_BALANCE_KOPECKS / DEMO_RUB_PER_USD) : DEMO_BALANCE_KOPECKS,
      displayCurrency: usd ? 'USD' : 'RUB',
      rate: usd ? DEMO_RUB_PER_USD : 1,
    },
    rubPerUsd: DEMO_RUB_PER_USD,
    topup: {
      RUB: { minMinor: 10000, maxMinor: 10000000, methods: ['sbp'], methodMinMinor: {} },
      USD: { minMinor: 100, maxMinor: 100000, methods: ['card_global', 'paypal'], methodMinMinor: { card_global: 500, paypal: 500 } },
    },
  }
}

async function demoPricing(): Promise<PriceList> {
  const [rules, plans] = await Promise.all([
    live<{ packs?: { items?: { code: string; kopecks: number }[] } }>('/rubies/rules'),
    live<{ code: string; ramMb: number; priceKopecks: number }[]>('/hosting/plans?brand=millida'),
  ])
  const packs = rules?.packs?.items ?? []
  return {
    displayCurrency: demoForeign() ? 'USD' : 'RUB',
    rubPerUsd: DEMO_RUB_PER_USD,
    plus: [
      { tier: 'PLUS', quote: demoQuote(29900) },
      { tier: 'DIAMOND', quote: demoQuote(53900) },
    ],
    hosting: (Array.isArray(plans) ? plans : []).filter((p) => p.priceKopecks > 0).map((p) => ({ code: p.code, ramMb: p.ramMb, quote: demoQuote(p.priceKopecks) })),
    rubies: [...packs, { code: 'starter', kopecks: 9900 }, { code: 'month', kopecks: 49900 }].map((p) => ({ code: p.code, quote: demoQuote(p.kopecks) })),
  }
}

/** Живой публичный ответ прода мимо демо-подмены. */
const liveCache = new Map<string, Promise<any>>()

/** Прод через прокси иногда висит без ответа: без срока магазин превью оставался пустыми скелетонами (18.12); одна повторная попытка. */
async function askLive(pathname: string): Promise<any> {
  const once = () =>
    fetch(apiBase() + pathname, { headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000) }).then((r) =>
      r.ok ? r.json() : Promise.reject(new Error('http ' + r.status)),
    )
  return once().catch(once)
}

/**
 * Живые публичные ответы. В собранном показе ответ прошлого захода отдаётся сразу, а свежий ложится на диск для следующего:
 * повторный вход не ждёт прод. Под dev-сервером — всегда сеть.
 */
function live<T = any>(path: string): Promise<T> {
  // Каталог без языка — тот же русский: один запрос на 1,5 МБ, а не два.
  const pathname = path === '/cosmetics/catalog' ? path + '?lang=ru' : path
  const hit = liveCache.get(pathname)
  if (hit) return hit
  const key = 'demo-live|' + pathname
  const fresh = () => askLive(pathname).then((r) => (import.meta.hot || void idbSet(key, r), r))
  const asked = (import.meta.hot ? Promise.resolve(null) : idbGet<T>(key))
    .then((row) => {
      if (!row) return fresh()
      setTimeout(() => void fresh().catch(() => null), 4000)
      return row.value
    })
    // Неудачу не запоминаем: прод иногда отвечает 502, и закэшированный ноль
    // оставил бы экран с нулевой ценой до перезагрузки вкладки.
    .catch(() => {
      liveCache.delete(pathname)
      return null
    })
  liveCache.set(pathname, asked)
  return asked as Promise<T>
}

// ── Кто «вошёл» ─────────────────────────────────────────────────────────────

export const DEMO_ID = 'demo-user'
export const DEMO_NICK = 'SlavaMine'
const demoPlayers = async () => (await import('./demoProfile.json')).default as unknown as Record<string, Record<string, unknown>>
const demoPlayer = async (nick: string) => {
  const all = await demoPlayers()
  // `?preview=user&open=profile&as=*` — свой профиль с чужими числами: новичок, одна вещь.
  const who = decodeURIComponent(nick).toLowerCase()
  const as = who === DEMO_NICK.toLowerCase() ? new URLSearchParams(location.search).get('as') : null
  return all[as ?? Object.keys(all).find((k) => k.toLowerCase() === who) ?? '*'] ?? all['*']!
}
/** Числа здесь придуманные: папка уходит в публичный репозиторий. Настоящие лежат рядом с показом, в /__show/collection.json. */
let shownReal: Promise<Record<string, Record<string, unknown>> | null> | null = null
const demoCollections = async () => {
  shownReal ??= fetch('/__show/collection.json').then((r) => (r.ok && /json/.test(r.headers.get('content-type') ?? '') ? r.json() : null), () => null)
  return (await shownReal) ?? (await demoPlayers())
}
const demoOwned = async (nick: string) => {
  const all = (await demoCollections())['#owned'] ?? {}
  const asked = new URLSearchParams(location.search).has('as') && nick.toLowerCase() === DEMO_NICK.toLowerCase()
  return asked ? undefined : all[Object.keys(all).find((k) => k.toLowerCase() === nick.toLowerCase()) ?? '']
}
/** Вещи, закреплённые в демо-профиле. */
let demoPins: string[] = []
export const DEMO_UUID = '8f3c1a0e2b7d4e6a9c05d31f7a2b8e44'
export const DEMO_UUID_DASHED = '8f3c1a0e-2b7d-4e6a-9c05-d31f7a2b8e44'
/** Копейки: 1 489 ₽ на счету. */
export const DEMO_BALANCE_KOPECKS_DEFAULT = 148_900
export const DEMO_BALANCE_KOPECKS = DEMO_BALANCE_KOPECKS_DEFAULT

/**
 * Скин демо-игрока: чистый стандартный (MHF_Steve через ручку голов). Раньше
 * брался первый из живой витрины — у того верхний слой рук и ног был в
 * зелёно-лиловых пятнах, и они лезли на каждый снимок магазина.
 */
async function demoSkinUrl(): Promise<string | null> {
  return apiBase() + '/heads/skin/' + DEMO_NICK
}

/// `&skin=hd` wears a self-uploaded 128×128 skin, so Play without PLUS hits the HD lock;
/// `&skin=hd-order` wears the same skin as a paid order, which must launch as usual.
function demoHdSkin(): { url: string; source: string } | null {
  const mode = new URLSearchParams(location.search).get('skin')
  if (mode !== 'hd' && mode !== 'hd-order') return null
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = 'gray'
    ctx.fillRect(0, 0, 128, 128)
  }
  return { url: canvas.toDataURL('image/png'), source: mode === 'hd-order' ? 'order' : 'upload' }
}

const DAY = 86_400_000
/** `&newbie` (`&newbie=2` — скин уже сменён): путь новичка по контракту docs/NEWBIE-QUESTS.md. */
const NEWBIE = import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('newbie') : null
const NB_REWARD = { skin: 20, friend: 30, server: 50, claim: 100 } as const
const NB_CLAIMED = 'm-demo-nb-claimed'
const nbClaimed = (): string[] => {
  try {
    return (sessionStorage.getItem(NB_CLAIMED) || '').split(',').filter(Boolean)
  } catch {
    return []
  }
}
/** `&old=1` — у новичка уже свой скин; `&newbie=down` — служба наград не отвечает. */
const NB_OLD = NEWBIE !== null && new URLSearchParams(location.search).has('old')
const nbSkin = () => NB_OLD || NEWBIE === '2' || !!sessionStorage.getItem('m-demo-active-skin')
const nbState: Record<string, { done: boolean; claimed: boolean }> = {
  skin: { done: false, claimed: false },
  friend: { done: false, claimed: false },
  server: { done: false, claimed: false },
  claim: { done: false, claimed: false },
}
const nbView = () => {
  const claimed = nbClaimed()
  for (const [id, v] of Object.entries(nbState)) v.claimed = claimed.includes(id)
  nbState.skin!.done = nbSkin()
  nbState.friend!.done = localStorage.getItem('m-first-steps')?.includes('"friend":"done"') ?? false
  nbState.server!.done = claimed.includes('friend') && Object.keys(localStorage).some((k) => k.startsWith('m-last-'))
  nbState.claim!.done = ['skin', 'friend', 'server'].every((k) => claimed.includes(k))
  return { eligible: true, steps: Object.entries(nbState).map(([id, v]) => ({ id, shards: NB_REWARD[id as keyof typeof NB_REWARD], ...v })) }
}
// Помощники без побочных эффектов: иначе сборщик оставлял их вызовы с верхнего
// уровня модуля в стартовом коде релиза, где демо не нужно (бюджет 14.11.2026).
const ago = /*@__NO_SIDE_EFFECTS__*/ (ms: number) => Date.now() - ms
const iso = /*@__NO_SIDE_EFFECTS__*/ (ms: number) => new Date(ms).toISOString()
/** Дата через `days` дней, строкой ISO. */
const inDays = /*@__NO_SIDE_EFFECTS__*/ (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()

// ── Друзья, заявки, группы, переписка ───────────────────────────────────────

const FRIENDS = /*@__PURE__*/ (() => ([
  { userId: 'u-kirpich', nickname: 'Kirpich', online: true, place: 'game', playing: true, serverIp: 'mc.hypixel.ru', serverName: 'Выживание Кирпича', room: { id: 'room-3', name: 'SkyFarm' }, build: 'Fabric 1.21', unread: 2, lastMessageAt: ago(7 * 60_000) },
  { userId: 'u-nastya', nickname: 'Nastya_Lis', online: true, place: 'game', playing: true, room: { id: 'room-10', name: 'Cobblemon RU' }, serverIp: 'cobble.millida.host', serverName: 'Cobblemon RU', build: 'Fabric 1.21.1', lastMessageAt: ago(3 * 3_600_000), text: 'В лаунчере', lastSeen: ago(2 * 60_000) },
  { userId: 'u-grom', nickname: 'Grom228', lastMessageAt: ago(52 * 60_000), online: true, place: 'game', playing: true, serverIp: 'play.millida.net', serverName: 'Наш выживач', room: { id: 'room-3', name: 'SkyFarm' }, build: 'Ванилла 1.21.4' },
  { userId: 'u-mihail', nickname: 'Mikhail_K', unread: 1, lastMessageAt: ago(5 * 3_600_000), online: false, lastSeen: ago(5 * 3_600_000) },
  { userId: 'u-zaya', nickname: 'Zaya', lastMessageAt: ago(2 * DAY), online: false, lastSeen: ago(2 * DAY) },
  { userId: 'u-denis', nickname: 'Denis_Pro', online: false, lastSeen: ago(9 * DAY) },
]))()

const REQ_IN = [
  { id: 'rq-1', userId: 'u-artyom', nickname: 'Artyom_Volk' },
  { id: 'rq-2', userId: 'u-sova', nickname: 'NochnayaSova' },
]
const REQ_OUT = [{ id: 'rq-3', userId: 'u-pixel', nickname: 'PixelMaster' }]

const ROOMS = /*@__PURE__*/ (() => ([
  {
    id: 'room-survival',
    title: 'Выживач по средам',
    ownerId: DEMO_ID,
    createdAt: ago(40 * DAY),
    lastMessageAt: ago(26 * 60_000),
    unread: 1,
    members: [
      { userId: DEMO_ID, role: 'owner', nickname: DEMO_NICK },
      { userId: 'u-kirpich', role: 'member', nickname: 'Kirpich' },
      { userId: 'u-grom', role: 'member', nickname: 'Grom228' },
      { userId: 'u-nastya', role: 'member', nickname: 'Nastya_Lis' },
    ],
    voice: [],
  },
  {
    id: 'room-mods',
    title: 'Сборка на модах',
    ownerId: 'u-mihail',
    createdAt: ago(12 * DAY),
    lastMessageAt: ago(3 * 3_600_000),
    members: [
      { userId: DEMO_ID, role: 'member', nickname: DEMO_NICK },
      { userId: 'u-mihail', role: 'owner', nickname: 'Mikhail_K' },
      { userId: 'u-zaya', role: 'member', nickname: 'Zaya' },
    ],
    voice: [],
  },
]))()

const CHATS: Record<
  string,
  { text: string; me?: boolean; ts: number; from?: string; fromNick?: string; id?: string; reactions?: { emoji: string; count: number }[]; replyTo?: { id: string; me?: boolean; text: string }; attachment?: { kind: string; url: string; name?: string; durationMs?: number; peaks?: number[] }; forwardedFrom?: { id: string; nickname: string } }[]
> = /*@__PURE__*/ (() => ({
  'u-kirpich': [
    { id: 'dm-k0', text: 'Ферма железа готова наполовину', ts: ago(DAY + 40 * 60_000) },
    { id: 'dm-k00', text: 'Красота. Крышу я доделаю', me: true, ts: ago(DAY + 38 * 60_000) },
    { id: 'dm-k1', text: 'Зайдёшь вечером? Ферму железа доделать надо', ts: ago(46 * 60_000) },
    { id: 'dm-k2', text: 'Зайду после восьми', me: true, ts: ago(41 * 60_000), reactions: [{ emoji: '👍', count: 1 }, { emoji: '🔥', count: 1 }] },
    { id: 'dm-k20', text: 'Что с собой взять?', me: true, ts: ago(40 * 60_000) },
    { id: 'dm-k21', text: 'Воронки. Штук двадцать, и рельсы, если остались с прошлой шахты', ts: ago(38 * 60_000), replyTo: { id: 'dm-k20', me: true, text: 'Что с собой взять?' } },
    { id: 'dm-k22', text: 'Есть 14, остальное скрафчу', me: true, ts: ago(35 * 60_000) },
    { id: 'dm-k3', text: 'Я тебе координаты скинул в группу', ts: ago(9 * 60_000) },
    { id: 'dm-k4', text: 'И возьми стекло, у нас кончилось', ts: ago(7 * 60_000) },
  ],
  'u-grom': [{ id: 'dm-g1', text: 'Го бедварс', ts: ago(60 * 60_000) }, { id: 'dm-g2', text: 'Через час, доделаю базу', me: true, ts: ago(52 * 60_000) }],
  'u-mihail': [{ id: 'dm-m1', text: 'Скинул сборку, глянь', ts: ago(5 * 3_600_000) }],
  'u-zaya': [{ id: 'dm-z1', text: 'Спасибо за стройку!', ts: ago(2 * DAY) }],
  'u-nastya': [
    { id: 'dm-n1', text: 'Смотри, что нашли под спавном', ts: ago(3 * 3_600_000 + 9 * 60_000), forwardedFrom: { id: 'u-grom', nickname: 'Grom228' } },
    { id: 'dm-n2', text: 'Видеосообщение', ts: ago(3 * 3_600_000 + 8 * 60_000), attachment: { kind: 'video', url: 'demo:circle.mp4', durationMs: 8000 } },
    { id: 'dm-n3', text: '', me: true, ts: ago(3 * 3_600_000 + 7 * 60_000), attachment: { kind: 'sticker', url: 'demo:shock', name: 'ого' } },
    { id: 'dm-n4', text: '', ts: ago(3 * 3_600_000 + 5 * 60_000), attachment: { kind: 'voice', url: 'https://cdn.millida.net/demo.mp3', durationMs: 14_000, peaks: Array.from({ length: 48 }, (_, i) => 25 + Math.round(70 * Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.31)))) } },
    { text: 'Скинь адрес сервера ещё раз', ts: ago(3 * 3_600_000) },
    { text: 'srv-demo.millida.net', me: true, ts: ago(3 * 3_600_000 - 60_000) },
  ],
  'room-survival': [
    { text: 'Собираемся в среду в девять', from: DEMO_ID, fromNick: DEMO_NICK, me: true, ts: ago(2 * DAY) },
    { text: 'Я за, только позже подключусь', from: 'u-grom', fromNick: 'Grom228', ts: ago(2 * DAY - 600_000) },
    { text: 'Координаты фермы: -240 64 810', from: 'u-kirpich', fromNick: 'Kirpich', ts: ago(26 * 60_000) },
  ],
}))()

// Стикеры и кружок показа лежат рядом со сборкой (demo-stickers.json, demo-circle.mp4), в репозитории их нет.
const demoStickers = /*@__PURE__*/ once(() => fetch('/demo-stickers.json').then((r) => (r.ok ? r.json() : { packs: [] })).catch(() => ({ packs: [] })))
const demoCircle = /*@__PURE__*/ once(() => fetch('/demo-circle.mp4').then((r) => r.blob()).then((b) => URL.createObjectURL(b)).catch(() => ''))
function once<T>(make: () => Promise<T>): () => Promise<T> {
  let kept: Promise<T> | null = null
  return () => (kept ??= make())
}
async function demoThread(id: string) {
  const messages = await Promise.all(
    (CHATS[id] || []).map(async (m) => {
      if (!m.attachment?.url.startsWith('demo:')) return m
      const name = m.attachment.url.slice(5)
      const url = m.attachment.kind === 'video' ? await demoCircle() : (await demoStickers()).packs.flatMap((p: { stickers: { id: string; url: string }[] }) => p.stickers).find((s: { id: string }) => s.id === name)?.url || '/emoji/eltaller/40.webp'
      return { ...m, attachment: { ...m.attachment, url } }
    }),
  )
  return { messages, hasMore: false, peerReadAt: ago(5 * 60_000) }
}
const DEMO_PALS = ['Kirpich', 'Grom228', 'Nastya_Lis', 'Zaya', 'Mikhail_K', 'Kirill_7', 'MiaCraft', 'MineDanya', 'Lera_Pixel', 'Tolik777', 'zhenya_pvp', 'CubeKing', 'NochnayaSova', 'Artyom_Volk', 'Max_2012', 'kotik_pvp', 'Sonya_Mine', 'DimaCraft', 'LisaFox', 'Egor4ik']
/** Сколько друзей уже пришло в показе: `&came=0…50`. */
const DEMO_CAME = Math.min(50, Math.max(0, Number(new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('came') ?? 12) || 0))
/** Награды, которые ждут решения владельца (26.12.2026); `&rewards=1` — те, что служба отдаёт сейчас. */
const richTier = (friends: number, banner: string, plusDays: number, chest: string | null, chestName: string | null, more = {}) => ({ friends, banner, plusDays, chest, chestName, perks: [], delayed: friends > 3, reached: friends <= DEMO_CAME, granted: friends <= 1, ...more })
const RICH_INVITES = {
  earned: { plusDays: ([[1, 3], [3, 7], [5, 14], [10, 30], [25, 60], [50, 90]] as const).reduce((n, [at, days]) => n + (at <= DEMO_CAME ? days : 0), DEMO_CAME), chests: 0 },
  // «Обоим» служба не выдаёт, владелец их ещё не выбирал: только по `&both=1`.
  ...(typeof location !== 'undefined' && new URLSearchParams(location.search).get('both') === '1'
    ? {
        both: [
          { when: 'joined', hours: null, plusDays: 0, chest: 'COMMON' },
          { when: 'hour', hours: null, plusDays: 2, chest: 'RARE' },
          { when: 'together', hours: 3, plusDays: 0, chest: 'EPIC' },
        ],
      }
    : null),
  tiers: [
    richTier(1, 'wood', 3, null, null),
    richTier(3, 'copper', 7, 'EPIC', 'Эпический сундук'),
    richTier(5, 'iron', 14, 'EPIC', 'Эпический сундук'),
    richTier(10, 'gold', 30, 'LEGENDARY', 'Легендарный сундук'),
    richTier(25, 'diamond', 60, 'LEGENDARY', 'Легендарный сундук', { chests: 2 }),
    richTier(50, 'netherite', 90, 'DARK', 'Сундук Визера', { perks: [{ id: 'badge-legend', kind: 'badge', name: 'Легенда' }] }),
  ],
}
const DEMO_STATE: Record<string, { pinned: number; draft: string }> = { 'u-kirpich': { pinned: 1, draft: '' }, 'u-zaya': { pinned: 0, draft: 'Завтра покажу вторую' } }
const demoLast = (id: string) => {
  const m = CHATS[id]?.slice(-1)[0]
  return m ? { id: m.id || id, text: m.text, kind: m.attachment?.kind ?? null, me: !!m.me, ts: m.ts, read: true, from: m.fromNick || '' } : null
}

// ── Хостинг: один живой сервер на бесплатном тарифе ─────────────────────────

const SERVER_ID = 'demo-server'
const SERVER = /*@__PURE__*/ (() => ({
  id: SERVER_ID,
  name: 'Наш выживач',
  slug: 'nash-vyzhivach',
  status: 'RUNNING',
  address: 'srv-demo.millida.net:25565',
  core: 'paper',
  version: '1.21.4',
  planName: 'Бесплатный',
  planCode: 'free',
  planRamMb: 2048,
  planMaxPlayers: 10,
  planFullAccess: false,
  ramMb: 2048,
  maxPlayers: 10,
  playersOnline: 3,
  planPriceKopecks: null as number | null,
  expiresAt: null as string | null,
  pendingRestart: [] as string[],
}))()

// m-demo-paid=1 — сервер на платном тарифе: открываются файлы, база, защита и прочие разделы «Ещё».
const DEMO_PAID = import.meta.env.DEV && typeof localStorage !== 'undefined' && localStorage.getItem('m-demo-paid') === '1'
if (DEMO_PAID) {
  Object.assign(SERVER, {
    planName: '8 ГБ', planCode: 'mc-8', planRamMb: 8192, planMaxPlayers: 40, planFullAccess: true, ramMb: 8192, maxPlayers: 40,
    planPriceKopecks: 67_900, expiresAt: inDays(21),
  })
}

const VDS_ID = 'demo-vds'
const VDS_MACHINE = {
  id: VDS_ID, hostname: 'bot-hub', os: 'ubuntu-24', state: 'running', ipv4: '203.0.113.7', network: 'public',
  paidUntil: inDays(12), suspendedAt: null as string | null, deletedAt: null as string | null, purgeAfter: null as string | null,
  plan: { name: '4 ГБ', cores: 2, memoryMb: 4096, diskGb: 50, priceKopecks: 39_000 },
}

const SERVER_DETAIL = /*@__PURE__*/ (() => ({
  ...SERVER,
  canDelete: true,
  customDomain: null,
  iconLocked: false,
  subscription: DEMO_PAID
    ? { status: 'active', autoRenew: true, paidUntil: inDays(21), periodDays: 30, periodMonths: 1, renewMonths: 1, priceKopecks: 67_900, cashbackKopecks: 3_395, renewChargeKopecks: 67_900, renewCurrency: 'RUB' }
    : null,
  crashReason: null,
  players: [
    { id: 'p-1', nickname: DEMO_NICK, role: 'owner', banned: false, lastJoinAt: iso(ago(30 * 60_000)) },
    { id: 'p-2', nickname: 'Kirpich', role: 'op', banned: false, lastJoinAt: iso(ago(2 * 3_600_000)) },
    { id: 'p-3', nickname: 'Grom228', role: 'player', banned: false, lastJoinAt: iso(ago(20 * 60_000)) },
    { id: 'p-4', nickname: 'Denis_Pro', role: 'player', banned: true, lastJoinAt: iso(ago(6 * DAY)) },
  ],
  rules: {
    gamemode: 'survival',
    difficulty: 'normal',
    pvp: true,
    keepInventory: false,
    whitelist: false,
    motd: 'Наш выживач',
    motdLine2: 'Заходи, места хватит',
    maxPlayers: 10,
    levelType: 'default',
    levelSeed: '',
    levelName: 'world',
    viewDistance: 8,
    simulationDistance: 6,
    spawnProtection: 16,
    allowFlight: false,
    onlineMode: false,
    millidaAuth: true,
    hardcore: false,
    commandBlocks: true,
    spawnMonsters: true,
    spawnAnimals: true,
    spawnNpcs: true,
    mobGriefing: true,
    allowNether: true,
    generateStructures: true,
    javaVersion: 21,
  },
}))()

/** Ровная, но не мёртвая картинка нагрузки: экран управления должен выглядеть живым. */
function serverStats() {
  const t = Date.now() / 1000
  return {
    running: true,
    cpuPercent: Math.round((34 + Math.sin(t / 7) * 11) * 10) / 10,
    memoryUsedMb: Math.round(1180 + Math.sin(t / 11) * 90),
    memoryLimitMb: 2048,
    diskUsedMb: 3_720,
    diskLimitMb: 10_240,
  }
}

// ── Геометрия косметики для примерки ────────────────────────────────────────
//
// Настоящие модели лежат за `GET /v2/cosmetics/models/:id`, и он отвечает 401
// без сессии — в браузере примерка мертва целиком, вещь просто не появляется
// на фигуре. Подменить их все нельзя: каждая вещь нарисована под свою развёртку
// (у каталога картинки 32×32, 36×36, 70×70, и закрашено в них 2–38% площади),
// и коробка с чужими координатами выходит прозрачной.
//
// Поэтому здесь лежат формы только для трёх вещей, чья развёртка читается по
// самой картинке: кепка (остров коробки 32×12 на картинке 32×32), плащ
// (обычная развёртка плаща 64×32) и повседневный рюкзак (остров 24×16 на
// картинке 36×36). На них примерка работает.
// У остальных ответа нет, запрос уходит на прод, приходит 401 — и экран честно
// говорит «Не удалось показать на фигуре: …». Чинится это на бэкенде: см.
// отчёт, ручке нужен публичный доступ на чтение.

/// Ответ ручки: `{ geometry }` с файлом Blockbench внутри — так его отдаёт сервер.
const geo = /*@__NO_SIDE_EFFECTS__*/ (identifier: string, size: [number, number], bones: unknown[]) => ({
  geometry: {
    format_version: '1.12.0',
    'minecraft:geometry': [
      {
        description: { identifier, texture_width: size[0], texture_height: size[1] },
        bones,
      },
    ],
  },
})

const DEMO_MODELS: Record<string, unknown> = {
  // Кепка: тулья 8×4×8, развёртка коробкой с (0, 12) на картинке 32×32 —
  // ровно тот остров, что видно в самой картинке вещи.
  'geometry.cap': geo('geometry.cap', [32, 32], [
    {
      name: 'head',
      pivot: [0, 24, 0],
      cubes: [{ origin: [-4, 28, -4], size: [8, 4, 8], inflate: 0.3, uv: [0, 12] }],
    },
  ]),
  // Плащ: коробка 10×16×1, развёртка с начала картинки — как у плаща в игре.
  'geometry.basic_cape': geo('geometry.basic_cape', [64, 32], [
    { name: 'cape', pivot: [0, 24, 2], cubes: [{ origin: [-5, 8, 2], size: [10, 16, 1], uv: [0, 0] }] },
  ]),
  // Рюкзак: 8×12×4 — ровно остров 24×16 на картинке 36×36.
  'geometry.everyday_backpack': geo('geometry.everyday_backpack', [36, 36], [
    { name: 'body', pivot: [0, 24, 0], cubes: [{ origin: [-4, 10, 2], size: [8, 12, 4], uv: [0, 0] }] },
  ]),
}

/// Вещи, у которых в демо есть форма: их примерка работает. Настоящих моделей
/// платной косметики в репозитории нет — он уходит в открытый код.
export const DEMO_MODEL_IDS = import.meta.env.DEV ? Object.keys(DEMO_MODELS) : []

const DEMO_WORN_KEY = 'm-demo-worn'
/** Во что одет демо-игрок, пока сам ничего не менял: настоящие вещи каталога, самые покупаемые зимой. */
const DEMO_OUTFIT = [
  { id: 'ICE_WINGS', slot: 'WINGS' },
  { id: 'ICE_CROWN', slot: 'HAT' },
  { id: 'Y2K_JACKET', slot: 'TOP', variant: 'Y2K_JACKET~blue' },
]

function demoWorn(): unknown[] {
  try {
    const saved = sessionStorage.getItem(DEMO_WORN_KEY)
    if (saved === null) return NEWBIE ? [] : DEMO_OUTFIT
    const v = JSON.parse(saved)
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

function saveDemoWorn(items: unknown[]) {
  try {
    sessionStorage.setItem(DEMO_WORN_KEY, JSON.stringify(items))
  } catch {}
}

/** Подарок новичку: состояние — в src/components/shop/demoWelcome.ts. */
const welcomeDemo = /* @__PURE__ */ demoWelcome({
  newbie: !!NEWBIE,
  catalog: async () => (await catalogItems()) as DemoCatalogItem[],
  worn: demoWorn,
  wear: saveDemoWorn,
})

// ── Рубины: «моё» состояние поверх живых правил и цен ───────────────────────

// Покупной запас для демо; `&rubies=0` проверяет нулевой баланс без пополнения.
const DEMO_RUBIES = import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('rubies') : null
const RUBY_BALANCE = { balance: /*@__PURE__*/ demoRubyBalance(DEMO_RUBIES, ECONOMY_SHOWCASE && !DEMO_USER), earned: 5_120, spent: 2_780 }

interface CatalogItem {
  id: string
  name: string
  slot: string
  model?: string
  preview?: string
  priceRubies?: number
  rarity?: string
  access?: string
  staffOnly?: boolean
}

// ── Свои эмоции до загрузки на сервер ───────────────────────────────────────
//
// Наборы из docs/emotes отдаёт dev-сервер (scripts/dev-cosmetic-models.mjs):
// позиции каталога — здесь, модели — через /__dev/cosmetic-models. На сервере
// они пока только у команды (staffOnly), а цену и редкость владелец задаёт
// перед запуском: демо ставит заглушки, чтобы вещь было видно на витрине.

type AuthoredItem = Omit<CatalogItem, 'rarity' | 'priceRubies'> & { names?: Record<string, string>; rarity?: string | null; priceRubies?: number | null }

let authoredAsk: Promise<AuthoredItem[]> | null = null
function authoredEmotes(): Promise<AuthoredItem[]> {
  if (!authoredAsk) {
    authoredAsk = fetch('/__dev/emote-catalog')
      .then((r) => (r.ok ? (r.json() as Promise<{ items?: AuthoredItem[] }>) : { items: [] }))
      .then((r) => (Array.isArray(r.items) ? r.items : []))
      .catch(() => [])
  }
  return authoredAsk
}

const DEMO_AUTHORED_PRICE = 999

function asDemoItem(item: AuthoredItem, lang: string): CatalogItem {
  const { names, ...rest } = item
  return {
    ...rest,
    name: names?.[lang] ?? names?.['en'] ?? item.name,
    staffOnly: false,
    priceRubies: item.priceRubies ?? DEMO_AUTHORED_PRICE,
    rarity: item.rarity ?? 'RARE',
  } as CatalogItem
}

function withAuthored(items: CatalogItem[], authored: AuthoredItem[], lang: string): CatalogItem[] {
  const known = new Set(items.map((x) => x.id))
  return [...items, ...authored.filter((x) => !known.has(x.id)).map((x) => asDemoItem(x, lang))]
}

/** Живой каталог с подмешанными своими эмоциями; без живого — ошибка, и экран повторит запрос. */
async function demoCatalog(pathname: string): Promise<{ items: CatalogItem[] }> {
  const [r, authored] = await Promise.all([live<{ items: CatalogItem[] }>(pathname), authoredEmotes()])
  if (!r || !Array.isArray(r.items)) throw new Error('catalog')
  const lang = new URLSearchParams(pathname.split('?')[1] ?? '').get('lang') ?? 'ru'
  const { DEMO_SOLD30D } = await import('./demoSold')
  const sold = (x: CatalogItem) => DEMO_SOLD30D[x.id] ?? DEMO_SOLD30D[(x as { baseId?: string }).baseId ?? ''] ?? DEMO_SOLD30D[x.id.split('~')[0]!]
  const { saleInCatalog } = await import('../components/shop/demoSale')
  return { ...r, items: saleInCatalog(withAuthored(r.items, authored, lang)).map((x) => (sold(x) && (x as { sold30d?: number }).sold30d === undefined && (x as { sales30d?: number }).sales30d === undefined ? { ...x, sold30d: sold(x) } : x)) }
}

async function catalogItems(): Promise<CatalogItem[]> {
  const [r, authored] = await Promise.all([live<{ items: CatalogItem[] }>('/cosmetics/catalog'), authoredEmotes()])
  return withAuthored(r && Array.isArray(r.items) ? r.items : [], authored, 'ru').filter((x) => x && !x.staffOnly)
}

/** Что «куплено»: первые вещи живого каталога, чтобы коллекция была не пустой. */
type DemoSkin = { id: string; kind: string; name: string; url: string; model: string; source: string; createdAt: string }
function demoSkinExtras(): DemoSkin[] {
  try {
    const v = JSON.parse(sessionStorage.getItem('m-demo-skins') || '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}
function saveDemoSkinExtras(list: DemoSkin[]) {
  try {
    sessionStorage.setItem('m-demo-skins', JSON.stringify(list))
  } catch {}
}

async function ownedCodes(): Promise<string[]> {
  // У новичка своих вещей нет, кроме забранного нимба.
  if (NEWBIE) return welcomeDemo.taken() ? ['ANGEL_HALO'] : []
  const items = await catalogItems()
  const paid = items.filter((x) => x.access === 'PURCHASE')
  const picked: string[] = []
  // Разные места на теле (владелец 18.12.2026: «Мои вещи» без своих вещей не проверить): по одной-две вещи на слот, с моделью и текстурой.
  const BY_SLOT: Record<string, number> = { HAT: 2, WINGS: 2, CAPE: 1, BACK: 2, PET: 2, TOP: 1, PANTS: 1, SHOES: 1, FACE: 1, EARS: 1, FULL_BODY: 1 }
  const seen: Record<string, number> = {}
  for (const x of paid) {
    const cap = BY_SLOT[x.slot]
    if (!cap || (seen[x.slot] ?? 0) >= cap || !x.model || !(x as { texture?: string }).texture) continue
    seen[x.slot] = (seen[x.slot] ?? 0) + 1
    picked.push(x.id)
  }
  for (let i = 0; i < paid.length && picked.length < 15; i += Math.max(1, Math.floor(paid.length / 6)))
    if (!picked.includes(paid[i]!.id)) picked.push(paid[i]!.id)
  // Вещи с демо-геометрией — обязательно свои: иначе примерку не на чем показать.
  for (const item of items)
    if (item.model && DEMO_MODELS[item.model] && !picked.includes(item.id)) picked.push(item.id)
  return picked
}

async function shopItems(slot?: string): Promise<{ items: unknown[] }> {
  const owned = new Set(await ownedCodes())
  const rubleKopecks = await live<{ packs?: { rubyKopecks?: number } }>('/rubies/rules').then(
    (r) => (r && r.packs && r.packs.rubyKopecks) || 0,
  )
  const items = (await catalogItems())
    .filter((x) => typeof x.priceRubies === 'number' && x.priceRubies! > 0)
    .filter((x) => !slot || x.slot === slot)
    .map((x) => {
      const rarity = normRarity(x.rarity) ?? 'COMMON'
      const rarityTitle = RARITY_NAME_SHORT[rarity]
      return {
        code: x.id,
        name: x.name,
        slot: x.slot,
        rarity,
        rarityTitle,
        priceRubies: x.priceRubies || 0,
        priceKopecks: Math.round((x.priceRubies || 0) * rubleKopecks),
        previewUrl: x.preview || null,
        owned: owned.has(x.id),
      }
    })
  return { items }
}

/**
 * Экономика вещей (контракт 23.09.2026): магазин дня, рентген, осколки,
 * посылка, путь, PLUS. Состояние — src/components/shop/demoShop.ts.
 * Пакеты рубинов — живые из /rubies/rules: свой список расходился с прайсом
 * (1 300 рубинов «за 349 ₽» рядом с 1 900 «за 250 ₽», 22.12.2026).
 */
// /* @__PURE__ */: демо живёт только в dev; без метки вызов считается побочным эффектом и тянет в релиз ≈50 КБ данных.
const economy = /* @__PURE__ */ demoEconomy({
  catalog: catalogItems,
  wallet: RUBY_BALANCE,
  packs: async () => (await live<{ packs?: { items?: ShopPack[] } }>('/rubies/rules'))?.packs?.items ?? [],
})

/** Наборы и кейсы (02.10.2026): тот же кошелёк, покупки видны в /cosmetics/owned. */
const setsDemo = /* @__PURE__ */ demoSets({
  catalog: async () => (await catalogItems()) as DemoCatalogItem[],
  wallet: RUBY_BALANCE,
  ownedBases: ownedCodes,
  shards: { have: async () => (await economy.workshop()).shards, add: async (n) => economy.credit({ shards: n }) },
})

/** Права демо-игрока: прежние вещи в основном цвете + купленное и подаренное. */
async function ownedWithVariants() {
  await setsDemo.ready()
  const base = await ownedCodes()
  const cat = (await catalogItems()) as DemoCatalogItem[]
  const variants: Record<string, string[]> = {}
  for (const code of base) {
    const names = (cat.find((x) => x.id === code)?.variants || []).map((v) => v.name).filter(Boolean)
    if (names.length) variants[code] = names.slice(0, 1)
  }
  const extra = setsDemo.boughtVariants()
  for (const code of Object.keys(extra)) variants[code] = Array.from(new Set([...(variants[code] || []), ...extra[code]!]))
  const items = Array.from(new Set([...base, ...setsDemo.boughtBases()]))
  const since = { ...Object.fromEntries(base.map((code, i) => [variants[code] ? code + '~' + variants[code][0] : code, Math.floor(Date.now() / 1000) - (i + 2) * 3 * 86_400])), ...setsDemo.since() }
  // Вещи подписки, как их отдаст служба: ?plus=plus|diamond — выданы до её конца, &sub=ended — подписка кончилась.
  const q = new URLSearchParams(location.search)
  const tier = q.get('plus')
  const mine = SUB_DEMO.PLUS.concat(tier === 'diamond' || q.get('sub') === 'ended' ? SUB_DEMO.DIAMOND : [])
  if (q.get('sub') === 'ended') return { items: items.filter((x) => !mine.includes(x)), variants, since, ended: mine }
  if (tier !== 'plus' && tier !== 'diamond') return { items, variants, since }
  const end = new Date(Date.now() + 19 * 86_400_000).toISOString()
  return { items: Array.from(new Set([...items, ...mine])), variants, since, until: Object.fromEntries(mine.map((x) => [x, end])) }
}
const SUB_DEMO = { PLUS: ['PUPPY', 'MILLIDA_CANDLE_SOMBRERO'], DIAMOND: ['MILLIDA_GREAT_DRAGON_WINGS', 'MILLIDA_STELLAR_HAT'] }

async function inventory() {
  const owned = await ownedCodes()
  const items = await catalogItems()
  const byId = new Map(items.map((x) => [x.id, x]))
  const rows = owned
    .map((code, i) => {
      const it = byId.get(code)
      if (!it) return null
      const rarity = normRarity(it.rarity) ?? 'COMMON'
      const rarityTitle = RARITY_NAME_SHORT[rarity]
      return {
        code,
        name: it.name,
        slot: it.slot,
        rarity,
        rarityTitle,
        previewUrl: it.preview || null,
        source: i % 3 === 0 ? 'chest' : 'shop',
        since: iso(ago((i + 2) * 3 * DAY)),
      }
    })
    .filter(Boolean) as { rarity: string }[]
  const byRarity: Record<string, number> = {}
  rows.forEach((r) => (byRarity[r.rarity] = (byRarity[r.rarity] || 0) + 1))
  return {
    items: rows,
    count: rows.length,
    catalogCount: items.length,
    worthRubies: RUBY_BALANCE.spent,
    points: rows.length * 12,
    byRarity,
  }
}

/** Живые правила; `&season-next=1` — объявлен новогодний сезон с 1 декабря (или через сутки, если оно прошло). */
async function rulesOf() {
  // Ответ показа лежит на диске с прошлого раза: время в нём старое, а по нему идёт отсчёт распродажи.
  const kept = await live<Record<string, unknown>>('/rubies/rules')
  const rules: Record<string, unknown> | null = kept && { ...kept, now: new Date().toISOString() }
  // ?jan=1 — подписка с 1 января 2027: PLUS 3 000 и DIAMOND 5 400 рубинов (владелец 24.12.2026), до этого дня служба шлёт нынешние числа.
  const season = rules?.season as { cells?: number; plus?: object; diamond?: object; track?: unknown } | undefined
  if (season?.plus && new URLSearchParams(location.search).get('jan') === '1') {
    const row = { chests: { RARE: 3, EPIC: 5, LEGEND: 1 }, shards: 895 }
    Object.assign(season, { cells: 28, plus: { ...row, rubies: 3000 }, diamond: { ...row, rubies: 5400 }, track: undefined })
  }
  // Календарь декабря: под ним батл-пас января, пока служба шлёт его клетки.
  if (rules?.season && ladderScenario() === 'now') {
    const { januaryNext } = await import('../components/daily/demoJanuary')
    const cat = await live<{ items?: { id: string; preview?: string | null }[] }>('/cosmetics/catalog')
    return { ...rules, season: { ...rules.season, next: januaryNext(cat?.items ?? []) } }
  }
  if (!rules || new URLSearchParams(location.search).get('season-next') !== '1') return rules
  const { newYearNext } = await import('../components/daily/demoNewYear')
  const cat = await live<{ items?: { id: string; preview?: string | null }[] }>('/cosmetics/catalog')
  return { ...rules, season: newYearNext(cat?.items ?? []) }
}

/**
 * Ежедневный трек по схеме 23.09.2026 (src/components/daily/demoTrack.ts):
 * день, стрик и прогресс вещи недели — «моё» состояние, вещи — из живого
 * каталога косметики. `&daily-day=1..28` — сколько клеток сезона открыто
 * (по умолчанию 4: первая забрана, три ждут), `&daily-plus=1` —
 * платная подписка, `&daily-plus=bonus` — бонусные дни без покупки,
 * `&daily-have=N` — сколько фрагментов уже собрано.
 */
let ladderItems: Promise<LiveItems> | null = null

let demoPassOwned = false

/** `&pass=1` — пропуск сезона продаётся (1 990), `&pass=b` — цена группы b (2 490), `&pass=plus` — куплен PLUS,
 * `&pass=diamond` — куплен Diamond, `&pass=ending` — PLUS кончается через 2 дня (см. demoTier). */
async function daily() {
  const base = await dailyBase()
  const mode = new URLSearchParams(location.search).get('pass')
  if (!mode) return base
  const price = mode === 'b' ? 2490 : 1990
  const tiered = demoTier() !== null
  return { ...base, pass: { owned: demoPassOwned || tiered, price, arm: (mode === 'b' ? 'b' : 'a') as 'a' | 'b', includedInPlus: true, via: (tiered ? 'plus' : demoPassOwned ? 'pass' : null) as 'plus' | 'pass' | null } }
}

async function dailyBase() {
  const q = new URLSearchParams(location.search)
  // `&nyfire=zero|day1|fire5|burned|restored|late|lost|final|diamond` — календарь v3 с огоньком (demoLadder.ts), `&plus=plus|diamond` — с подпиской.
  if (ladderScenario()) {
    ladderItems ??= live<Parameters<typeof liveCalendarItems>[0]>('/rubies/rules').then(liveCalendarItems, () => new Map())
    const items = await Promise.race([ladderItems, new Promise<null>((r) => setTimeout(() => r(null), 9000))])
    const tier = demoTier()
    return ladderStatus(tier !== null, items, tier === 'DIAMOND')
  }
  const cat = await live<{ items?: { id: string; name: string; preview?: string | null }[] }>('/cosmetics/catalog')
  // `&daily-newyear=1` — новогодний сезон на 31 клетку (demoNewYear.ts), `&daily-diamond=1` — обе строки открыты целиком.
  if (q.get('daily-newyear') === '1') {
    const { newYearCells } = await import('../components/daily/demoNewYear')
    return demoStatus({
      day: Number(q.get('daily-day')) || undefined,
      ...demoTrackAccess(q),
      newyear: newYearCells(cat?.items ?? []),
    })
  }
  // `&season=january` — батл-пас января, как он встанет 1.01 (demoJanuary.ts), `&daily-day=N` — какой день.
  if (q.get('season') === 'january') {
    const { januaryCells } = await import('../components/daily/demoJanuary')
    return demoStatus({ day: Number(q.get('daily-day')) || undefined, ...demoTrackAccess(q), cells: januaryCells(cat?.items ?? []) })
  }
  // `&daily-shields=0..2` — щиты серии на неделю (по умолчанию 1).
  const shields = q.has('daily-shields') ? Number(q.get('daily-shields')) : 1
  // `&daily-active=0` — сегодня день серии ещё не засчитан.
  return {
    ...demoStatusOf(q, cat),
    shields,
    shieldsMax: q.get('daily-plus') === '1' || q.get('daily-plus') === 'bonus' || demoTier() ? 2 : 1,
    shieldSaved: false,
    activeToday: q.get('daily-active') !== '0',
  }
}

function demoTrackAccess(q: URLSearchParams) {
  const tier = demoTier()
  const diamond = q.get('daily-diamond') === '1' || tier === 'DIAMOND'
  const paidPlus = diamond || q.get('daily-plus') === '1' || tier === 'PLUS'
  return { plus: paidPlus, diamond, passOwned: demoPassOwned, bonusPlus: !paidPlus && !demoPassOwned && q.get('daily-plus') === 'bonus' }
}

function demoStatusOf(q: URLSearchParams, cat: { items?: { id: string; name: string; preview?: string | null }[] } | null) {
  return demoStatus({
    items: liveItems(cat && cat.items),
    day: Number(q.get('daily-day')) || undefined,
    ...demoTrackAccess(q),
    have: q.has('daily-have') ? Number(q.get('daily-have')) : undefined,
    // `&daily-chests=N` — сколько сундуков уже ждёт в «Моих сундуках» (скриншоты открытия).
    chests: q.has('daily-chests') ? Number(q.get('daily-chests')) : undefined,
    // `&daily-claimed=1` — всё открытое уже забрано: виден таймер до следующего.
    claimed: q.get('daily-claimed') === '1',
  })
}

/**
 * Доски (GET /launcher/top?board=…). `&top-rank=N` — своё место (по умолчанию
 * 127), `&top-rank=0` — не на доске.
 */
function boardTop(pathname: string) {
  const q = new URLSearchParams(location.search)
  const board = new URLSearchParams(pathname.split('?')[1] || '').get('board') || 'week'
  const myRank = q.has('top-rank') ? Number(q.get('top-rank')) : 127
  const NICKS = ['markizkit', 'Samoner', 'LapisCrit', 'JLalka', 'Artem_nik', 'holy_67', 'BlenderxXx', 'Razner', 'purty7', 'mlem', 'PinPointed', 'kotok_vozduh']
  const top = board === 'streak' ? 22 : board === 'month' ? 180 : board === 'all' ? 2400 : 42
  const valueAt = (rank: number) =>
    board === 'streak' ? Math.max(1, top - Math.floor((rank - 1) / 9)) : Math.max(0.5, Math.round(top * (1 - (rank - 1) * 0.0045) * 10) / 10)
  const FRIENDS_AT: Record<number, string> = { 4: 'Kirpich', 9: 'Grom228' }
  const entry = (rank: number, nick: string, isFriend = false) => ({
    rank, nick, slug: nick.toLowerCase(), head: null, value: valueAt(rank), likes: Math.max(0, 140 - rank * 3) + (rank % 7), isFriend,
  })
  const items = Array.from({ length: 100 }, (_, i) => {
    const rank = i + 1
    if (myRank === rank) return entry(rank, DEMO_NICK)
    if (FRIENDS_AT[rank]) return entry(rank, FRIENDS_AT[rank]!, true)
    return entry(rank, NICKS[i % NICKS.length] + (i >= NICKS.length ? '_' + i : ''))
  })
  return {
    board,
    from: board === 'week' || board === 'month' ? new Date(Date.now() - (board === 'week' ? 6 : 29) * DAY).toISOString().slice(0, 10) : null,
    to: board === 'week' || board === 'month' ? new Date().toISOString().slice(0, 10) : null,
    updatedAt: new Date().toISOString(),
    items,
    // На доске огоньков своё значение — серия демо-бонуса (4 дня).
    me: myRank > 0 ? { ...entry(myRank, DEMO_NICK), ...(board === 'streak' ? { value: 4 } : {}) } : null,
    friends: [entry(4, 'Kirpich', true), entry(9, 'Grom228', true), { ...entry(2140, 'Nastya_Lis', true), value: board === 'streak' ? 2 : 3.5 }],
  }
}

/** Неоткрытые сундуки демо: магазин открывает их сам, одним раскрытием. */
/** ?play=wait — готовых сундуков нет, идёт час игры; ?play=done — на сегодня все; без параметра один готов. */
const PLAY = /*@__PURE__*/ ((mode) => ({ seconds: mode === 'done' ? 3 * 3600 : 2 * 3600 + 26 * 60, claimed: mode === 'done' ? 3 : mode === 'wait' ? 2 : 1 }))(typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('play'))
function playChests() {
  const earned = Math.min(3, Math.floor(PLAY.seconds / 3600))
  return { earned, claimed: PLAY.claimed, ready: Math.max(0, earned - PLAY.claimed), limit: 3, nextInS: earned >= 3 ? null : 3600 * (earned + 1) - PLAY.seconds, chest: 'Обычный сундук', ...(new URLSearchParams(location.search).get('ny') === '0' ? {} : { theme: 'newyear' }) }
}

const DEMO_CHESTS: { id: string; tier: string; source: string; title: string; createdAt: string }[] =
  // &chests — в «Моих сундуках» три сундука (скриншоты открытия).
  import.meta.env.DEV && typeof location !== 'undefined' && location.search.includes('chests')
    ? ['EPIC', 'RARE', 'COMMON'].map((tier, i) => ({ id: 'demo-ch-' + i, tier, source: 'playtime:hours10', title: 'За часы игры', createdAt: new Date().toISOString() }))
    : []

const COPIES = typeof location !== 'undefined' && new URLSearchParams(location.search).get('copies') === '1'
type DemoOwned = { items: string[]; variants: Record<string, string[]>; numbers?: Record<string, number> }
/** Номер и износ из самого кода: при каждом открытии показа одни и те же. */
const demoCopy = (code: string): { number: number; minted: number; wear: number } => {
  let h = 2166136261
  for (const c of code) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0
  const nice = [7, 77, 214, 1, 36, 1111, 100, 21, 385, 3][h % 10]!
  return { number: nice, minted: nice + (h % 900), wear: (h >>> 7) % 10_000 }
}
async function demoCopies() {
  const own = (await demoOwned(DEMO_NICK)) as DemoOwned | undefined
  const top = new Set((await catalogItems()).filter((x) => /MYTHIC|LEGENDARY|RELIC/.test(String((x as { rarity?: string }).rarity))).map((x) => x.id))
  const codes = own ? [...own.items.filter((c) => top.has(c)), ...Object.entries(own.variants).flatMap(([c, l]) => (top.has(c) ? l.map((v) => c + '~' + v) : []))] : []
  // И то, что падает из сундука в показе (chestDemo).
  return { copies: Object.fromEntries([...codes, 'ASTRAL_WINGS~rainbow', 'ASTRAL_WINGS~gold', 'VALKYRIE_WINGS~gold'].map((c) => [c, { ...demoCopy(c), firstEdition: true }])) }
}

/** Новогодняя ночь в показе: когда началась и сундук, который служба кладёт сама. Открыли — его больше нет. */
const NIGHT = new URLSearchParams(typeof location === 'undefined' ? '' : location.search)
const NIGHT_FROM = Date.now() + (Number(NIGHT.get('nyin')) || -60) * 1000
const NIGHT_LATE = Number(NIGHT.get('nylate')) * 1000 || 0
let nightTaken = false
const nightChests = () => (NIGHT.get('announce') === 'night' && !nightTaken && Date.now() >= Math.max(NIGHT_FROM, born) + NIGHT_LATE ? [{ id: 'demo-ny-night', tier: 'COMMON', source: 'NYNIGHT', title: 'Новогодняя ночь', createdAt: new Date().toISOString(), theme: 'newyear' }] : [])
const born = Date.now()

/** Задания магазина в демо: состояние живёт до перезагрузки вкладки. */
const TASKS_MODE = import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('tasks') || '' : ''
const taskState: Record<'telegram' | 'discord', { linked: boolean; tries: number; claimed: boolean }> = {
  telegram: { linked: TASKS_MODE === 'join' || TASKS_MODE === 'fail', tries: 0, claimed: false },
  discord: { linked: TASKS_MODE === 'join' || TASKS_MODE === 'fail', tries: 0, claimed: false },
}
/** Те же вещи, что выдаёт служба (rubies/channel-reward.ts); картинка — из живого каталога. */
const TASK_ITEM: Record<'telegram' | 'discord', { code: string; name: string; slot: string; rarity: string; preview: string | null }> = {
  telegram: { code: 'PROPELLER_HAT', name: 'Кепка с пропеллером', slot: 'HAT', rarity: 'UNCOMMON', preview: null },
  discord: { code: 'CAT_BEANIE', name: 'Шапка с ушками', slot: 'HAT', rarity: 'UNCOMMON', preview: null },
}
async function taskView(kind: 'telegram' | 'discord') {
  const hit = (await catalogItems()).find((x) => x.id === TASK_ITEM[kind].code)
  if (hit) TASK_ITEM[kind] = { code: hit.id, name: hit.name, slot: hit.slot, rarity: String((hit as { rarity?: string }).rarity || 'COMMON'), preview: hit.preview || null }
  return demoTask(kind).view()
}

function demoTask(kind: 'telegram' | 'discord') {
  const st = taskState[kind]
  const view = () => ({
    available: TASKS_MODE !== 'none',
    // Рубинов за подписку нет (18.12.2026): награда - вещь.
    amount: 0,
    item: TASK_ITEM[kind],
    claimed: st.claimed,
    linked: st.linked,
    ...(kind === 'telegram'
      ? { botUrl: 'https://t.me/MillidaServiceBot?start=demo', channelUrl: 'https://t.me/millida' }
      : { inviteUrl: 'https://discord.gg/ec8xAhDSH7' }),
  })
  const claim = async () => {
    await new Promise((r) => setTimeout(r, 1400))
    if (!st.linked) return Promise.reject(new Error('http 400'))
    st.tries += 1
    if (TASKS_MODE === 'fail') return Promise.reject(new Error('http 503'))
    if (st.tries < 2) return Promise.reject(new Error('http 400'))
    st.claimed = true
    return { ...view(), granted: true, balance: RUBY_BALANCE.balance }
  }
  return { view, claim }
}

/** Забранный бонус меняет кошелёк демо: рубины и осколки видны в шапке магазина. */
async function dailyCredit(res: DailyClaim): Promise<DailyClaim> {
  const got = res.granted || []
  const rubies = got.reduce((n, g) => n + (g.kind === 'RUBIES' ? g.amount : 0), 0)
  const shards = got.reduce((n, g) => n + (g.kind === 'SHARDS' ? g.amount : 0), 0)
  if (rubies || shards) {
    await economy.credit({ rubies, shards })
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(DEMO_WALLET_CHANGED))
  }
  return { ...res, balance: RUBY_BALANCE.balance }
}

/**
 * Код автора в демо: один настоящий код SLAVAMINE, выбор помнится до закрытия
 * вкладки, сундук за первый код — один раз. `&cc-off=1` — служба без адресов
 * кодов (как прод до выкатки): все ответы 404.
 */
const DEMO_CC_KEY = 'm-demo-creator'
const DEMO_CC_BONUS_KEY = 'm-demo-creator-bonus'
const DEMO_CREATORS: Record<string, { code: string; name: string; avatarUrl: null }> = /*@__PURE__*/ (() => ({
  SLAVAMINE: { code: 'SLAVAMINE', name: 'SlavaMine', avatarUrl: null },
  LONGEST_CODE_016: { code: 'LONGEST_CODE_016', name: 'MaxNickname_0016', avatarUrl: null },
}))()
const DEMO_FOUND = /*@__PURE__*/ (() => ([...Object.values(DEMO_CREATORS), { code: 'SLASTENA', name: 'Slastena_YT', avatarUrl: null }, { code: 'slime', name: 'SlimeQueen', avatarUrl: null }]))()
function creatorSuggest(path: string): unknown {
  const q = (new URLSearchParams(path.split('?')[1] ?? '').get('q') ?? '').toLowerCase()
  return { authors: DEMO_FOUND.filter((a) => a.code.toLowerCase().startsWith(q) || a.name.toLowerCase().startsWith(q)) }
}
const ccOff = () => new URLSearchParams(location.search).get('cc-off') === '1'
const DEMO_REFUSED: Record<string, string> = { MYCODE: 'own', OLDCODE: 'off' }
function creatorCheckout(body: any): unknown {
  if (ccOff()) return Promise.reject(new Error('http 404'))
  const code = String((body && body.code) || '').toUpperCase()
  const current = creatorCode('GET', null) as { code: string | null }
  const now = current.code ? current : null
  if (DEMO_REFUSED[code]) return { outcome: DEMO_REFUSED[code], current: now }
  if (!DEMO_CREATORS[code]) return { outcome: 'unknown', current: now }
  if (now && now.code !== code) return { outcome: 'kept', current: now }
  return { outcome: 'bound', current: creatorCode('POST', { code }) }
}
function creatorCode(method: string, body: any): unknown {
  if (ccOff()) return Promise.reject(new Error('http 404'))
  const read = () => {
    try {
      return JSON.parse(sessionStorage.getItem(DEMO_CC_KEY) || 'null')
    } catch {
      return null
    }
  }
  const write = (v: unknown) => {
    try {
      if (v) sessionStorage.setItem(DEMO_CC_KEY, JSON.stringify(v))
      else sessionStorage.removeItem(DEMO_CC_KEY)
    } catch {}
  }
  if (method === 'DELETE') {
    write(null)
    return { code: null }
  }
  if (method === 'POST') {
    const found = DEMO_CREATORS[String((body && body.code) || '').trim().toUpperCase()]
    if (!found) return Promise.reject(new Error('Код не найден'))
    const cur = { ...found, since: new Date().toISOString() }
    write(cur)
    let first = false
    try {
      first = sessionStorage.getItem(DEMO_CC_BONUS_KEY) !== '1'
      sessionStorage.setItem(DEMO_CC_BONUS_KEY, '1')
    } catch {}
    if (first) DEMO_CHESTS.push({ id: 'demo-cc-chest', tier: 'RARE', source: 'creator', title: 'Код автора', createdAt: new Date().toISOString() })
    return { ...cur, bonus: first ? { chestId: 'demo-cc-chest', tier: 'RARE' } : null }
  }
  return read() || { code: null }
}

// ── Таблица ответов ─────────────────────────────────────────────────────────

type Handler = (path: string, method: string, body: any) => unknown | Promise<unknown>

const ok = () => ({ ok: true })

/** Ответ долгого запроса: отдаём не сразу, иначе цикл опроса крутится без пауз. */
const HOLD_MS = 25_000
const hold = <T>(value: T): Promise<T> => new Promise((done) => setTimeout(() => done(value), HOLD_MS))

/** Путь без строки запроса. */
const bare = (p: string) => p.split('?')[0] || ''

let demoLfgMine: unknown = null

/* Пати в демо и в витрине dev-приложения: второго игрока под рукой нет, поэтому за
   напарников играют боты. Их можно позвать из «Позвать друга» или найти поиском; они
   здороваются, отвечают на реплики, голосуют за предложения, сами зовут в PvP и
   отмечаются готовыми — на них проверяется весь путь пати. */
interface DemoBot {
  id: string
  nick: string
  /** Через сколько бот отвечает на предложение и отмечается готовым. */
  voteMs: number
  readyMs: number
}
const DEMO_BOTS: DemoBot[] = [
  { id: 'u-kirpich', nick: 'Kirpich', voteMs: 1600, readyMs: 2400 },
  { id: 'u-grom', nick: 'Grom228', voteMs: 3400, readyMs: 4200 },
  { id: 'u-nastya', nick: 'Nastya_Lis', voteMs: 2400, readyMs: 1800 },
]
/** Боты в меню «Позвать друга» в витрине dev-приложения (в демо они и так есть среди друзей). */
export const SHOWCASE_FRIENDS: { userId: string; nickname: string; online: boolean; place: 'launcher' | 'game'; playing?: boolean; serverName?: string }[] = import.meta.env.DEV
  ? [
      { userId: 'u-kirpich', nickname: 'Kirpich', online: true, place: 'launcher' },
      { userId: 'u-grom', nickname: 'Grom228', online: true, place: 'game', playing: true, serverName: 'Анархия' },
      { userId: 'u-nastya', nickname: 'Nastya_Lis', online: true, place: 'launcher' },
    ]
  : []
const DEMO_PVP = { kind: 'server', ref: 'mpvp.millida.host', version: '', title: 'PvP-дуэли', game: '26.2' }
/** Комнаты в показе в форме `GET /v2/rooms`: наши серверы и серверы клиентов хостинга с включённой галочкой. */
const V = { type: 'vanilla', verified: true, name: '' }
const roomAgo = /*@__NO_SIDE_EFFECTS__*/ (h: number) => Date.now() - h * 3_600_000
const DEMO_ROOMS = /*@__PURE__*/ (() => ([
  { id: 'room-1', private: false, source: 'millida', name: 'Millida SMP', address: 'mpvp.millida.host', online: 214, max: 0, version: '26.2', modded: false, loader: null, modpack: null, lang: 'ru', region: 'msk', ping: 24, pack: V, onlineMode: false, packSize: null, unknownMods: 0, createdAt: roomAgo(900), mode: '' },
  { id: 'room-2', private: false, source: 'millida', name: 'Анархия MCRU', address: 'mcru.me', online: 1380, max: 0, version: '1.21.11', modded: false, loader: null, modpack: null, lang: 'ru', region: 'msk', ping: 31, pack: V, onlineMode: false, packSize: null, unknownMods: 0, createdAt: roomAgo(2000), mode: '' },
  // `&room-own=1` — своя комната, в которой пока один человек.
  ...(typeof location !== 'undefined' && new URLSearchParams(location.search).get('room-own') === '1' ? [{ id: 'room-own', private: false, source: 'hosting', name: 'Комната Славы', address: 'slava.millida.host', online: 1, max: 20, version: '1.21.11', modded: false, loader: null, modpack: null, lang: 'ru', region: 'msk', ping: 30, pack: V, onlineMode: false, packSize: null, unknownMods: 0, createdAt: roomAgo(5), mode: '', myRole: 'owner', code: 'SLAVA7' }] : []),
  { id: 'room-3', private: false, source: 'hosting', name: 'SkyFarm', address: 'skyfarm.millida.host', online: 37, max: 60, version: '1.21.11', modded: false, loader: null, modpack: null, lang: 'ru', region: 'msk', ping: 38, pack: V, onlineMode: false, packSize: null, unknownMods: 0, createdAt: roomAgo(30), mode: '', myRole: (typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('room-me')) ?? '' },
  { id: 'room-4', reserved: 1, private: false, source: 'hosting', name: 'Выживание Кирпича', address: 'kirpich.millida.host', online: 12, max: 20, version: '1.21.4', modded: false, loader: null, modpack: null, lang: 'ru', region: 'msk', ping: 41, pack: V, onlineMode: false, packSize: null, unknownMods: 0, createdAt: roomAgo(5), mode: '' },
  { id: 'room-5', private: false, source: 'hosting', name: 'BedWars у Грома', address: 'grom-bw.millida.host', online: 16, max: 16, version: '1.21.11', modded: false, loader: null, modpack: null, lang: 'ru', region: 'fra', ping: 92, pack: V, onlineMode: false, packSize: null, unknownMods: 0, createdAt: roomAgo(2), mode: 'minigame' },
  { id: 'room-6', private: false, source: 'hosting', name: 'ТехноМагия: острова', address: 'tm-isles.millida.host', online: 9, max: 30, version: '1.21.1', modded: true, loader: 'NeoForge', modpack: 'ТехноМагия', lang: 'ru', region: 'msk', ping: 45, pack: { type: 'catalog', verified: true, name: 'ТехноМагия', catalogId: 'technomagic' }, onlineMode: false, packSize: 251_658_240, unknownMods: 0, createdAt: roomAgo(48), mode: '' },
  { id: 'room-7', private: true, source: 'hosting', name: 'Прятки с друзьями', address: '', online: 3, max: 12, version: '1.21.11', modded: false, loader: null, modpack: null, lang: 'ru', region: 'msk', ping: 36, pack: V, onlineMode: false, packSize: null, unknownMods: 0, createdAt: roomAgo(1), mode: 'minigame' },
  { id: 'room-8', private: false, source: 'hosting', name: 'Creative Build', address: 'cbuild.millida.host', online: 5, max: 40, version: '1.20.1', modded: true, loader: 'Fabric', modpack: null, lang: 'ru', region: 'ams', ping: 118, pack: { type: 'custom', verified: false, name: 'Build Pack' }, onlineMode: false, packSize: null, unknownMods: 3, createdAt: roomAgo(12), mode: '' },
  { id: 'room-9', private: false, source: 'hosting', name: 'Лицензионный SMP', address: 'lic-smp.millida.host', online: 22, max: 50, version: '1.21.11', modded: false, loader: null, modpack: null, lang: 'ru', region: 'msk', ping: 29, pack: V, onlineMode: true, packSize: null, unknownMods: 0, createdAt: roomAgo(70), mode: '' },
  { id: 'room-10', reserved: 2, private: false, source: 'hosting', name: 'Cobblemon RU', address: 'cobble.millida.host', online: 41, max: 80, version: '1.21.1', modded: true, loader: 'Fabric', modpack: 'Cobblemon', lang: 'ru', region: 'msk', ping: 52, pack: { type: 'catalog', verified: true, name: 'Cobblemon Official', catalogId: 'cobblemon' }, onlineMode: false, packSize: 419_430_400, unknownMods: 0, createdAt: roomAgo(200), mode: '' },
  { id: 'room-11', private: false, source: 'hosting', name: 'Сборка Хрена', address: 'hren.millida.host', online: 2, max: 10, version: '1.20.1', modded: true, loader: 'Forge', modpack: null, lang: 'ru', region: 'nsk', ping: 186, pack: { type: 'custom', verified: false, name: '' }, onlineMode: false, packSize: null, unknownMods: 7, createdAt: roomAgo(0.5), mode: '' },
  { id: 'room-12', private: false, source: 'hosting', name: 'Lucky Blocks', address: 'lucky.millida.host', online: 14, max: 24, version: '1.21.11', modded: false, loader: null, modpack: null, lang: 'ru', region: 'msk', ping: 33, pack: V, onlineMode: false, packSize: null, unknownMods: 0, createdAt: roomAgo(9), mode: 'minigame' },
  { id: 'room-13', private: false, source: 'hosting', name: 'Chill Survival EU', address: 'chill-eu.millida.host', online: 18, max: 40, version: '1.21.11', modded: false, loader: null, modpack: null, lang: 'en', region: 'fra', ping: 74, pack: V, onlineMode: false, packSize: null, unknownMods: 0, createdAt: roomAgo(20), mode: '' },
  { id: 'room-14', private: false, source: 'hosting', name: 'Українське виживання', address: 'ua-surv.millida.host', online: 11, max: 30, version: '1.21.4', modded: false, loader: null, modpack: null, lang: 'uk', region: 'waw', ping: 63, pack: V, onlineMode: false, packSize: null, unknownMods: 0, createdAt: roomAgo(40), mode: '' },
  { id: 'room-15', private: false, source: 'hosting', name: 'Qazaq SkyBlock', address: 'kz-sky.millida.host', online: 6, max: 20, version: '1.21.11', modded: false, loader: null, modpack: null, lang: 'kk', region: 'ala', ping: 140, pack: V, onlineMode: false, packSize: null, unknownMods: 0, createdAt: roomAgo(3), mode: '' },
]))()
/** Своя комната в показе: после «Создать комнату» на платном сервере она встаёт в список. */
let demoMyRoom: any = null
const demoChat: { id: string; from: string; nick: string; text: string; at: number }[] = []
let demoChatN = 0
const DEMO_IN_ROOMS = ['Grom228', 'Kirpich', 'Nastya_Lis', 'Steve_2011', 'MineDanya', 'Lera_Pixel', 'Tolik777', 'zhenya_pvp', 'CubeKing', 'Vasya_Builder', 'NochnayaSova', 'Artyom_Volk', 'Max_2012', 'kotik_pvp', 'Sonya_Mine', 'DimaCraft', 'vlad_builds', 'Misha_X', 'LisaFox', 'Egor4ik']
/** Кто внутри: в приложении ники отдаёт сам сервер в ответе на пинг, в показе — этот список. */
export const demoInRoom = (address: string, online: number): string[] => {
  const from = [...address].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % DEMO_IN_ROOMS.length
  return Array.from({ length: Math.min(8, online) }, (_, i) => DEMO_IN_ROOMS[(from + i * 3) % DEMO_IN_ROOMS.length]!)
}
let demoInviteGone = false
let demoQueueAt = 0
/** `?host=paid` — у демо-аккаунта платный сервер хостинга; без него — бесплатный. */
const demoHostPaid = (): boolean => typeof location !== 'undefined' && new URLSearchParams(location.search).get('host') === 'paid'
let demoParty: any = null
let demoSearchAt = 0
let demoPoke: (() => void) | null = null
/** Канала с сервером в демо нет: пати перечитывается по этому толчку. */
export function setDemoPartyPoke(fn: (() => void) | null) {
  demoPoke = fn
}
const demoLine = (userId: string, nickname: string, text: string, system = false) => ({
  id: 'l' + Math.random().toString(36).slice(2), userId, nickname, text, at: Date.now(), ...(system ? { system: true } : {}),
})
const demoSay = (line: unknown) => {
  if (demoParty) demoParty.chat = [...demoParty.chat, line].slice(-40)
}
const demoSys = (text: string) => demoSay(demoLine('', '', text, true))
const demoLater = (ms: number, run: () => void) =>
  setTimeout(() => {
    if (!demoParty) return
    run()
    demoParty.rev++
    demoPoke?.()
  }, ms)
const botsIn = (): DemoBot[] => (demoParty ? DEMO_BOTS.filter((b) => demoParty.members.some((m: any) => m.userId === b.id)) : [])
const botFree = (): DemoBot | undefined => DEMO_BOTS.find((b) => !demoParty || !demoParty.members.some((m: any) => m.userId === b.id))
const demoFull = () => !!demoParty && demoParty.members.length >= demoParty.capacity
const demoOffer = (byId: string, target: any) => ({
  id: 'p' + Math.random().toString(36).slice(2), byId, target, at: Date.now(), expiresAt: Date.now() + 60_000, answers: { [byId]: true },
})
function demoAccept() {
  const target = demoParty.proposal.target
  demoParty.target = target
  demoParty.targetRev++
  demoParty.proposal = null
  for (const m of demoParty.members) {
    m.ready = false
    m.have = null
  }
  demoSys('Идём: ' + target.title)
  const rev = demoParty.targetRev
  // Боты «ставят сборку» и отмечаются готовыми — каждый в своём темпе.
  for (const b of botsIn())
    demoLater(b.readyMs, () => {
      const m = demoParty.members.find((x: any) => x.userId === b.id)
      if (m && demoParty.target && demoParty.targetRev === rev) {
        m.ready = true
        m.have = { kind: demoParty.target.kind, ref: demoParty.target.ref, version: demoParty.target.version }
      }
    })
}
/** Все в пати ответили «да» — предложение принято. */
function demoSettle() {
  const p = demoParty?.proposal
  if (p && demoParty.members.every((m: any) => p.answers[m.userId] === true)) demoAccept()
}
/** Боты отвечают на открытое предложение: тот, кто предложил, уже «за». */
function demoBotsVote() {
  const p = demoParty?.proposal
  if (!p) return
  for (const b of botsIn()) {
    if (p.answers[b.id] === true) continue
    demoLater(b.voteMs, () => {
      const cur = demoParty.proposal
      if (!cur || cur.id !== p.id) return
      cur.answers = { ...cur.answers, [b.id]: true }
      demoSettle()
    })
  }
}
function demoPropose(byId: string, nick: string, target: any) {
  demoParty.proposal = demoOffer(byId, target)
  demoSys(nick + ' предлагает: ' + target.title)
  demoBotsVote()
}
function demoPartyNew() {
  demoParty = {
    id: 'demo-party', leaderId: DEMO_ID, capacity: 10, maxCapacity: 20, targetRev: 1, rev: 1, launch: null, target: null,
    members: [{ userId: DEMO_ID, nickname: DEMO_NICK, avatarUrl: null, role: 'leader', ready: false, joinedAt: 1, have: null }],
    voice: [], chat: [], proposal: null, room: { open: false, since: null },
  }
  return demoParty
}
/* Комнаты ботов в списке «Найти пати»: у каждой своя цель; пока я не в ней — она «открыта». */
// Адрес как в ownServer.ANARCHY: импорт оттуда замыкает круг демо ↔ состояние.
const DEMO_ANARCHY = { kind: 'server', ref: 'mcru.me', version: '', title: 'Анархия MCRU', game: '1.21.11' }
const demoRooms = () =>
  DEMO_BOTS.filter((b) => !demoParty || !demoParty.members.some((m: any) => m.userId === b.id)).map((b, i) => ({
    id: 'room-' + b.id,
    host: { userId: b.id, nickname: b.nick, avatarUrl: null },
    target: i === 0 && b.id === DEMO_BOTS[0]!.id ? DEMO_PVP : DEMO_ANARCHY,
    size: 1,
    capacity: 3,
    since: Date.now() - (i + 1) * 47_000,
    members: [{ userId: b.id, nickname: b.nick, avatarUrl: null }],
  }))
/** Комнаты ботов на цель из ключа `вид|ссылка|версия`: строка «Ищут компанию» в лобби. */
function demoHere(key: string) {
  const [kind, ref] = key.split('|')
  const rooms = demoRooms().filter((r) => r.target.kind === kind && r.target.ref === ref)
  const first = rooms[0]
  return {
    rooms: rooms.length,
    people: rooms.reduce((n, r) => n + r.size, 0),
    ...(first ? { roomId: first.id } : {}),
    members: rooms.flatMap((r) => r.members).slice(0, 4),
  }
}
/** Вхожу в комнату бота: он лидер, цель уже выбрана, остаётся отметиться готовым. */
function demoJoinRoom(id: string) {
  const b = DEMO_BOTS.find((x) => 'room-' + x.id === id)
  if (!b) return false
  const target = b.id === DEMO_BOTS[0]!.id ? DEMO_PVP : DEMO_ANARCHY
  demoParty = {
    id: 'demo-party', leaderId: b.id, capacity: 10, maxCapacity: 20, targetRev: 2, rev: 1, launch: null, target,
    members: [
      { userId: b.id, nickname: b.nick, avatarUrl: null, role: 'leader', ready: true, joinedAt: 1, have: null },
      { userId: DEMO_ID, nickname: DEMO_NICK, avatarUrl: null, role: 'member', ready: false, joinedAt: Date.now(), have: null },
    ],
    voice: [{ userId: b.id, since: Date.now(), muted: false, screen: false }],
    chat: [], proposal: null, room: { open: true, since: Date.now() - 60_000 },
  }
  demoSys(DEMO_NICK + ' зашёл')
  return true
}
function demoBotJoins(b: DemoBot) {
  if (!demoParty) demoPartyNew()
  if (demoFull() || demoParty.members.some((m: any) => m.userId === b.id)) return
  demoParty.members.push({ userId: b.id, nickname: b.nick, avatarUrl: null, role: 'member', ready: false, joinedAt: Date.now(), have: null })
  demoParty.voice = [...demoParty.voice, { userId: b.id, since: Date.now(), muted: false, screen: false }]
  demoSys(b.nick + ' зашёл')
  // Зашёл в комнату с объявленной целью — сразу ставит её и отмечается готовым.
  if (demoParty.target) {
    const rev = demoParty.targetRev
    demoLater(b.readyMs, () => {
      const m = demoParty.members.find((x: any) => x.userId === b.id)
      if (m && demoParty.target && demoParty.targetRev === rev) {
        m.ready = true
        m.have = { kind: demoParty.target.kind, ref: demoParty.target.ref, version: demoParty.target.version }
      }
    })
  }
}
function demoBotLeaves(userId: string) {
  const b = DEMO_BOTS.find((x) => x.id === userId)
  demoParty.members = demoParty.members.filter((m: any) => m.userId !== userId)
  demoParty.voice = demoParty.voice.filter((v: any) => v.userId !== userId)
  if (demoParty.proposal) {
    const { [userId]: _gone, ...rest } = demoParty.proposal.answers
    demoParty.proposal.answers = rest
    if (demoParty.proposal.byId === userId) demoParty.proposal = null
  }
  demoSys((b ? b.nick : 'Игрок') + ' вышел')
  demoSettle()
}
/** Ответ бота на реплику: на «пвп» зовёт в дуэли, на остальное отвечает по смыслу. */
function demoBotReply(text: string) {
  const b = botsIn()[0]
  if (!b) return
  const t = text.toLowerCase()
  const answer = /пвп|pvp|дуэл/.test(t)
    ? 'го, кидаю'
    : /готов/.test(t)
      ? 'я тоже готов'
      : /привет|ку\b|хай|здаров/.test(t)
        ? 'привет!'
        : /минут|подожд|ща|сек/.test(t)
          ? 'ок, жду'
          : /не могу|потом|ухожу/.test(t)
            ? 'жаль, давай позже'
            : /выжив|анарх|сервер|сборк/.test(t)
              ? 'я за, предлагай кнопкой снизу'
              : ['го', 'давай', 'я за', 'ок', 'норм'][Math.floor(Math.random() * 5)]!
  demoLater(1300, () => {
    demoSay(demoLine(b.id, b.nick, answer))
    if (/пвп|pvp|дуэл/.test(t) && !demoParty.proposal) demoPropose(b.id, b.nick, DEMO_PVP)
  })
}
const demoPartyReply = () => ({ party: demoParty ? structuredClone(demoParty) : null })
if (import.meta.env.DEV && typeof location !== 'undefined' && /[?&]party=1\b/.test(location.search)) {
  demoPartyNew()
  demoBotJoins(DEMO_BOTS[0]!)
}

/* Входящее приглашение в показе: ?party=invite — Kirpich зовёт через 2 с, ?party=invite-old — оно истекает через 10 с. */
let demoInvites: any[] = []
if (import.meta.env.DEV && typeof location !== 'undefined' && /[?&]party=invite(-old)?\b/.test(location.search)) {
  const life = /party=invite-old/.test(location.search) ? 12_000 : 600_000
  setTimeout(() => {
    const b = DEMO_BOTS[0]!
    demoInvites = [{ id: 'demo-inv', partyId: 'demo-party', from: { userId: b.id, nickname: b.nick, avatarUrl: null }, size: 1, capacity: 3, title: null, expiresAt: Date.now() + life }]
    demoPoke?.()
  }, 2000)
}

/**
 * Вещь в одно нажатие в `?preview=user`: служба отвечает «страница оплаты», через 6 с
 * после открытия — «оплачено, вещь выдана». Только dev.
 */
const PAY_PATHS = /^\/launcher\/pay\/(item|pack|demo-[^/]+)$|^\/core\/wallet\/topups\/demo-[^/]+\/payment-init$/
const PAY_PREVIEW = (): boolean => {
  try {
    return !!import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('preview') && !('__TAURI_INTERNALS__' in window)
  } catch {
    return false
  }
}
const demoPays = new Map<string, number>()
const demoPayStart = (kind: string, kopecks: number) => {
  const topupId = 'demo-' + kind + '-' + Date.now().toString(36)
  demoPays.set(topupId, Date.now())
  return { status: 'topup', kind, topupId, checkoutUrl: 'https://millida.net/checkout/topup/' + topupId, amountKopecks: kopecks, missingKopecks: kopecks }
}
/** Рубины, которые «придут» с оплатой: зачисляются один раз, когда показ отметит её готовой. */
const demoPayRubies = new Map<string, number>()
/** Оплата пакета в показе: сумма та же, что на кнопке. */
async function demoPayPack(kind: string, code: string, spend = 0) {
  const shop = (await economy.shop()) as { packs?: { code: string; rubies: number; kopecks: number }[] }
  const pack = shop.packs?.find((x) => x.code === code)
  const kopecks = pack?.kopecks ?? 14_900
  const start = demoPayStart(kind, kopecks)
  demoPayRubies.set(start.topupId, (pack?.rubies ?? 0) - spend)
  return { ...start, pack: code }
}
const demoPayState = (p: string) => {
  const topupId = p.split('/').pop() || ''
  const done = Date.now() - (demoPays.get(topupId) ?? Date.now()) > 6_000
  if (done) {
    RUBY_BALANCE.balance += demoPayRubies.get(topupId) ?? 0
    demoPayRubies.delete(topupId)
  }
  return { topupId, paid: done, done, failed: false }
}

/**
 * Хостинг и комнаты при нехватке баланса (`?preview=user&bal=…`): служба отказывает с суммой, пополнение
 * с намерением «оплачивается» через 6 с, ещё через 4 с служба «создаёт» сервер. Только dev.
 */
const demoHostPays = new Map<string, { paidAt: number; name: string }>()
const demoBought: { id: string; name: string; address: string; status: string; version: string; planCode: string }[] = []
async function demoHostCreate(body: any): Promise<unknown> {
  if (!body?.planCode) return { id: 'demo-srv' }
  const quotes = await live<any[]>('/hosting/plans/quotes?brand=millida&lang=ru').catch(() => [])
  const q = (quotes || []).find((x) => x.code === body.planCode)
  const term = (q?.terms || []).find((x: any) => x.months === (body.months || 1) && !x.holiday)
  const price = term?.payKopecks ?? q?.priceMinor ?? 0
  const missing = price - demoMoney().balance.kopecks
  if (missing <= 0) return { id: 'demo-srv' }
  const ask = Math.max(Math.ceil(missing / 100) * 100, 10_000)
  return Promise.reject(
    new Error(INSUFFICIENT_FUNDS_PREFIX + JSON.stringify({ code: 'INSUFFICIENT_FUNDS', displayCurrency: 'RUB', missingMinor: missing, missingKopecks: missing, topupCurrencyOptions: [{ currency: 'RUB', amountMinor: ask }] })),
  )
}
/** «Служба» создаёт сервер через 4 с после оплаты: список серверов спрашивают уже без статуса пополнения. */
const demoHostSettle = () => {
  for (const [id, pay] of demoHostPays) {
    if (!pay.paidAt && Date.now() - (demoPays.get(id) ?? Date.now()) > 6_000) pay.paidAt = Date.now()
    if (pay.paidAt && Date.now() - pay.paidAt > 4_000 && !demoBought.some((s) => s.id === 'bought-' + id))
      demoBought.unshift({ id: 'bought-' + id, name: pay.name, address: 'demo-' + id.slice(-5) + '.millida.host', status: 'STARTING', version: '1.21.11', planCode: 'std-4' })
  }
}
const demoHostStatus = (p: string) => {
  const id = p.split('/')[4] || ''
  demoHostSettle()
  return { topupId: id, status: Date.now() - (demoPays.get(id) ?? Date.now()) > 6_000 ? 'PAID' : 'PENDING' }
}

const ROUTES: [RegExp, Handler][] = [
  [/^\/core\/wallet\/topup$/, (_p, method, body) => {
    if (method !== 'POST') return undefined
    const topupId = 'demo-host-' + Date.now().toString(36)
    demoPays.set(topupId, Date.now())
    demoHostPays.set(topupId, { paidAt: 0, name: String(body?.intent?.meta?.roomName || 'Мой сервер') })
    return { topupId }
  }],
  [/^\/core\/wallet\/topups\/demo-[^/]+\/status$/, (p) => demoHostStatus(p)],
  // `&gap=1` — служба с «Докупить недостающее»; без него её ещё нет, и окно предлагает пакет.
  [/^\/launcher\/pay\/gap$/, (_p, method) => {
    if (new URLSearchParams(location.search).get('gap') !== '1') return Promise.reject(new Error('404 Not Found'))
    if (method === 'POST') return { ...demoPayStart('ruby-pack-item', 15_800), pack: 'gap', rubies: 1110, left: 10 }
    const price = 1400
    const short = Math.max(0, price - RUBY_BALANCE.balance)
    return { price, short, arm: 'on', offer: { pack: 'gap', rubies: short + 10, left: 10, currency: 'RUB', amountMinor: 15_800, fromWallet: false } }
  }],
  [/^\/launcher\/pay\/item$/, async (_p, _m, body) => ({ ...(await demoPayPack('ruby-pack-item', String((body && body.pack) || 'pinch'))), price: 0 })],
  [/^\/launcher\/pay\/demo-[^/]+$/, (p) => demoPayState(p)],
  [/^\/launcher\/pay\/pack$/, (_p, _m, body) => demoPayPack('ruby-pack', String((body && body.pack) || 'pinch'))],
  [/^\/core\/wallet\/topups\/demo-[^/]+\/payment-init$/, (p) =>
    new URLSearchParams(location.search).has('pay-browser') ? { method: 'sbp' } : { method: 'sbp', sbpQrUrl: 'https://qr.nspk.ru/AS10003P3RH0LJ2A9ENVPIJ' + p.split('/')[4]!.slice(-6).toUpperCase() + '?type=02&bank=100000000008&sum=151100&cur=RUB&crc=C08B' }],
  [/^\/party$/, (_p, method) => {
    if (method === 'POST' && !demoParty) demoPartyNew()
    const invites = demoInvites.filter((i) => i.expiresAt > Date.now())
    return { me: DEMO_ID, invites, safety: { ageBracket: '13_15', newAccount: false }, ...demoPartyReply() }
  }],
  [/^\/party\/invites\/[^/]+\/accept$/, () => {
    const inv = demoInvites.find((i) => i.expiresAt > Date.now())
    demoInvites = []
    if (!inv) return Promise.reject(new Error('Приглашение устарело'))
    demoJoinRoom('room-' + inv.from.userId)
    if (demoParty) demoParty.room = { open: false, since: null }
    return demoPartyReply()
  }],
  [/^\/party\/invites\/[^/]+\/decline$/, () => {
    demoInvites = []
    return { ok: true }
  }],
  [/^\/rooms\/mine$/, () => {
    if (localStorage.getItem('m-demo-noserver') === '1') return { servers: [] }
    const paid = demoHostPaid()
    return {
      servers: [
        { id: SERVER_ID, name: SERVER.name, address: 'nash-vyzhivach.millida.host', version: SERVER.version, running: true, canCreateRoom: paid, isRoom: paid && !!demoMyRoom, roomId: demoMyRoom ? 'room-mine' : null, tariffEndsAt: Date.now() + 2 * 86_400_000 - 3_600_000, joins7d: 37 },
        ...(paid ? [{ id: 'demo-srv-2', name: 'Тестовый', address: 'test-srv.millida.host', version: '1.21.11', running: false, canCreateRoom: false, isRoom: false }] : []),
      ],
    }
  }],
  [/^\/rooms\/[^/]+\/players$/, () => ({
    players: ['Grom228', 'Kirpich', 'Nastya_Lis', 'Steve_2011', 'MineDanya', 'Lera_Pixel', 'Tolik777', 'zhenya_pvp', 'CubeKing', 'Vasya_Builder', 'NochnayaSova', 'Artyom_Volk'].map(
      (name, i) => ({ name, uuid: 'demo-uuid-' + i, since: Date.now() - (i * 7 + 3) * 60_000, role: i === 1 ? 'mod' : '' }),
    ),
    me: new URLSearchParams(location.search).get('room-me') === 'mod' ? 'mod' : 'owner',
  })],
  [/^\/rooms\/join$/, (_p, _m, body) => {
    const code = String(body?.code || '').toUpperCase()
    if (code === 'BAN1') return Promise.reject(Object.assign(new Error('http 403'), { code: 'ROOM_BANNED' }))
    if (code !== 'HIDE42') return Promise.reject(Object.assign(new Error('http 404'), { code: 'ROOM_NOT_FOUND' }))
    return { address: 'hide.millida.host', roomId: 'room-7' }
  }],
  // Свой сервер хостинга для просмотра панели (только DEV): один сервер, слоты миров, копии, игроки.
  [/^\/hosting\/servers\/me$/, () => (NEWBIE || localStorage.getItem('m-demo-noserver') === '1' ? [] : [demoHostServer()])],
  [/^\/hosting\/servers\/demo-srv$/, () => ({ ...demoHostServer(), rules: { gamemode: 'survival', difficulty: 'normal', pvp: true, keepInventory: true, whitelist: false }, players: [['SlavaMine', 'OWNER'], ['Grom228', 'ADMIN'], ['Nastya_Lis', 'PLAYER'], ['Kirpich', 'PLAYER'], ['MineDanya', 'PLAYER'], ['Lera_Pixel', 'PLAYER']].map(([nickname, role], i) => ({ id: 'pl' + i, nickname, role, banned: false })), subscription: { paidUntil: new Date(Date.now() + 23 * 86_400_000).toISOString() } })],
  [/^\/hosting\/servers\/demo-srv\/stats$/, () => ({ running: true, memoryUsedMb: 1800, memoryLimitMb: 4096, cpuPercent: 22, diskUsedMb: 3100, diskLimitMb: 20480 })],
  [/^\/hosting\/servers\/demo-srv\/online$/, () => ({ players: [{ name: 'Grom228', uuid: 'u1' }, { name: 'Nastya_Lis', uuid: 'u2' }, { name: 'Kirpich', uuid: 'u3' }] })],
  [/^\/hosting\/servers\/demo-srv\/backups$/, () => [0, 1, 2].map((i) => ({ id: 'b' + i, kind: 'auto', sizeMb: 420, status: 'ready', locked: false, createdAt: new Date(Date.now() - (i + 1) * 86_400_000).toISOString() }))],
  [/^\/hosting\/servers\/demo-srv\/world-slots$/, () => ({ available: true, refusal: null, active: 's1', max: 3, diskUsedMb: 3100, diskMb: 20480, slots: [{ id: 's1', name: 'Выживание', core: 'paper', version: '1.21.4', active: true, savedAt: '' }, { id: 's2', name: 'Творческий', core: 'paper', version: '1.21.4', active: false, savedAt: '' }] })],
  [/^\/hosting\/servers\/demo-srv\/installs$/, () => []],
  [/^\/hosting\/servers\/demo-srv\/(start|restart)$/, () => (demoHostWake(), { ok: true })],
  [/^\/hosting\/servers\/demo-srv\/crash$/, () => ({ reason: null, hint: { code: 'missing_dependency', title: 'Не хватает мода', advice: 'Мод Create просит Flywheel, а его нет.', action: 'content' }, lines: [] })],
  // Персональные котировки хостинга: `&exp=b` — группа B опыта «Год −40%» (как на сайте), без параметра — группа A.
  [/^\/hosting\/experiments$/, () => ({ arms: {}, trial8: new URLSearchParams(location.search).get('exp') === 'b' ? 'B' : 'A' })],
  [/^\/hosting\/plans\/quotes/, async () => {
    const list = await live<any[]>('/hosting/plans/quotes?brand=millida&lang=ru')
    if (new URLSearchParams(location.search).get('exp') !== 'b') return list
    return list.map((q) => ({
      ...q,
      terms: (q.terms || []).map((t: any) => {
        if (t.months !== 12) return t
        const listK = q.priceMinor * 12
        const pay = Math.round((listK * 0.6) / 100) * 100
        return { ...t, listKopecks: listK, discountBps: 4000, discountKopecks: listK - pay, payKopecks: pay, perMonthKopecks: Math.round(pay / 12), badge: 'лучшая цена' }
      }),
    }))
  }],
  [/^\/rooms\/demand/, () => ({ searching: 312 })],
  [/^\/rooms\/invites/, (_p, method) => {
    if (method === 'DELETE') {
      demoInviteGone = true
      return { ok: true }
    }
    const on = new URLSearchParams(location.search).get('invite') === '1' && !demoInviteGone
    return { invites: on ? [{ id: 'inv-1', from: 'Kirpich', roomId: 'room-3', roomName: 'SkyFarm' }] : [] }
  }],
  [/^\/rooms\/wizard\/plan/, async (p) => {
    // Настоящие тарифы хостинга Millida: первый платный, где комфортно помещаются игроки (сборка модов — от 8 ГБ).
    const q = new URLSearchParams(p.split('?')[1] || '')
    const slots = Number(q.get('slots')) || 10
    const modpack = q.get('pack') === 'modpack'
    const plans = ((await live<any[]>('/hosting/plans?brand=millida').catch(() => [])) || []).filter((x) => x.priceKopecks > 0).sort((a, b) => a.priceKopecks - b.priceKopecks)
    const pick = plans.find((x) => (x.playersComfort || x.maxPlayers) >= slots && (!modpack || x.ramMb >= 8192)) || plans[plans.length - 1]
    if (!pick) return Promise.reject(Object.assign(new Error('http 404'), { code: 'WIZARD_NO_PLAN' }))
    return { tariff: pick.code, name: pick.name, ram: pick.ramMb / 1024, slots: pick.playersComfort || pick.maxPlayers, priceRub: Math.round(pick.priceKopecks / 100) }
  }],
  [/^\/rooms\/[^/]+\/reserve$/, (_p, method) => (method === 'DELETE' ? { ok: true } : { reservedUntil: Date.now() + 5 * 60_000, slotsLeft: 3 })],
  [/^\/rooms\/[^/]+\/chat/, (p, method, body) => {
    if (method === 'POST') {
      demoChat.push({ id: 'm' + ++demoChatN, from: 'launcher', nick: 'Ты', text: String(body?.text || '').slice(0, 200), at: Date.now() })
      return { ok: true }
    }
    const after = Number(new URLSearchParams(p.split('?')[1] || '').get('after')) || 0
    if (!demoChat.length) {
      const seed: [string, 'game' | 'launcher', string][] = [['Grom228', 'game', 'го на спавн, ждём'], ['Kirpich', 'launcher', 'качаю сборку, 2 минуты'], ['Nastya_Lis', 'game', 'я уже тут, кто со мной?'], ['', 'game', 'Steve_2011 присоединился к игре']]
      seed.forEach(([nick, from, text], i) => demoChat.push({ id: 'm' + ++demoChatN, from, nick, text, at: Date.now() - (3 - i) * 40_000 }))
    }
    return { messages: demoChat.filter((m) => Number(m.id.slice(1)) > after) }
  }],
  [/^\/rooms\/[^/]+\/invite$/, (_p, method) => (method === 'POST' ? { ok: true } : { code: 'NASH42', link: 'https://millida.net/room/NASH42' })],
  [/^\/rooms\/[^/]+\/report$/, () => ({ ok: true })],
  [/^\/rooms\/[^/]+\/queue$/, (_p, method) => {
    if (method === 'DELETE') {
      demoQueueAt = 0
      return { ok: true }
    }
    if (method === 'POST') demoQueueAt = Date.now()
    const left = Math.max(0, 3 - Math.floor((Date.now() - demoQueueAt) / 5000))
    return { position: Math.max(1, left), freeSlots: left ? 0 : 1, ready: !left }
  }],
  [/^\/rooms\/[^/]+\/(kick|ban|mods)(\/[^/]+)?$/, () => ({ ok: true })],
  [/^\/rooms\/[^/]+$/, (_p, method, body) => {
    if (method === 'PATCH') {
      if (demoMyRoom && typeof body?.name === 'string') demoMyRoom = { ...demoMyRoom, name: body.name, private: !!body.private }
      return { ok: true }
    }
    if (method !== 'DELETE') return undefined
    demoMyRoom = null
    return { ok: true }
  }],
  [/^\/rooms$/, (_p, method, body) => {
    if (method === 'POST') {
      const bought = demoBought.find((x) => x.id === body?.serverId)
      if (bought) return { room: { address: bought.address, code: 'PAID42' } }
      if (!demoHostPaid() || body?.serverId !== SERVER_ID) return Promise.reject(Object.assign(new Error('http 403'), { code: 'PARTY_SHOWCASE_PAID_ONLY' }))
      demoMyRoom = { id: 'room-mine', private: false, source: 'hosting', name: SERVER.name, address: 'nash-vyzhivach.millida.host', online: 1, max: 20, version: SERVER.version, modded: false, loader: null, modpack: null, lang: 'ru', region: 'msk', ping: 27, pack: V, onlineMode: false, packSize: null, unknownMods: 0, createdAt: Date.now(), mode: '' }
      return { room: demoMyRoom }
    }
    const rooms = (demoMyRoom ? [...DEMO_ROOMS, demoMyRoom] : DEMO_ROOMS).map((r: any, i: number) => ({ ...r, sessionStartedAt: r.online > 0 ? Date.now() - (47 + i * 37) * 60_000 : 0 }))
    return { rooms, total: rooms.length }
  }],
  [/^\/hosting\/servers\/[^/]+\/settings$/, (_p, method, body) => {
    if (method !== 'PATCH' || typeof body?.partyShowcase !== 'boolean') return undefined
    if (!demoHostPaid()) return Promise.reject(new Error('http 403'))
    demoMyRoom = body.partyShowcase
      ? { id: 'room-mine', private: false, source: 'hosting', name: SERVER.name, address: 'nash-vyzhivach.millida.host', online: 0, max: 20, version: SERVER.version, modded: false, loader: null, modpack: null }
      : null
    return { ok: true }
  }],
  [/^\/party\/rooms$/, () => ({ rooms: demoRooms(), seeking: demoSeeking() })],
  [/^\/party\/seeking$/, (p) => {
    const key = new URLSearchParams(p.split('?')[1] || '').get('target')
    return key === null ? demoSeeking() : { ...demoSeeking(), here: demoHere(key) }
  }],
  // Ссылка-приглашение в пати: другу — одна ссылка.
  [/^\/party\/code$/, () => ({ code: 'AB23CD45', url: 'https://millida.net/party/AB23CD45', expiresAt: Date.now() + 3_600_000 })],
  [/^\/party\/quick$/, (_p, _m, body) => {
    const target = body?.target
    if (!target) return Promise.reject(new Error('Нет цели'))
    // Бот с такой целью в комнате — садимся к нему; иначе открываем свою и через 5 с к нам заходит Grom228.
    const room = demoRooms().find((r) => r.target.kind === target.kind && r.target.ref === target.ref)
    if (room && demoJoinRoom(room.id)) return { ...demoPartyReply(), joined: true }
    if (!demoParty) demoPartyNew()
    demoParty.target = target
    demoParty.targetRev++
    demoParty.room = { open: true, since: Date.now() }
    demoLater(5000, () => {
      const b = DEMO_BOTS.find((x) => x.nick === 'Grom228') || botFree()
      if (b && demoParty.room?.open && !demoFull()) demoBotJoins(b)
    })
    return { ...demoPartyReply(), joined: false }
  }],
  [/^\/party\/rooms\/[^/]+\/join$/, (p) => {
    const id = decodeURIComponent(bare(p).split('/')[3] || '')
    if (!demoJoinRoom(id)) return Promise.reject(new Error('Комнаты больше нет'))
    return demoPartyReply()
  }],
  [/^\/party\/room$/, (_p, _m, body) => {
    if (!demoParty) demoPartyNew()
    if (body?.target) {
      demoParty.target = body.target
      demoParty.targetRev++
    }
    demoParty.room = { open: !!body?.open, since: body?.open ? Date.now() : null }
    // В открытую комнату через несколько секунд заходит случайный игрок — бот.
    if (body?.open)
      demoLater(4200, () => {
        const b = botFree()
        if (b && demoParty.room?.open && !demoFull()) demoBotJoins(b)
      })
    return demoPartyReply()
  }],
  [/^\/party\/room\/close$/, () => {
    if (demoParty) demoParty.room = { open: false, since: null }
    return demoPartyReply()
  }],
  [/^\/party\/leave$/, () => {
    demoParty = null
    demoSearchAt = 0
    return { party: null }
  }],
  [/^\/party\/kick$/, (_p, _m, body) => {
    if (demoParty && body?.userId && body.userId !== DEMO_ID) demoBotLeaves(String(body.userId))
    return demoPartyReply()
  }],
  [/^\/party\/invite$/, (_p, _m, body) => {
    const b = DEMO_BOTS.find((x) => x.id === body?.userId)
    if (!demoParty) demoPartyNew()
    // Бот «видит» приглашение и заходит через пару секунд; остальным в показе звать некого.
    if (b) demoLater(2200, () => demoBotJoins(b))
    return { ok: true, simulated: !!b }
  }],
  [/^\/party\/chat$/, (_p, _m, body) => {
    if (!demoParty) return demoPartyReply()
    const text = String(body?.text || '').slice(0, 300)
    demoSay(demoLine(DEMO_ID, DEMO_NICK, text))
    demoBotReply(text)
    return demoPartyReply()
  }],
  [/^\/party\/propose$/, (_p, _m, body) => {
    if (!demoParty || !body?.target) return demoPartyReply()
    demoPropose(DEMO_ID, DEMO_NICK, body.target)
    return demoPartyReply()
  }],
  [/^\/party\/propose\/answer$/, (_p, _m, body) => {
    const p = demoParty?.proposal
    if (!p) return demoPartyReply()
    if (body?.yes) {
      p.answers = { ...p.answers, [DEMO_ID]: true }
      demoSettle()
    } else {
      demoSys(DEMO_NICK + ' не хочет: ' + p.target.title)
      demoParty.proposal = null
    }
    return demoPartyReply()
  }],
  [/^\/party\/(target|ready|launch|capacity|promote)$/, (p, _m, body) => {
    if (demoParty && /target$/.test(bare(p)) && body?.target) {
      demoParty.target = body.target
      demoParty.targetRev++
      // Лидер выбрал сервер — каждый сразу готов: в пати уже согласились играть вместе.
      for (const m of demoParty.members) {
        m.ready = m.role === 'leader'
        m.have = m.role === 'leader' ? { kind: body.target.kind, ref: body.target.ref, version: body.target.version } : null
      }
      const rev = demoParty.targetRev
      for (const b of botsIn())
        demoLater(Math.min(900, b.readyMs / 3), () => {
          const m = demoParty.members.find((x: any) => x.userId === b.id)
          if (m && demoParty.target && demoParty.targetRev === rev) {
            m.ready = true
            m.have = { kind: demoParty.target.kind, ref: demoParty.target.ref, version: demoParty.target.version }
          }
        })
    }
    if (demoParty && /ready$/.test(bare(p))) {
      const me = demoParty.members.find((m: any) => m.userId === DEMO_ID)
      if (me) {
        me.ready = !!body?.ready
        me.have = body?.have || null
      }
      // В комнате бота лидер — он: все готовы, и он запускает.
      if (me?.ready && demoParty.leaderId !== DEMO_ID && demoParty.target)
        demoLater(1800, () => {
          demoParty.launch = { seq: Date.now(), at: Date.now(), addr: null, target: demoParty.target }
        })
    }
    if (demoParty && /capacity$/.test(bare(p))) {
      const n = Number(body?.capacity)
      if (!Number.isInteger(n) || n < Math.max(2, demoParty.members.length) || n > demoParty.maxCapacity) return Promise.reject(new Error('Мест в пати — от 2 до ' + demoParty.maxCapacity))
      demoParty.capacity = n
    }
    if (demoParty && /promote$/.test(bare(p)) && body?.userId) {
      for (const m of demoParty.members) m.role = m.userId === body.userId ? 'leader' : 'member'
      demoParty.leaderId = body.userId
    }
    if (demoParty && /launch$/.test(bare(p)) && demoParty.target) {
      demoParty.launch = { seq: Date.now(), at: Date.now(), addr: body?.addr ?? null, target: demoParty.target }
    }
    return demoPartyReply()
  }],
  [/^\/party\/voice\/.*$/, () => Promise.reject(new Error('В показе голоса нет'))],
  [/^\/party\/friends$/, () => ({ parties: [] })],
  [/^\/party\/lfg\/requests$/, () => ({
    requests: demoSearchAt && Date.now() - demoSearchAt > 3000 && !demoFull() && botFree() ? [{ id: 'demo-req' }] : [],
  })],
  [/^\/party\/lfg\/requests\/[^/]+\/accept$/, () => {
    const b = botFree()
    if (b) demoBotJoins(b)
    // Поиск идёт дальше, пока пати не полная: второй бот найдётся чуть позже.
    demoSearchAt = demoFull() || !botFree() ? 0 : Date.now() + 5000
    return {}
  }],
  [/^\/party\/lfg\/remove$/, () => {
    demoLfgMine = null
    demoSearchAt = 0
    return {}
  }],
  [/^\/party\/lfg$/, (_p, method, body) => method === 'POST' ? (() => {
    const tags = (typeof body === 'string' ? JSON.parse(body) : body)?.tags
    demoLfgMine = { id: 'demo-mine', user: { userId: DEMO_ID, nickname: DEMO_NICK, avatarUrl: null }, size: 1, capacity: 3,
      createdAt: Date.now(), expiresAt: Date.now() + 3600_000, requested: false, tags }
    demoSearchAt = Date.now()
    if (!demoParty) demoPartyNew()
    return {}
  })() : method === 'GET' ? { mine: demoLfgMine, cards: [] } : undefined],
  // Код автора
  [/^\/launcher\/creator-code$/, (_p, method, body) => creatorCode(method, body)],
  [/^\/launcher\/creator-code\/checkout$/, (_p, _m, body) => creatorCheckout(body)],
  [/^\/creator-codes\/suggest(\?|$)/, (p) => creatorSuggest(p)],
  [/^\/creator-codes\/public\/[^/]+$/, (p) => {
    if (ccOff()) return Promise.reject(new Error('http 404'))
    const c = DEMO_CREATORS[decodeURIComponent(bare(p).split('/').pop() || '').toUpperCase()]
    return c || Promise.reject(new Error('Код не найден'))
  }],
  // Кто я, кошелёк, приватность
  [/^\/users\/me$/, async () => ({
    id: DEMO_ID,
    nickname: DEMO_NICK,
    avatarUrl: null,
    email: 'demo@millida.net',
    createdAt: iso(ago(400 * DAY)),
  })],
  [/^\/users\/me\/privacy$/, (_p, _m, body) => ({
    showActivity: true,
    showFriends: true,
    showPlaytime: true,
    showAchievements: true,
    showMarket: false,
    showServers: true,
    ...(body || {}),
  })],
  [/^\/me\/money$/, () => demoMoney()],
  [/^\/pricing$/, () => demoPricing()],
  // Каталог: одна покупка, у платной сборки доступа нет — видно и «Купить», и «Куплено».
  [/^\/catalog\/purchases\/me$/, () => [
    {
      id: 'demo-p1',
      item: {
        slug: 'bsl-shaders-dlya-minecraft',
        title: 'BSL Shaders',
        type: 'SHADER',
        iconUrl: 'https://cdn.millida.trade/forum/dl/90b5702e-dd02-4fd8-ba3b-01e8a23a5812.webp',
      },
      kind: 'ONE_TIME',
      status: 'SETTLED',
      amountKopecks: 19900,
      accessUntil: null,
      createdAt: iso(ago(3 * DAY)),
    },
  ]],
  [/^\/catalog\/items\/[^/]+\/access$/, () => ({ pricing: 'SUBSCRIPTION', priceKopecks: 25900, hasAccess: false, isOwner: false, source: null, expiresAt: null, subscription: null })],
  [/^\/core\/blocks$/, () => ({ items: [] })],
  [/^\/core\/blocks\//, ok],

  // Страница игрока: числа — обезличенный замер 24.12, картинки и имена вещей — из живого каталога
  [/^\/achievements$/, async () => ({ items: (await demoPlayers())['#awards'] })],
  [/^\/users\/(?!public\/)[^/]+\/achievements$/, async (p) => {
    const who = await demoPlayer(bare(p).split('/')[2] ?? '')
    const had = Object.keys((who.highlights as { awards: Record<string, number> }).awards)
    const going = (who.progress ?? {}) as Record<string, number>
    return { items: [...had.map((code) => ({ code, unlockedAt: '2026-11-02T10:00:00.000Z' })), ...Object.entries(going).map(([code, progress]) => ({ code, unlockedAt: null, progress }))] }
  }],
  [/^\/users\/public\/[^/]+\/(highlights|hours|skins|look|inventory)$/, async (p) => {
    const [, , , nick = '', part = ''] = bare(p).split('/')
    // `&service=old` — служба, которая новых чисел ещё не отдаёт.
    if (part === 'highlights' && new URLSearchParams(location.search).get('service') === 'old') throw new Error('404')
    const who = await demoPlayer(nick)
    if (part === 'look') return { equipped: who.look, showcase: [] }
    if (part === 'inventory' && new URLSearchParams(location.search).get('service') === 'old') return { ...((await demoOwned(nick)) as object | undefined), numbers: undefined }
    if (part === 'inventory') return (await demoOwned(nick)) ?? { items: Object.keys((who.highlights as { items: Record<string, number> }).items), variants: {} }
    if (part !== 'highlights') return who[part]
    const h = who.highlights as { items: Record<string, number> }
    const cat = new Map((await catalogItems()).map((x) => [x.id, x]))
    const top = Object.entries(h.items)
      .flatMap(([code, owners]) => {
        const it = cat.get(code)
        return it?.preview ? [{ code, name: it.name, slot: it.slot, rarity: normRarity(it.rarity) ?? 'COMMON', preview: it.preview, owners, earned: false }] : []
      })
      .sort((x, y) => x.owners - y.owners)
      .slice(0, 12)
    // `&kills=14` — череп на полке: рекорд серии считает мод, служба его пока не присылает.
    const kills = Number(new URLSearchParams(location.search).get('kills'))
    return { ...h, top, ...(kills ? { kills: { best: kills, beaten: 1 } } : null) }
  }],
  [/^\/cosmetics\/rarity$/, async () => {
    if (new URLSearchParams(location.search).get('service') === 'old') throw new Error('404')
    return (await demoCollections())['#rarity']
  }],
  [/^\/users\/public\/[^/]+\/friends(\?.*)?$/, () => ({ total: 3, online: 2, items: ['Grom228', 'Kirpich', 'Zaya'].map((n) => ({ id: 'u-' + n.toLowerCase(), nickname: n, online: n !== 'Zaya' })) })],
  [/^\/users\/me\/showcase$/, (_p, method, body) => {
    if (method === 'PUT') demoPins = ((typeof body === 'string' ? JSON.parse(body) : body) as { items?: string[] } | null)?.items ?? []
    return { items: demoPins }
  }],
  [/^\/me\/profile$/, async () => {
    const cat = (await catalogItems()).filter((x) => x.preview)
    const item = (it: (typeof cat)[number]) => ({ code: it.id, name: it.name, rarity: normRarity(it.rarity) ?? 'COMMON', slot: it.slot, previewUrl: it.preview })
    return {
      nickname: DEMO_NICK,
      skin: { url: null, model: 'default' },
      banner: null,
      color: null,
      badges: [
        { code: 'EARLY', icon: 'ri-rocket-fill', name: 'Ранний игрок', tier: null },
        { code: 'HOURS_100', icon: 'ri-time-fill', name: '100 часов', tier: null },
        { code: 'COLLECTOR', icon: 'ri-box-3-fill', name: 'Коллекционер', tier: null },
        { code: 'PLUS', icon: 'ri-vip-crown-fill', name: 'PLUS', tier: null },
      ],
      showcase: [],
      visibility: 'all',
      locked: false,
      stats: { hours: 393, friends: 2, items: { owned: 29, total: cat.length }, rareItems: 9, points: 0, achievementPoints: 0 },
      available: { banners: [], badges: [], showcaseItems: cat.slice(0, 24).map(item) },
    }
  }],

  // Игровой профиль и гардероб
  [/^\/launcher\/game-profile$/, async () => ({
    uuid: DEMO_UUID,
    uuidDashed: DEMO_UUID_DASHED,
    name: DEMO_NICK,
    model: 'classic',
    skinUrl: await demoSkinUrl(),
    capeUrl: null,
    accountNick: DEMO_NICK,
    publicSlug: 'slavamine',
    nameConflict: false,
  })],
  [/^\/launcher\/wardrobe$/, async (_p, method, body) => {
    if (method === 'POST' && body?.kind !== 'cape') {
      // Скин из каталога или своя загрузка: в демо он попадает в «Мои скины» до закрытия вкладки.
      const list = demoSkinExtras()
      const made = { id: 'w-x' + (list.length + 1), kind: 'skin', name: String(body?.name || 'Скин'), url: 'data:image/png;base64,' + String(body?.pngBase64 || ''), model: body?.slim ? 'slim' : 'classic', source: 'upload', createdAt: iso(Date.now()) }
      saveDemoSkinExtras([...list, made])
      return made
    }
    // `&newbie` — новичок без своего скина: в лобби героиня.
    const worn = sessionStorage.getItem('m-demo-active-skin')
    if (NEWBIE) return { items: demoSkinExtras(), active: { skinUrl: worn || (nbSkin() ? await demoSkinUrl() : null), capeUrl: null, model: demoSkinExtras().find((i) => i.url === worn)?.model || 'classic' } }
    const hd = demoHdSkin()
    if (hd)
      return {
        items: [{ id: 'w-hd', kind: 'skin', name: 'HD', url: hd.url, model: 'classic', source: hd.source, createdAt: iso(ago(40 * DAY)) }],
        active: { skinUrl: hd.url, capeUrl: null, model: 'classic' },
      }
    return {
    items: [
      ...demoSkinExtras(),
      { id: 'w-1', kind: 'skin', name: 'Мой основной', url: await demoSkinUrl(), model: 'slim', source: 'upload', createdAt: iso(ago(30 * DAY)) },
      // Второй — тонкие руки: на нём видно, что кнопка «Удалить» не уходит под руку.
      { id: 'w-2', kind: 'skin', name: 'Лёгкий', url: await demoSkinUrl(), model: 'slim', source: 'upload', createdAt: iso(ago(12 * DAY)) },
    ],
    active: { skinUrl: sessionStorage.getItem('m-demo-active-skin') || (await demoSkinUrl()), capeUrl: sessionStorage.getItem('m-demo-cape') || null, model: sessionStorage.getItem('m-demo-active-skin') ? 'classic' : 'slim' },
    }
  }],
  [/^\/launcher\/newbie$/, () => (NEWBIE && NEWBIE !== 'down' ? nbView() : Promise.reject(new Error('http 404')))],
  [/^\/launcher\/newbie\/claim$/, (_p, _m, body) => {
    const id = String(body?.step || '')
    const st = nbState[id]
    if (!st) return Promise.reject(new Error('http 400'))
    nbView()
    if (!st.done || st.claimed) return { granted: false, shards: 0 }
    st.claimed = true
    try {
      sessionStorage.setItem(NB_CLAIMED, [...nbClaimed(), id].join(','))
    } catch {}
    return { granted: true, shards: NB_REWARD[id as keyof typeof NB_REWARD] }
  }],
  // Плащи Mojang: список живой, надевание в демо запоминает адрес текстуры («Мои вещи»).
  [/^\/launcher\/wardrobe\/capes\/mojang$/, () => live('/launcher/wardrobe/capes/mojang')],
  [/^\/launcher\/wardrobe\/capes\/catalog$/, () => []],
  [/^\/launcher\/wardrobe\/capes\/([^/]+)\/apply$/, async (p) => {
    const id = decodeURIComponent(bare(p).split('/capes/')[1]!.replace('/apply', ''))
    const l = await live<{ items?: { id: string; url: string }[] }>('/launcher/wardrobe/capes/mojang')
    const capeUrl = l?.items?.find((c) => c.id === id)?.url ?? null
    try {
      sessionStorage.setItem('m-demo-cape', capeUrl || '')
    } catch {}
    return { skinUrl: await demoSkinUrl(), capeUrl, model: 'slim' }
  }],
  [/^\/launcher\/wardrobe\/([^/]+)\/apply$/, async (p) => {
    const id = decodeURIComponent(bare(p).split('/wardrobe/')[1]!.replace('/apply', ''))
    const hit = demoSkinExtras().find((i) => i.id === id)
    try {
      if (hit) sessionStorage.setItem('m-demo-active-skin', hit.url)
      else sessionStorage.removeItem('m-demo-active-skin')
    } catch {}
    return { skinUrl: hit ? hit.url : await demoSkinUrl(), capeUrl: sessionStorage.getItem('m-demo-cape') || null, model: hit?.model || 'classic' }
  }],
  [/^\/launcher\/wardrobe\//, async () => ({ skinUrl: await demoSkinUrl(), capeUrl: null, model: 'slim' })],
  [/^\/launcher\/game-texture$/, async () => ({ skinUrl: await demoSkinUrl(), capeUrl: null, model: 'slim' })],
  [/^\/launcher\/rewards$/, () => ({
    items: [
      { code: 'hours-10', title: 'Первые десять часов', task: 'Наиграть 10 часов', hint: 'Время считает лаунчер', unit: 'seconds', goal: 36_000, progress: 36_000, done: true, claimed: true, capeUrl: null },
      { code: 'hours-50', title: 'Полсотни часов', task: 'Наиграть 50 часов', hint: 'Время считает лаунчер', unit: 'seconds', goal: 180_000, progress: 104_400, done: false, claimed: false, capeUrl: null },
      { code: 'friends-5', title: 'Своя компания', task: 'Добавить 5 друзей', hint: 'Друзья на экране «Друзья»', unit: 'count', goal: 5, progress: 6, done: true, claimed: false, capeUrl: null },
    ],
  })],

  // Подписка PLUS
  [/^\/launcher\/plus$/, async () => {
    const rules = await live<{ packs?: { plus?: { priceKopecks?: number; items?: number } } }>('/rubies/rules')
    const plus = (rules && rules.packs && rules.packs.plus) || null
    const tier = demoTier()
    return {
      active: !!tier,
      tier,
      paidUntil: tier ? inDays(new URLSearchParams(location.search).get('pass') === 'ending' ? 2 : 19) : null,
      canceled: false,
      priceKopecks: (plus && plus.priceKopecks) || 0,
      items: (plus && plus.items) || 0,
      checkout: demoForeign() ? 'dollar-wallet' : 'gateway',
      checkoutOptions: [demoForeign() ? 'dollar-wallet' : 'gateway'],
      quote: demoQuote(29900),
      // Сроки 1, 3 и 12 месяцев, как отдаёт служба: окно PLUS показывает переключатель срока.
      terms: [
        { tier: 'PLUS', months: 1, priceKopecks: 29900, discountPct: 0, available: true, availableFrom: null },
        { tier: 'PLUS', months: 3, priceKopecks: 79900, discountPct: 11, available: true, availableFrom: null },
        { tier: 'PLUS', months: 12, priceKopecks: 215300, discountPct: 40, available: true, availableFrom: null },
        { tier: 'DIAMOND', months: 1, priceKopecks: 53900, discountPct: 0, available: true, availableFrom: null },
        { tier: 'DIAMOND', months: 3, priceKopecks: 143900, discountPct: 11, available: true, availableFrom: null },
        { tier: 'DIAMOND', months: 12, priceKopecks: 388100, discountPct: 40, available: true, availableFrom: null },
      ],
      ...(await economy.plus()),
    }
  }],
  [/^\/rubies\/welcome\/claim$/, () => welcomeDemo.claim()],
  [/^\/rubies\/welcome$/, () => welcomeDemo.status()],

  // Рубины
  [/^\/rubies\/balance$/, () => RUBY_BALANCE],
  [/^\/rubies\/rules$/, rulesOf],
  [/^\/launcher\/feedback$/, (_p, m) => (m === 'POST' ? { granted: true, shards: 50 } : { ready: true })],
  [/^\/bug-reports\/me\/replies$/, () => ({ items: [] })],
  [/^\/launcher\/pay\/unfinished$/, () => ({ unfinished: null })],
  [/^\/rubies\/quests$/, () => ({ quests: [] })],
  [/^\/rubies\/gifts$/, () => ({ received: [], sent: [], unopened: 0 })],
  [/^\/rubies\/daily$/, daily],
  // Сезон: `{ day, row }` — клетка, без тела — старая ручка «забрать сегодня».
  [/^\/rubies\/daily\/claim$/, async (_p, _m, body) =>
    dailyCredit(
      (ladderScenario() ? ladderClaim : demoClaim)(await daily(), RUBY_BALANCE.balance, body && body.day ? { day: Number(body.day), row: body.row === 'plus' ? 'plus' : 'free' } : null),
    )],
  [/^\/rubies\/daily\/claim-all$/, async () =>
    dailyCredit(ladderScenario() ? ladderClaim(await daily(), RUBY_BALANCE.balance, 'all') : demoClaim(await daily(), RUBY_BALANCE.balance, 'all'))],
  [/^\/rubies\/pass\/buy$/, () => {
    const price = new URLSearchParams(location.search).get('pass') === 'b' ? 2490 : 1990
    if (RUBY_BALANCE.balance < price) return Promise.reject(Object.assign(new Error('Не хватает рубинов'), { status: 402 }))
    RUBY_BALANCE.balance -= price
    demoPassOwned = true
    return { owned: true, price, arm: price === 2490 ? 'b' : 'a', balance: RUBY_BALANCE.balance }
  }],
  [/^\/rubies\/daily\/restore$/, async () => ladderRestore(await daily(), RUBY_BALANCE)],
  [/^\/rubies\/sets$/, () => setsDemo.sets().then(demoTitles)],
  [/^\/rubies\/sets\/buy$/, (_p, _m, body) => setsDemo.buy(body || {})],
  [/^\/rubies\/cases$/, () => setsDemo.cases().then(demoTitles)],
  [/^\/rubies\/cases\/open$/, (_p, _m, body) => setsDemo.open(body || {})],
  [/^\/rubies\/cases\/[^/]+$/, (p) => setsDemo.contents(decodeURIComponent(bare(p).split('/').pop() || ''))],
  [/^\/rubies\/wishlist$/, () => economy.wishlist()],
  [/^\/rubies\/topup$/, (_p, _m, body) => economy.topup(body || {})],
  // Сундуки не копятся: открытые исчезают. Бонус сундуков больше не даёт.
  [/^\/rubies\/chests$/, () => ({ pending: [...DEMO_CHESTS, ...nightChests()], opened: [] })],
  // Старая витрина (items) и магазин дня по контракту — один адрес, оба ответа.
  [/^\/rubies\/shop$/, async (p) => ({
    ...(await shopItems(new URLSearchParams(p.split('?')[1] || '').get('slot') || undefined)),
    ...(await import('../components/shop/demoSale')).saleOnShelf((await economy.shop()) as Parameters<typeof import('../components/shop/demoSale').saleOnShelf>[0]),
  })],
  [/^\/rubies\/shop\/wish$/, (_p, _m, body) => economy.wish(body || {})],
  [/^\/rubies\/shop\/gift\/claim$/, () => economy.giftClaim()],
  [/^\/rubies\/xray\/buy$/, (_p, _m, body) => economy.xrayBuy(body || {})],
  [/^\/rubies\/shards$/, () => economy.workshop()],
  [/^\/rubies\/shards\/craft$/, (_p, _m, body) => economy.craft(body || {})],
  [/^\/rubies\/fragments\/complete$/, (_p, _m, body) => economy.completeFragments(body || {})],
  [/^\/rubies\/weekly$/, () => economy.weekly()],
  [/^\/rubies\/weekly\/claim$/, (_p, _m, body) => economy.weeklyClaim(body || {})],
  [/^\/rubies\/weekly\/boost$/, (_p, _m, body) => economy.weeklyBoost(body || {})],
  [/^\/rubies\/inventory$/, inventory],
  [/^\/rubies\/progress$/, async () => ({
    ...(await economy.progress()),
    hours: 29,
    items: [
      { code: 'h5', title: 'Пять часов', hours: 5, hoursDone: 5, chest: 'COMMON', rubies: 0, done: true, claimed: true },
      { code: 'h25', title: 'Двадцать пять часов', hours: 25, hoursDone: 25, chest: 'RARE', rubies: 0, done: true, claimed: false },
      { code: 'h50', title: 'Полсотни часов', hours: 50, hoursDone: 29, chest: 'EPIC', rubies: 0, done: false, claimed: false },
    ],
  })],

  // Новая покупка (source из контракта) идёт в экономику; старая — прежний ответ.
  [/^\/rubies\/shop\/quote$/, (p) => setsDemo.quote((new URLSearchParams(p.split('?')[1] ?? '').get('codes') ?? '').split(',').filter(Boolean))],
  [/^\/rubies\/shop\/buy$/, (_p, _m, body) =>
    body && body.source === 'wardrobe'
      ? setsDemo.buyItem(String(body.code || ''), Number(body.expect) || 0)
      : body && body.source
      ? economy.buy(body)
      : { code: (body && body.code) || '', name: 'Вещь', spent: 0, balance: RUBY_BALANCE.balance }],
  [/^\/rubies\/packs\/buy$/, () => ({ pack: 'demo', rubies: 0, kopecks: 0, balance: RUBY_BALANCE.balance })],
  [/^\/rubies\/promo$/, () => ({ code: '', rubies: 0, chest: null, item: null, balance: RUBY_BALANCE.balance })],
  [/^\/rubies\/chests\/[^/]+\/open$/, (p) => {
    // Модель предметов v2: слот сундука — фрагменты вещи (demoOpen в chestDemo.ts).
    if (p.includes('/demo-ny-night/')) nightTaken = true
    const at = DEMO_CHESTS.findIndex((c) => p.includes('/' + c.id + '/'))
    const chest = at >= 0 ? DEMO_CHESTS.splice(at, 1)[0] : undefined
    return import('../components/daily/chestDemo').then((m) => m.demoOpen(chest?.id || 'ch-1', isTier(chest?.tier) ? chest.tier : 'COMMON', (new URLSearchParams(location.search).get('chest-top') || null) as never, new URLSearchParams(location.search).has('chest-whole')))
  }],
  [/^\/rubies\/progress\/[^/]+\/claim$/, () => ({ code: 'h25', title: 'Двадцать пять часов', hours: 25, hoursDone: 25, chest: 'RARE', rubies: 0, done: true, claimed: true })],

  // Косметика
  [/^\/cosmetics\/owned$/, () => ownedWithVariants()],
  // Надетое помнится до закрытия вкладки: лобби показывает то, что надели в
  // гардеробе, как у вошедшего игрока.
  [/^\/cosmetics\/equipped$/, () => ({ players: { [DEMO_UUID]: demoWorn() } })],
  [/^\/cosmetics\/wardrobe$/, (_p, _m, body) => {
    const items = (body && Array.isArray(body.items) && body.items) || []
    saveDemoWorn(items)
    return { ok: true, applied: items.length }
  }],
  [/^\/cosmetics\/catalog$/, (p) => demoCatalog(p)],
  // Эффекты (магазин, раздел «Эффекты»): каталог службы, покупка и надевание в памяти вкладки.
  [/^\/cosmetics\/effects$/, async () => (await import('../components/shop/demoSale')).saleOnEffects(demoEffectShelves())],
  [/^\/cosmetics\/effects\/buy$/, (_p, _m, body) => demoEffectBuy(body || {}, RUBY_BALANCE)],
  [/^\/cosmetics\/effects\/equip$/, (_p, _m, body) => demoEffectEquip(body || {})],
  [/^\/cosmetics\/models\//, (p) => {
    const id = decodeURIComponent(bare(p).replace('/cosmetics/models/', ''))
    return DEMO_MODELS[id]
  }],

  // Приглашения: две засчитанных, тебя тоже позвали (плитки подарков)
  [/^\/launcher\/referrals\/me$/, () => {
    const t = (friends: number, plusDays: number, chest: string | null, chestName: string | null, perks: { id: string; kind: string; name: string }[], delayed: boolean) => ({
      friends, plusDays, chest, chestName, perks, delayed, reached: friends <= DEMO_CAME, granted: friends <= 1,
    })
    const next = [1, 3, 5, 10, 25, 50].find((x) => x > DEMO_CAME)
    return {
      code: 'K7M2QX9R',
      link: 'https://millida.net/?ref=K7M2QX9R',
      deepLink: 'millida://invite/K7M2QX9R',
      qualified: DEMO_CAME,
      pending: 1,
      perFriendPlusDays: 1,
      rules: { playSeconds: 3600, playDays: 1, dailyLimit: 3, accountCap: 30 },
      earned: { plusDays: 5, chests: 0 },
      perks: [{ id: 'badge-leader', kind: 'badge', name: 'Вожак' }],
      invitee: {
        badge: { id: 'badge-newcomer', kind: 'badge', name: 'Новичок команды' },
        shards: 67,
        chest: { tier: 'COMMON', granted: false, playSeconds: 1500, needSeconds: 3600 },
        plus: { days: 2, granted: false },
      },
      tiers: [
        t(1, 3, null, null, [{ id: 'badge-leader', kind: 'badge', name: 'Вожак' }], false),
        t(3, 0, 'COMMON', 'Обычный сундук', [{ id: 'frame-team', kind: 'frame', name: 'Команда' }], false),
        t(5, 14, null, null, [{ id: 'icon-spark', kind: 'icon', name: 'Искра' }], true),
        t(10, 30, 'RARE', 'Редкий сундук', [{ id: 'title-pack', kind: 'title', name: 'Лидер стаи' }, { id: 'icon-flame', kind: 'icon', name: 'Пламя' }], true),
        t(25, 0, 'EPIC', 'Эпический сундук', [{ id: 'icon-amethyst', kind: 'icon', name: 'Аметист' }, { id: 'badge-animated', kind: 'badge', name: 'Живой вожак' }], true),
        t(50, 0, null, null, [{ id: 'icon-legend', kind: 'icon', name: 'Легенда' }, { id: 'badge-legend', kind: 'badge', name: 'Легенда' }], true),
      ],
      next: next ? { friends: next, left: next - DEMO_CAME } : null,
      friends: [
        ...Array.from({ length: DEMO_CAME }, (_, i) => ({ nickname: DEMO_PALS[i % DEMO_PALS.length]!, status: 'qualified', wait: null, playSeconds: 7200, invitedAt: iso(ago((60 - i) * DAY)), qualifiedAt: iso(ago((58 - i) * DAY)) })),
        { nickname: 'Fedya', status: 'pending', wait: 'play', playSeconds: 3000, invitedAt: iso(ago(1 * DAY)), qualifiedAt: null },
      ],
      // `&friend=ask` — код ещё не введён, `&friend=<ник>` — кто позвал.
      invitedBy: { nickname: new URLSearchParams(location.search).get('friend') || 'Kirpich', status: 'pending' },
      canApply: false,
      ...(new URLSearchParams(location.search).get('friend') === 'ask' ? { invitedBy: null, canApply: true } : {}),
      ...(new URLSearchParams(location.search).get('rewards') === '1' ? {} : RICH_INVITES),
    }
  }],
  [/^\/launcher\/referrals\/legends$/, () => ({ legends: [{ userId: 'u-grom', nickname: 'Grom228' }, ...(DEMO_CAME >= 50 ? [{ userId: 'demo-user', nickname: DEMO_NICK }] : [])] })],
  [/^\/launcher\/referrals\/lookup$/, () => ({ found: true, nickname: 'Kirpich' })],
  [/^\/launcher\/referrals\/onboarding$/, () => ({ invitedBy: { nickname: 'Kirpich', status: 'pending' }, canApply: false })],
  [/^\/launcher\/plus\/checkout$/, () => ({ checkoutPath: '/checkout/subscription/demo.preview', checkoutUrl: 'https://millida.net/checkout/subscription/demo.preview' })],

  [/^\/launcher\/top$/, (p) => boardTop(p)],
  // Лайк на доске топа: в демо не уходит на прод (там 401/429 по IP владельца).
  [/^\/users\/[^/]+\/like$/, () => ({ liked: true })],
  [/^\/rubies\/daily\/active$/, daily],
  [/^\/friends\/streaks$/, () => ({ streaks: { 'u-kirpich': 23, 'u-grom': 6, 'u-nastya': 2, 'u-mihail': 41 } })],
  // Сундуки за игру: сегодня наиграно 2 часа, один сундук забран, третий — через 34 минуты.
  [/^\/rubies\/play-chests$/, () => playChests()],
  [/^\/rubies\/play-chests\/claim$/, () => {
    const st = playChests()
    if (st.ready <= 0) return Promise.reject(new Error('http 409'))
    PLAY.claimed += 1
    const chestId = 'demo-play-' + PLAY.claimed
    DEMO_CHESTS.push({ id: chestId, tier: 'COMMON', source: 'play', title: 'За игру', createdAt: new Date().toISOString() })
    return { ...playChests(), chestId }
  }],
  // Сундук, купленный в игре (`&gamechest=1`).
  [/^\/rubies\/bought-cases\/[^/]+$/, () => {
    const item = { code: 'GOTHIC_WINGS_ALT', name: 'Готические крылья', slot: 'WINGS', rarity: 'RARE', variant: 'black', preview: 'https://cdn.millida.net/cosmetics/previews/GOTHIC_WINGS_ALT.191648ad83.png' }
    const rewards = [{ kind: 'item', item, rarityName: 'Редкая' }]
    return { balance: 2340, count: 1, opens: [{ rewards, kind: 'item', rarity: 'RARE', top: false }], rewards, top: false, pityLeft: 0 }
  }],
  [/^\/rubies\/bought-cases\/[^/]+\/seen$/, () => ({ ok: true })],
  // Задания «Подпишись на Telegram» и «Вступи в Discord» (магазин). `&tasks=join` — оба
  // аккаунта привязаны, `&tasks=none` — задания выключены (бот не админ канала).
  // Первое «Проверить» у каждого отвечает «подписки не видно», второе платит: так
  // видны оба исхода. `&tasks=fail` — «Проверить» всегда отвечает «Telegram не ответил».
  [/^\/rubies\/(telegram|discord)$/, (p) => taskView(p.includes('/telegram') ? 'telegram' : 'discord')],
  [/^\/rubies\/(telegram|discord)\/claim$/, (p) => demoTask(p.includes('/telegram') ? 'telegram' : 'discord').claim()],
  [/^\/users\/me\/discord\/link-url$/, () => ({ url: 'https://discord.com/oauth2/authorize?demo=1' })],
  [/^\/rubies\/progress\/hours1\/claim$/, () => ({ code: 'hours1', title: 'Первый час', hours: 1, hoursDone: 1, chest: 'Обычный сундук', rubies: 0, done: true, claimed: true })],

  // Друзья, заявки, группы, переписка
  [/^\/friends$/, () => ({ friends: (NEWBIE && !NB_OLD) || new URLSearchParams(location.search).get('as') === '0' ? [] : FRIENDS })],
  [/^\/friends\/requests$/, () => ({ incoming: [...REQ_IN], outgoing: [...REQ_OUT] })],
  [/^\/friends\/(accept|decline|cancel)$/, (p, _m, body) => {
    const list = p.includes('cancel') ? REQ_OUT : REQ_IN
    const at = list.findIndex((r) => r.id === body?.id)
    const [r] = at < 0 ? [] : list.splice(at, 1)
    if (r && p.includes('accept')) FRIENDS.push({ userId: r.userId, nickname: r.nickname, online: false, lastSeen: ago(60_000) })
    return ok()
  }],
  [/^\/friends\/rooms$/, (_p, method, body) =>
    method === 'POST'
      ? { id: 'room-new', title: (body && body.title) || 'Новая группа', ownerId: DEMO_ID, members: [{ userId: DEMO_ID, role: 'owner', nickname: DEMO_NICK }], voice: [] }
      : { me: DEMO_ID, rooms: ROOMS }],
  // Переписка группы — до общего правила комнат, иначе она отдавала саму комнату.
  [/^\/friends\/rooms\/[^/]+\/chat$/, (p, method) => {
    if (method !== 'GET') return ok()
    const id = decodeURIComponent(bare(p).split('/')[3] || '')
    return { messages: CHATS[id] || [], hasMore: false, peerReadAt: ago(5 * 60_000) }
  }],
  [/^\/friends\/rooms\//, (p) => ROOMS.find((r) => bare(p).includes(r.id)) || ok()],
  // `&copies=1` — номера и износ мифических и легендарных; без него ручка молчит, как выключенная служба.
  [/^\/cosmetics\/copies\/mine$/, () => {
    if (!COPIES) throw new Error('http 404')
    return demoCopies()
  }],
  [/^\/cosmetics\/copies\/[^/]+\/\d+$/, (p) => {
    const code = decodeURIComponent(bare(p).split('/')[3] ?? '')
    return { ...demoCopy(code), firstEdition: true, gotBy: { id: DEMO_ID, name: DEMO_NICK, slug: null }, owner: { id: DEMO_ID, name: DEMO_NICK, slug: null }, gotAt: '2026-11-14T18:20:00.000Z', source: 'case', firstNumber: { id: 'u-kirpich', name: 'Kirpich', slug: null, at: '2026-10-02T12:00:00.000Z' } }
  }],
  // Окно-объявление: `?announce=1` — распродажа, `?announce=noart` — без картинки, `?announce=night` — новогодняя ночь
  // (`&nyin=90` — начнётся через 90 с, `&nylate=20` — служба положит сундук через 20 с после начала).
  [/^\/launcher\/announcements$/, () => {
    const how = new URLSearchParams(location.search).get('announce')
    const day = 86_400_000
    const item = { id: 'demo-' + how, kind: 'promo', from: new Date(Date.now() - day).toISOString(), to: new Date(Date.now() + 7 * day).toISOString(), localTime: false, title: { ru: '−20 % на вещи', en: '20% off items' }, text: { ru: 'Крылья, шапки, плащи и сундуки. До 2 января', en: 'Wings, hats, capes and chests. Until January 2' }, button: { ru: 'В магазин', en: 'Open the shop' }, go: 'shop', art: how === 'noart' ? null : '/lobby/world.webp', once: false }
    if (how === 'night') return { now: new Date().toISOString(), items: [{ id: 'demo-night-' + NIGHT_FROM, kind: 'newyear', from: new Date(NIGHT_FROM).toISOString(), to: new Date(NIGHT_FROM + 2 * 3_600_000).toISOString(), localTime: false, once: true }] }
    return { now: new Date().toISOString(), items: how ? [item] : [] }
  }],
  [/^\/friends\/stats$/, () => ({
    totalSeconds: 104_400,
    sessions: 87,
    lastBuild: 'Ванилла 1.21.4',
    lastServer: 'srv-demo.millida.net',
    lastServerName: 'Наш выживач',
    lastPlayedAt: ago(30 * 60_000),
    builds: [
      { name: 'Ванилла 1.21.4', seconds: 61_200, last: ago(30 * 60_000) },
      { name: 'Fabric 1.21', seconds: 28_800, last: ago(3 * DAY) },
      { name: 'Immortal 3.0.1', seconds: 14_400, last: ago(11 * DAY) },
    ],
    servers: [
      { addr: 'srv-demo.millida.net', name: 'Наш выживач', seconds: 54_000, last: ago(30 * 60_000) },
      { addr: 'mc.hypixel.ru', name: 'Выживание Кирпича', seconds: 21_600, last: ago(2 * DAY) },
    ],
  })],
  [/^\/friends\/stats\/hide$/, ok],
  [/^\/friends\/presence\/heartbeat$/, ok],
  [/^\/friends\/search$/, (p) => {
    const q = (new URLSearchParams(p.split('?')[1] || '').get('q') || '').toLowerCase()
    if (!q) return []
    return FRIENDS.filter((f) => f.nickname.toLowerCase().includes(q)).map((f) => ({
      userId: f.userId,
      nickname: f.nickname,
      isFriend: true,
    }))
  }],
  [/^\/friends\/profile\//, async (p) => {
    const uid = bare(p).replace('/friends/profile/', '')
    const f = FRIENDS.find((x) => x.userId === uid)
    const card = {
      nickname: (f && f.nickname) || 'Игрок',
      skin: { url: null, model: 'default' },
      banner: uid === 'u-nastya' ? { code: 'BANNER_5', name: 'Закат', artUrl: null } : null,
      color: 'purple',
      badges: [
        { code: 'EARLY', icon: 'ri-rocket-fill', name: 'Ранний игрок', tier: null },
        { code: 'HOURS_100', icon: 'ri-time-fill', name: '100 часов', tier: null },
        { code: 'COLLECTOR', icon: 'ri-box-3-fill', name: 'Коллекционер', tier: null },
        { code: 'PLUS', icon: 'ri-vip-crown-fill', name: 'PLUS', tier: null },
      ],
      // Витрина не выбрана: страница сама ставит самые редкие вещи (demoProfile.json).
      showcase: [],
      visibility: 'all',
      locked: false,
      stats: { hours: 311, friends: 37, items: { owned: 44, total: 164 }, rareItems: 9, points: 1240, achievementPoints: 0 },
    }
    return {
      card,
      nick: (f && f.nickname) || 'Игрок',
      text: f && f.online ? 'В сети' : 'Был недавно',
      online: !!(f && f.online),
      playing: !!(f && f.playing),
      serverIp: (f && f.serverIp) || null,
      serverName: (f && f.serverName) || null,
      build: (f && f.build) || null,
      stats: { totalSeconds: 43_200, sessions: 31, builds: [], servers: [] },
    }
  }],
  [/^\/friends\/poll$/, () => ({ now: Date.now(), waited: false, nextPollMs: 30_000 })],
  // Сигнализация звонков держится на долгом запросе: её цикл не ждёт таймера, а
  // сразу спрашивает снова. Мгновенный ответ здесь вешал вкладку намертво,
  // поэтому демо тоже «держит» соединение.
  [/^\/friends\/call\/poll$/, () => hold({ cursor: 0, events: [] })],
  [/^\/friends\/call\//, ok],
  [/^\/friends\/chat\/message\//, ok],
  [/^\/friends\/chat\/upload$/, (_p, _m, body) => {
    if (body?.kind !== 'video') return ok()
    const bytes = Uint8Array.from(atob(String(body.dataBase64)), (c) => c.charCodeAt(0))
    return { url: URL.createObjectURL(new Blob([bytes], { type: 'video/webm' })), kind: 'video', name: '', durationMs: null }
  }],
  [/^\/friends\/chat\//, (p, method) => {
    if (method !== 'GET') return ok()
    return demoThread(decodeURIComponent(bare(p).replace('/friends/chat/', '')))
  }],
  [/^\/friends\/(accept|decline|cancel|remove|request|block)$/, ok],
  [/^\/chat\/stickers$/, () => demoStickers()],
  // `?messenger=0` — служба мессенджера ещё не вышла.
  [/^\/friends\/chats$/, () =>
    new URLSearchParams(location.search).get('messenger') === '0'
      ? Promise.reject(new Error('http 404'))
      : {
          items: [
            ...FRIENDS.map((f) => ({ id: f.userId, room: false, last: demoLast(f.userId), ...(DEMO_STATE[f.userId] || { pinned: 0, draft: '' }) })),
            ...ROOMS.map((r) => ({ id: r.id, room: true, last: demoLast(r.id), pinned: 0, draft: '' })),
          ],
        }],
  [/^\/friends\/chats\/search$/, (p) => {
    const q = (new URLSearchParams(p.split('?')[1] || '').get('q') || '').toLowerCase()
    const results = Object.entries(CHATS).flatMap(([id, list]) =>
      list.filter((m) => m.text.toLowerCase().includes(q)).map((m) => ({ id, room: id.startsWith('room-'), messageId: m.id || '', text: m.text, ts: m.ts, me: !!m.me, from: m.fromNick || '' })),
    )
    return { results: results.sort((a, b) => b.ts - a.ts) }
  }],
  [/^\/friends\/chats\//, ok],
  [/^\/friends\/by-game-nick$/, (p) => ({
    results: /q=dream/i.test(p) ? [{ userId: 'u-sova', nickname: 'NochnayaSova', gameNick: 'Dream', isFriend: false, pending: false }] : [],
  })],
  [/^\/friends\/by-code$/, () => ({ userId: 'u-grom', nickname: 'Grom228' })],

  // Хостинг: один сервер, чтобы экран управления открывался
  // m-demo-noserver=1 — человек без сервера: видно продажу хостинга в «Друзьях»
  // и путь «Позвать играть» → создание сервера.
  // «На сервер» из каталога: демо-сервер подходит всему (карта и сборка меняют мир).
  [/^\/hosting\/servers\/compatible$/, (p) => {
    const sec = new URLSearchParams(p.split('?')[1] || '').get('section') || ''
    const world = sec === 'maps' || sec === 'modpacks' || sec === 'server-packs'
    return {
      item: { title: '', kind: 'MOD', replacesWorld: world, changesCore: sec !== 'maps' && world },
      servers: localStorage.getItem('m-demo-noserver') === '1' ? [] : [{
        id: SERVER.id, name: SERVER.name, address: SERVER.address, core: SERVER.core, coreLabel: 'Paper',
        version: SERVER.version, status: 'STOPPED', online: false, compatible: true, reason: null, fileVersion: null,
      }],
    }
  }],
  [/^\/hosting\/networks\/me$/, () => []],
  // Создание сервера (платный тариф или бесплатный по мелкой ссылке).
  [/^\/hosting\/servers$/, (_p, method, body) => (method === 'POST' ? demoHostCreate(body) : { id: 'demo-srv' })],
  [/^\/hosting\/servers\/me$/, () => (demoHostSettle(), [...demoBought, ...(localStorage.getItem('m-demo-noserver') === '1' ? [] : [demoHostPaid() ? { ...SERVER, planName: 'Стандарт', planCode: 'std-4', planPriceKopecks: 39_000 } : SERVER])])],
  // Смена тарифа: цены сроков берутся из живых гостевых котировок прода, зачёт остатка в демо нулевой.
  [/^\/hosting\/servers\/[^/]+\/plan\/quotes$/, async () => {
    const list = await live<any[]>('/hosting/plans/quotes?brand=millida&lang=ru')
    return {
      currency: 'RUB',
      creditKopecks: 0,
      currentPlanCode: SERVER.planCode,
      plans: (Array.isArray(list) ? list : []).map((q) => ({
        code: q.code,
        terms: (q.terms || []).map((t: any) => ({
          months: t.months, days: t.days, displayCurrency: 'RUB', priceMinor: t.listKopecks, discountMinor: t.discountKopecks,
          perMonthMinor: t.perMonthKopecks, creditMinor: 0, payMinor: t.payKopecks, chargeKopecks: t.payKopecks,
        })),
      })),
    }
  }],
  [/^\/hosting\/servers\/[^/]+$/, () => SERVER_DETAIL],
  [/^\/hosting\/servers\/[^/]+\/live(\?.*)?$/, () => ({
    server: SERVER_DETAIL,
    stats: serverStats(),
    players: { online: 3, source: 'plugin', players: [
      { name: DEMO_NICK, uuid: DEMO_UUID_DASHED },
      { name: 'Kirpich', uuid: '1a2b3c4d5e6f4a5b8c9d0e1f2a3b4c5d' },
      { name: 'Grom228', uuid: '2b3c4d5e6f7a4b5c8d9e0f1a2b3c4d5e' },
    ] },
  })],
  [/^\/hosting\/servers\/[^/]+\/addons$/, () => ({ kind: 'plugins', pack: null, items: [
    { dir: 'plugins', file: 'EssentialsX.jar', name: 'EssentialsX', version: '2.21.0', source: 'catalog', installId: 'demo-i1' },
    { dir: 'plugins', file: 'WorldEdit.jar', name: 'WorldEdit', version: '7.3.8', source: 'catalog', installId: 'demo-i2' },
  ] })],
  [/^\/hosting\/servers\/[^/]+\/stats$/, serverStats],
  [/^\/hosting\/servers\/[^/]+\/online$/, () => ({
    players: [
      { name: DEMO_NICK, uuid: DEMO_UUID_DASHED },
      { name: 'Kirpich', uuid: '1a2b3c4d5e6f4a5b8c9d0e1f2a3b4c5d' },
      { name: 'Grom228', uuid: '2b3c4d5e6f7a4b5c8d9e0f1a2b3c4d5e' },
    ],
  })],
  [/^\/hosting\/servers\/[^/]+\/backups$/, () => [
    { id: 'bk-1', name: 'Перед обновлением', sizeMb: 412, createdAt: iso(ago(DAY)), status: 'READY' },
    { id: 'bk-2', name: 'Ночная копия', sizeMb: 398, createdAt: iso(ago(3 * DAY)), status: 'READY' },
  ]],
  [/^\/hosting\/servers\/[^/]+\/events$/, () => [
    { id: 'e-1', kind: 'start', message: 'Сервер запущен', actorLabel: DEMO_NICK, createdAt: iso(ago(3 * 3_600_000)) },
    { id: 'e-2', kind: 'backup_ok', message: 'Копия создана', actorLabel: null, createdAt: iso(ago(DAY)) },
    { id: 'e-3', kind: 'settings', message: 'Изменены настройки мира', actorLabel: DEMO_NICK, createdAt: iso(ago(2 * DAY)) },
  ]],
  [/^\/hosting\/servers\/[^/]+\/installs\/updates$/, () => []],
  [/^\/hosting\/servers\/[^/]+\/installs$/, () => [
    { id: 'i-1', kind: 'PLUGIN', source: 'modrinth', projectId: 'essentialsx', versionId: 'v1', name: 'EssentialsX', versionName: '2.20.1', iconUrl: null, status: 'INSTALLED', error: null, createdAt: iso(ago(20 * DAY)) },
    { id: 'i-2', kind: 'PLUGIN', source: 'modrinth', projectId: 'coreprotect', versionId: 'v1', name: 'CoreProtect', versionName: '22.4', iconUrl: null, status: 'INSTALLED', error: null, createdAt: iso(ago(18 * DAY)) },
  ]],
  [/^\/hosting\/servers\/[^/]+\/worlds$/, () => [
    { name: 'world', sizeMb: 1_240, dimension: false, active: true },
    { name: 'world_nether', sizeMb: 310, dimension: true, active: false },
  ]],
  [/^\/hosting\/servers\/[^/]+\/files$/, () => [
    { name: 'plugins', size: 0, dir: true, modTime: iso(ago(DAY)) },
    { name: 'world', size: 0, dir: true, modTime: iso(ago(3_600_000)) },
    { name: 'server.properties', size: 1_420, dir: false, modTime: iso(ago(2 * DAY)) },
    { name: 'ops.json', size: 210, dir: false, modTime: iso(ago(6 * DAY)) },
  ]],
  [/^\/hosting\/servers\/[^/]+\/files\/content$/, () => ({ path: 'server.properties', content: 'motd=Наш выживач\nmax-players=10\npvp=true\n' })],
  [/^\/hosting\/servers\/[^/]+\/schedules$/, () => [
    { id: 's-1', kind: 'restart', enabled: true, minute: 240, days: 127, lastRunAt: iso(ago(20 * 3_600_000)) },
  ]],
  [/^\/hosting\/servers\/[^/]+\/ports$/, () => ({ ports: [], limit: 2, address: 'srv-demo.millida.net' })],
  [/^\/hosting\/servers\/[^/]+\/database$/, () => null],
  [/^\/hosting\/servers\/[^/]+\/sftp$/, () => ({ active: false, host: null, port: 2022, login: 'demo', expiresAt: null })],
  [/^\/hosting\/servers\/[^/]+\/shares$/, () => []],
  [/^\/hosting\/servers\/[^/]+\/api-keys$/, () => []],
  [/^\/hosting\/servers\/[^/]+\/notifications$/, () => ({ events: {} })],
  [/^\/hosting\/servers\/[^/]+\/features$/, () => ({
    compatible: true,
    core: 'paper',
    map: { enabled: false, url: null, port: null },
  })],
  [/^\/hosting\/servers\/[^/]+\/usage$/, () => ({
    days: 7,
    points: Array.from({ length: 7 }, (_, i) => ({ date: iso(ago((6 - i) * DAY)).slice(0, 10), runningMinutes: 1_380 - i * 20, peakPlayers: 3 + (i % 3), crashes: 0 })),
    summary: { runningHours: 160, ramGbHours: 320, peakPlayers: 5, crashes: 0, uptimePercent: 99.1 },
  })],
  [/^\/hosting\/servers\/[^/]+\/crash$/, () => ({ reason: null, hint: null, lines: [
    '[14:02:11] [Server thread/INFO]: Done (6.412s)! For help, type "help"',
    '[14:03:40] [Server thread/INFO]: Kirpich joined the game',
    '[14:03:52] [Server thread/INFO]: <Kirpich> дай алмазов',
    '[14:04:10] [Server thread/INFO]: Grom228 joined the game',
  ] })],
  [/^\/hosting\/servers\//, ok],

  // VDS владельца: одна машина (m-demo-novds=1 — без машин), каталог берётся живым у прода.
  [/^\/vds\/me\/machines$/, (_p, method) => {
    if (method !== 'GET') return { machine: { id: VDS_ID, ipv4: '203.0.113.7' }, password: 'demo-password' }
    return localStorage.getItem('m-demo-novds') === '1' ? [] : [VDS_MACHINE]
  }],
  [/^\/vds\/me\/catalog$/, async () => {
    const plans = await live<any>('/vds/plans')
    return { ...plans, images: [
      { code: 'ubuntu-24', label: 'Ubuntu 24.04', family: 'ubuntu' },
      { code: 'debian-12', label: 'Debian 12', family: 'debian' },
      { code: 'win-2022', label: 'Windows Server 2022', family: 'windows' },
    ] }
  }],
  [/^\/vds\/me\/machines\/[^/]+$/, () => ({
    machine: { ...VDS_MACHINE, ipv6: null, autoRenew: true, periodMonths: 1, nodeId: 'n1', ipv4Kopecks: 19_900, plan: { ...VDS_MACHINE.plan, code: 'vds-2', rateMbps: 500, monthlyKopecks: 59_900 } },
    live: { status: 'running', cpu: 0.07, mem: 1_100_000_000, maxmem: 4_294_967_296, uptime: 86_400 * 3, diskUsed: 9_000_000_000, diskTotal: 53_687_091_200, memUsed: 1_100_000_000, memTotal: 4_294_967_296 },
    bootMode: 'disk', sshKeys: '', tasks: [],
  })],
  [/^\/vds\/me\/machines\/[^/]+\/metrics/, () => ({ memoryReported: true, points: Array.from({ length: 24 }, (_, i) => ({ time: Math.round(Date.now() / 1000) - (23 - i) * 150, cpu: 0.05 + (i % 5) * 0.02, mem: 1_000_000_000 + i * 8_000_000, maxmem: 4_294_967_296, disk: 9_000_000_000, maxdisk: 53_687_091_200, netin: 2_000 * i, netout: 1_000 * i })) })],
  [/^\/vds\/me\/machines\/[^/]+\/events/, () => [
    { id: 'v-e1', kind: 'start', message: 'Машина запущена', createdAt: iso(ago(3 * 3_600_000)) },
    { id: 'v-e2', kind: 'created', message: 'Машина выдана', createdAt: iso(ago(3 * DAY)) },
  ]],
  [/^\/vds\/me\/machines\/[^/]+\/forwards/, () => ({ forwards: [], egressIp: '203.0.113.9' })],
  [/^\/vds\/me\/machines\/[^/]+\/recipes/, () => ({ runs: [] })],
  [/^\/vds\/me\/recipes$/, () => ({ recipes: [] })],
  [/^\/vds\/me\/machines\/[^/]+\/ptr/, () => ({ supported: false })],
  [/^\/vds\/me\//, ok],

  // Телеметрия ошибок в демо никуда не уходит
  [/^\/errors$/, ok],
]

/**
 * Демо-ответ для пути или `undefined`, если его нет: тогда запрос идёт на прод
 * живым — публичные данные в демо остаются настоящими.
 */
/** Счётчик «Ищут» для витрины: открытые комнаты демо и люди в них. */
function demoSeeking(): { rooms: number; people: number } {
  const rooms = demoRooms()
  return { rooms: rooms.length, people: rooms.reduce((n, r) => n + (r.size || 0), 0) }
}

export function demoAnswer(pathname: string, opts?: RequestInit): Promise<unknown> | undefined {
  if (
    !DEMO_USER &&
    !(ECONOMY_SHOWCASE && ECONOMY_PATHS.test(bare(pathname))) &&
    !(PARTY_SHOWCASE && PARTY_PATHS.test(bare(pathname))) &&
    !(PAY_PREVIEW() && PAY_PATHS.test(bare(pathname)))
  )
    return undefined
  const path = bare(pathname)
  const method = ((opts && opts.method) || 'GET').toUpperCase()
  const q = new URLSearchParams(location.search)
  // `&down=rubies|cosmetics` — у этих путей нет связи; `&empty=shop` — ничего не куплено, скинов и фрагментов нет.
  const down = q.get('down')
  if (down && new RegExp(down).test(path)) return Promise.reject(new TypeError('Load failed'))
  // `&closed=1` — служба на время закрыла покупки: любая платная ручка отвечает тем же отказом, что настоящая.
  if (q.get('closed') === '1' && method === 'POST' && /(^\/launcher\/(pay|plus)\/|\/buy$|\/cases\/open$|\/fragments\/complete$|\/subscribe$|\/shop\/gift$|\/daily\/restore$)/.test(path))
    return Promise.reject(new Error('http 409: Покупки ненадолго закрыты [PURCHASES_CLOSED]'))
  if (q.get('empty') === 'shop' && method === 'GET') {
    if (path === '/cosmetics/owned') return Promise.resolve({ items: [] })
    if (path === '/launcher/wardrobe') return Promise.resolve({ items: [], active: { skinUrl: null, capeUrl: null, model: 'default' } })
    if (path === '/launcher/wardrobe/capes/mojang') return Promise.resolve({ items: [] })
  }
  let body: any
  if (opts && typeof opts.body === 'string') {
    try {
      body = JSON.parse(opts.body)
    } catch {}
  }
  // `&ny-shop=1` — блоки новогоднего события в магазине (demoNewYear.ts, nyShopPatch).
  const ny = new URLSearchParams(location.search).get('ny-shop') === '1'
  for (const [re, handler] of ROUTES) {
    if (!re.test(path)) continue
    const answer = handler(pathname, method, body)
    if (answer === undefined) return undefined
    if (ny) return Promise.resolve(answer).then((a) => import('../components/daily/demoNewYear').then((m) => m.nyShopPatch(path, a, live)))
    return Promise.resolve(answer)
  }
  return undefined
}

/**
 * World backups in `?preview`: the core commands do not exist in a browser.
 * `&cloud=free` shows the account without PLUS, `&cloud=out` a signed-out launcher;
 * without it the account has PLUS and three copies.
 */
const previewCloud = (): string => {
  try {
    if (typeof location === 'undefined' || '__TAURI_INTERNALS__' in window) return ''
    const q = new URLSearchParams(location.search)
    return q.has('preview') ? q.get('cloud') || 'plus' : ''
  } catch {
    return ''
  }
}

/** Demo world backups are on. Always false in a release: `import.meta.env.DEV` is a constant there. */
export const DEMO_WORLD_BACKUPS: boolean = !!import.meta.env.DEV && previewCloud() !== ''

const GB = 1024 * 1024 * 1024

export function demoWorldAutoBackup(): WorldAutoBackup {
  return { mode: 'exit', keep: 5, cloud: previewCloud() === 'plus' }
}

export function demoCloudBackups(): CloudBackupsStatus {
  const mode = previewCloud()
  const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
  const limits = { quotaBytes: 10 * GB, maxPerWorld: 3, maxFileBytes: 2 * GB }
  if (mode === 'out') return { signedIn: false, plus: false, usedBytes: 0, items: [], ...limits }
  if (mode === 'free') return { signedIn: true, plus: false, usedBytes: 0, items: [], ...limits }
  const sha256 = 'a'.repeat(64)
  return {
    signedIn: true,
    plus: true,
    usedBytes: Math.round(3.4 * GB),
    ...limits,
    items: [
      { id: 'demo-1', build: 'Выживание', world: 'Мой мир', bytes: Math.round(1.2 * GB), sha256, createdAt: day(0) },
      { id: 'demo-2', build: 'Выживание', world: 'Мой мир', bytes: Math.round(1.1 * GB), sha256, createdAt: day(3) },
      { id: 'demo-3', build: 'Скайблок', world: 'Остров', bytes: Math.round(1.1 * GB), sha256, createdAt: day(9) },
    ],
  }
}

/** Auto memory in the browser preview, with the heavy-mods and integrated-GPU lines. */
export function demoTuning(): Tuning {
  return {
    ramMb: 5120,
    flags: ['-XX:+UseG1GC', '-XX:MaxGCPauseMillis=50', '-XX:ReservedCodeCacheSize=400M'],
    reasons: [
      '64 модов в сборке — под них нужно 4 ГБ',
      'Учтены тяжёлые моды: Distant Horizons, Create (+2,8 ГБ)',
      'В системе 16 ГБ ОЗУ',
      'Столько ОЗУ в системе нет — оставили 4 ГБ системе и другим программам',
      'Встроенная видеокарта: оставили системе +1 ГБ',
      'Профиль сборщика мусора G1 подобран под короткие паузы — без него на больших сборках заметны рывки',
    ],
    totalRamMb: 16384,
    mods: 64,
    shaders: false,
    manualRamMb: 0,
  }
}

const DEMO_TAIL = /*@__PURE__*/ [
  '[12:00:01] [main/ERROR]: Incompatible mods found!',
  '\t - Remove one of the following duplicate mods:',
  '\t\t - Sodium (sodium) 0.5.3+mc1.20.1',
  '\t\t - Sodium (sodium) 0.5.8+mc1.20.1',
].join('\n')

/**
 * Crash dialog in the browser preview: `?preview&crash=dup` (a duplicate mod),
 * `crash=culprit` (a mod named by the loader), `crash=added` (broke after new mods), `crash=back` (the mods
 * that worked are at hand), `crash=again` (keeps crashing at the start: the launcher finds the mod itself).
 */
/** Уведомления самопочинки сборки, как их видит игрок (держатся, пока не закроют, — для снимков). */
export async function demoCrashGuard(kind: string): Promise<void> {
  const [{ healedText, sweepText }, { showToast }, { t }] = await Promise.all([import('./crashGuardPlan'), import('../state/ui'), import('../i18n')])
  const hold = 600_000
  if (kind === 'plan') showToast(healedText({ installed: ['Fabric API', 'Cloth Config'], moved: [], off: [] }), 'ok', false, undefined, hold)
  if (kind === 'off') showToast(healedText({ installed: [], moved: [], off: ['iris'] }), 'ok', false, { label: t('Вернуть'), run: () => {} }, hold)
  if (kind === 'sweep') showToast(sweepText(3), 'ok', false, undefined, hold)
}

export function demoCrashInfo(kind: string): CrashInfo | null {
  const common = { profile: 'Выживание с друзьями', tail: DEMO_TAIL, logFile: 'logs/crash-snapshot-demo.log' }
  const fallback = [
    { kind: 'repair', label: 'Починить сборку', hint: 'Проверит и перекачает файлы игры' },
    { kind: 'share-log', label: 'Поделиться логом', hint: 'Ссылку можно отправить в поддержку' },
  ]
  if (import.meta.env.DEV && kind === 'oneblock')
    return {
      profile: 'OneBlock',
      kind: 'gpu',
      reason: 'Игра не смогла открыть окно OpenGL. Попробуй войти в сеанс X11 или обновить драйвер видеокарты.',
      tail: '[Angelica] Could not create the Display window: Could not create GLES window surface.',
      actions: [{ kind: 'open-url', label: 'Скачать драйвер', hint: 'Открыть страницу' }, ...fallback],
    }
  if (kind === 'stopped' || kind === 'stopped3')
    return { profile: 'Arcania 2.3', kind: 'pack_stopped', reason: 'Arcania остановила запуск', tail: '', row: kind === 'stopped3' ? 3 : 1 }
  if (kind === 'dup')
    return {
      ...common,
      kind: 'conflict',
      reason: 'Один и тот же мод лежит в сборке дважды — загрузчик отказался запускать игру.',
      culprits: ['sodium-fabric-0.5.3+mc1.20.1.jar'],
      actions: [
        { kind: 'disable-mod', label: 'Отключить дубль «sodium-fabric-0.5.3+mc1.20.1.jar»', arg: 'sodium-fabric-0.5.3+mc1.20.1.jar', hint: 'Второй файл «sodium» — останется sodium-fabric-0.5.8+mc1.20.1.jar' },
        { kind: 'fix-plan', label: 'Починить сборку', arg: JSON.stringify([['disable-mod', 'sodium-fabric-0.5.3+mc1.20.1.jar']]), steps: ['Отключить дубль «sodium-fabric-0.5.3+mc1.20.1.jar»'] },
        ...fallback,
      ],
    }
  if (kind === 'driver') {
    const latest = ['iris-fabric-1.8.13+mc1.21.4.jar', 'distanthorizons-2.3.6-b.jar']
    return {
      ...common,
      kind: 'gpu_driver',
      driverAgain: true,
      reason: 'Игра снова упала в драйвере видеокарты. Совет обновить его не помог, попробуй кнопки ниже.',
      actions: [
        { kind: 'switch-gpu', label: 'Другая видеокарта', arg: 'integrated', hint: 'Падение произошло внутри драйвера' },
        { kind: 'use-opengl', label: 'Перейти на OpenGL', hint: 'Vulkan не справился с этой видеокартой' },
        { kind: 'disable-added', label: `Выключить последние моды (${latest.length})`, arg: JSON.stringify(latest), hint: 'Падение произошло внутри драйвера', steps: latest },
        ...fallback,
      ],
    }
  }
  if (kind === 'culprit')
    return {
      ...common,
      kind: 'unknown',
      reason: 'Игра вылетела. Загляни в лог — там причина.',
      culprits: ['alexsmobs-1.22.9.jar'],
      actions: [
        { kind: 'set-mod-version', label: "Обновить «Alex's Mobs»", arg: 'alexsmobs-1.22.9.jar|*', hint: 'Поставим его последнюю версию под эту сборку' },
        { kind: 'disable-mod', label: "Отключить «Alex's Mobs»", arg: 'alexsmobs-1.22.9.jar', hint: 'Вылет случился в коде этого мода' },
        { kind: 'fix-plan', label: 'Починить сборку', arg: JSON.stringify([['set-mod-version', 'alexsmobs-1.22.9.jar|*']]), steps: ["Обновить «Alex's Mobs»"] },
        ...fallback,
      ],
    }
  if (kind === 'lib' || kind === 'none' || kind === 'many') return { ...common, kind: 'unknown', reason: 'Игра вылетела. Загляни в лог — там причина.', culprits: kind === 'lib' ? ['fabric-api-0.92.2.jar'] : [], actions: fallback }
  if (kind === 'hang') return { ...common, kind: 'hang', reason: 'Окно игры перестало отвечать, и Windows её закрыла.', culprits: [], actions: fallback }
  if (kind === 'unknown') return { ...common, kind: 'unknown', reason: 'Игра вылетела. Загляни в лог — там причина.', culprits: [], actions: fallback }
  if (kind === 'back' || kind === 'again') {
    const back = { kind: 'restore-good', label: 'Вернуть, как работало', arg: '', hint: 'С этими модами игра запускалась', steps: ['fabric 0.17.2 → 0.16.9', '− sodium-fabric-0.8.15+mc1.21.11.jar', '− iris-fabric-1.10.8+mc1.21.11.jar', '+ sodium-fabric-0.8.12+mc1.21.11.jar'] }
    return { ...common, kind: 'unknown', reason: 'Игра вылетела. Загляни в лог — там причина.', culprits: [], actions: kind === 'back' ? [back, ...fallback] : fallback, row: 3, ranS: 40 }
  }
  if (kind === 'added') {
    const added = ['create-1.20.1-0.5.1.f.jar', 'createaddition-1.20.1-1.2.4.jar', 'jei-1.20.1-forge-15.3.0.4.jar']
    return {
      ...common,
      kind: 'unknown',
      reason: 'Игра вылетела. Загляни в лог — там причина.',
      culprits: [],
      actions: [{ kind: 'disable-added', label: 'Выключить новые моды (3)', arg: JSON.stringify(added), hint: 'Без них сборка запускалась', steps: added }, ...fallback],
    }
  }
  return null
}

/** Состояние своего сервера в показе: `&srv=sleep|wait|crash|end|off|empty|free`, без параметра — трое играют. «Играть» будит его по-настоящему, за восемь секунд. */
let demoWokeAt = 0
export const demoHostWake = () => void (demoWokeAt = Date.now())
function demoHostServer() {
  const mode = new URLSearchParams(location.search).get('srv') || ''
  const woke = demoWokeAt ? Date.now() - demoWokeAt : 0
  const base = ({ sleep: 'SLEEPING', wait: 'STARTING', crash: 'CRASHED', end: 'SLEEPING', off: 'SUSPENDED', free: 'SLEEPING' } as Record<string, string>)[mode] || 'RUNNING'
  const status = woke ? (woke < 8000 ? 'STARTING' : 'RUNNING') : base
  const days = mode === 'end' ? 2 : mode === 'off' ? -1 : 23
  return { id: 'demo-srv', name: 'Мир Славы', slug: 'slava', status, address: 'slava.millida.host', core: 'paper', version: '1.21.4', planName: 'Старт', planCode: 'start', planRamMb: 4096, planMaxPlayers: 20, maxPlayers: 20, playersOnline: status === 'RUNNING' && base === 'RUNNING' && mode !== 'empty' ? 3 : 0, planPriceKopecks: mode === 'free' ? null : 29900, planFullAccess: true, expiresAt: mode === 'free' ? null : new Date(Date.now() + days * 86_400_000 - 3_600_000).toISOString() }
}
