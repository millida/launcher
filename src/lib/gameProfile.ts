import { withSales } from './catalogSales'
import { saleNow, saleOver, settleSale, type ShopSale } from './shopSale'
import { fixTitle, splitVariantCode, variantCode, variantTitles } from './variantNames'
import { idbGet, idbSet } from './idbCache'
import { api, hasMillidaAccount } from './api'
import type { Quote } from './money'
import { siteUrl } from './siteUrl'
import { getAccount, lookOwner } from '../state/accounts'
import { forgetWorn, noteTexture, noteWorn } from './lookHint'
import { getLocale } from '../i18n'

export type SkinSource = 'millida' | 'mojang'

export interface GameProfile {
  uuid: string
  uuidDashed: string
  name: string
  model: string
  skinUrl: string | null
  capeUrl: string | null
  accountNick?: string | null
  publicSlug?: string | null
  nameConflict?: boolean
}

/// «Лицензия» без аккаунта Microsoft означает, что скин не берётся ниоткуда, и
/// в игре остаётся Стив. Настройку могла записать прошлая версия или совет
/// поддержки, поэтому выбор проверяется при каждом чтении, а не только при клике.
export function skinSource(): SkinSource {
  const a = getAccount()
  const licensed = !!a && a.kind === 'microsoft'
  const stored = localStorage.getItem('m-skin-source')
  if (stored === 'millida') return stored
  if (stored === 'mojang') return licensed ? stored : 'millida'
  return licensed ? 'mojang' : 'millida'
}

export function setSkinSource(v: SkinSource) {
  localStorage.setItem('m-skin-source', v)
}

export type SkinTarget = 'both' | 'license' | 'millida'

export function skinTarget(): SkinTarget {
  const stored = localStorage.getItem('m-skin-target')
  return stored === 'license' || stored === 'millida' ? stored : 'both'
}

export function setSkinTarget(v: SkinTarget) {
  localStorage.setItem('m-skin-target', v)
}

export function millidaSkinsActive(): boolean {
  return skinSource() === 'millida' && hasMillidaAccount()
}

export function gameProfile(): Promise<GameProfile> {
  return api<GameProfile>('/launcher/game-profile')
}

export interface AppliedTexture {
  skinUrl: string | null
  capeUrl: string | null
  model: string
}

const TEXTURE_ATTEMPTS = 3

/**
 * Версия образа: растёт при любой смене скина, плаща или вещей. Лобби по ней
 * грузит свежую картинку мимо кэша — адрес скина на аккаунте бывает тем же,
 * и в лобби оставался старый скин (владелец 23.09.2026).
 */
export const LOOK_EVENT = 'm-look-changed'
export let lookVersion = 0
/** Растёт только при смене скина или плаща: смена одних вещей картинку скина мимо кэша не качает. */
export let textureVersion = 0
export function bumpLook(texture = false): void {
  lookVersion = Date.now()
  if (texture) textureVersion = lookVersion
  window.dispatchEvent(new Event(LOOK_EVENT))
}
const who = () => lookOwner()
/** Скин или плащ применён: лобби надевает ответ сразу (lib/lookHint), не перечитывая гардероб. */
const texturePut = (p: Promise<AppliedTexture>): Promise<AppliedTexture> =>
  p.then((r) => {
    noteTexture(r, who())
    bumpLook(true)
    return r
  })

/// A rejected upload is the user's skin lost, so anything that is not a verdict
/// on the request itself (auth, validation) is worth another try.
const worthRetry = (e: unknown) => !/unauthorized|http 4\d\d/i.test(String(e))

export async function uploadTexture(
  type: 'skin' | 'cape',
  pngBase64: string | null,
  slim = false,
  name?: string,
): Promise<AppliedTexture> {
  let last: unknown
  for (let attempt = 1; attempt <= TEXTURE_ATTEMPTS; attempt++) {
    try {
      return await texturePut(
        api<AppliedTexture>('/launcher/game-texture', {
          method: 'POST',
          body: JSON.stringify({ type, pngBase64, slim, name }),
        }),
      )
    } catch (e) {
      last = e
      if (!worthRetry(e) || attempt === TEXTURE_ATTEMPTS) break
      await new Promise((r) => setTimeout(r, 800 * attempt))
    }
  }
  throw last
}

export interface WardrobeItem {
  id: string
  kind: 'skin' | 'cape'
  name: string
  url: string
  model: string
  source: string
  createdAt: string
}

export interface Wardrobe {
  items: WardrobeItem[]
  active: AppliedTexture
}

export function loadWardrobe(): Promise<Wardrobe> {
  return api<Wardrobe>('/launcher/wardrobe')
}

export function addToWardrobe(input: {
  kind: 'skin' | 'cape'
  name: string
  pngBase64: string
  slim?: boolean
  source?: string
}): Promise<WardrobeItem> {
  return api<WardrobeItem>('/launcher/wardrobe', { method: 'POST', body: JSON.stringify(input) })
}

export function applyWardrobeItem(id: string): Promise<AppliedTexture> {
  return texturePut(api<AppliedTexture>('/launcher/wardrobe/' + encodeURIComponent(id) + '/apply', { method: 'POST' }))
}

export function removeWardrobeItem(id: string): Promise<unknown> {
  return api('/launcher/wardrobe/' + encodeURIComponent(id), { method: 'DELETE' })
}

export interface RewardItem {
  code: string
  title: string
  task: string
  hint: string
  unit: 'count' | 'seconds'
  goal: number
  progress: number
  done: boolean
  claimed: boolean
  capeUrl: string | null
}

export function loadRewards(): Promise<{ items: RewardItem[] }> {
  return api<{ items: RewardItem[] }>('/launcher/rewards')
}

export function claimReward(code: string): Promise<RewardItem> {
  return api<RewardItem>('/launcher/rewards/' + encodeURIComponent(code) + '/claim', { method: 'POST' })
}

/// Каталог плащей Millida. Свои плащи грузить больше нельзя — плащ можно только
/// получить: либо он есть на лицензии Mojang, либо открыт в каталоге Millida.
/// Закрытые плащи каталог тоже отдаёт (unlocked=false) — их видно затемнёнными
/// вместе с условием, иначе непонятно, ради чего играть.
export interface CapeCatalogItem {
  id: string
  name: string
  url: string
  rarity?: string
  /// Текст условия: «Наиграть 10 часов», «Купить любой хостинг».
  requirement?: string
  requirementCode?: string
  unlocked?: boolean
  /// 0..100 — насколько условие выполнено.
  progress?: number
  progressCurrent?: number
  progressTarget?: number
  progressUnit?: string
}

export function loadCapeCatalog(): Promise<CapeCatalogItem[]> {
  return api<CapeCatalogItem[]>('/launcher/wardrobe/capes/catalog')
}

export interface MojangCape {
  id: string
  name: string
  url: string
}

/// Открыт без входа: плащи Mojang видны и тем, у кого ещё нет аккаунта Millida.
export function loadMojangCapes(): Promise<{ items: MojangCape[] }> {
  return api<{ items: MojangCape[] }>('/launcher/wardrobe/capes/mojang')
}

/// Плащ каталога надевается по идентификатору карточки: PNG подставляет сервер,
/// клиент его не отправляет вовсе — плащ выдаёт сервер, а не файл на диске.
export function applyCatalogCape(id: string): Promise<AppliedTexture> {
  // Как и прочие смены текстуры: лобби надевает ответ сразу, а не держит старый плащ из подсказки.
  return texturePut(api<AppliedTexture>('/launcher/wardrobe/capes/' + encodeURIComponent(id) + '/apply', { method: 'POST' }))
}

/// Вещь мода: то, что игрок носит в самой игре, а не в профиле. Картинку рисует
/// пайплайн мода, поэтому лаунчер показывает готовый PNG, а не крутит модель.
export interface CosmeticItem {
  id: string
  name: string
  slot: string
  /// Идентификатор геометрии: по нему берётся модель для показа на фигуре.
  model?: string
  /// Адрес картинки вещи — той самой, что рисует мод.
  texture?: string
  /// Карта свечения: неоновые вещи рисуют цвет ею, а не основной картинкой —
  /// без неё на фигуре они выходят чёрными.
  emissive?: string
  access: string
  channel?: string
  /// Вещь на обкатке: её видно только команде.
  staffOnly?: boolean
  /// Цена в рубинах. Пусто у бесплатных и у тех, что открывает подписка.
  priceRubies?: number
  /// Скидка магазина (lib/shopSale): прежняя цена и до какого часа действует новая.
  priceWas?: number
  sale?: ShopSale
  preview?: string
  /// Имя клипа, который показывает вещь: у многих их несколько.
  animation?: string
  /// Цвета вещи. У половины каталога их несколько, и первый не всегда тот,
  /// который человек считает основным: у ангельских крыльев это чёрные.
  /// v3.1: служба дописывает к расцветке её код, имя, ранг и цену.
  variants?: { name: string; color?: string; texture?: string; emissive?: string; preview?: string; code?: string; title?: string; rarity?: string; price?: number; priceWas?: number }[]
  /// Ранг вещи (у вещи-расцветки — ранг расцветки).
  rarity?: string
  /// Лавка подписки: вещь продаётся только подписчикам этого тарифа (поле службы).
  subShop?: 'PLUS' | 'DIAMOND'
  /// Отдаётся подпиской бесплатно на время подписки.
  subOnly?: 'PLUS' | 'DIAMOND'
  /// Метки подборок каталога: `TREND` — эмоции из трендов (чип гардероба и раздел магазина).
  tags?: string[]
  priceRise?: { at: string; pct: number }
  /// Вещь отдаёт только календарь сезона: цены нет, вместо неё — день клетки.
  calendar?: { tier: string; day: number }
  /// Только из ящиков (служба, PR #511): цены нет, вместо «Купить» — «Открыть сундук».
  caseOnly?: boolean
  /// Код ящика, из которого выпадает вещь «только из ящиков».
  caseCode?: string
  /// v3.1: код исходной вещи у вещи-расцветки («ANGEL_WINGS» у «ANGEL_WINGS~red»).
  baseId?: string
  /// v3.1: цвет своей расцветки и базовой — превью перекрашивается из второго в первый.
  tint?: string
  tintFrom?: string
  hides?: unknown
  masks?: Record<string, string>
  side?: string
  /// Когда вещь вышла: по нему сортируется «Новое».
  releasedAt?: string
  /// Покупки за 30 дней (служба, PR #289): по ним сортируется «Популярное»; нет поля — порядок службы.
  sales30d?: number
  /// Покупки за 30 дней (сервер, отдельный PR): «Рекомендуем» и «Популярные»; у эффектов — тоже, у ящиков opened30d.
  sold30d?: number
}

/**
 * v3.1: каждая расцветка — отдельная вещь (решение владельца 24.09.2026, 19:37).
 * Каталог разворачивается здесь, в одном месте: гардероб видит отдельные
 * карточки со своим именем, рангом и ценой, без переключателя тона. Служба и
 * мод по-прежнему знают пару (вещь, расцветка) — обратно её собирают
 * applyCosmetics / loadWornCosmetics / loadCosmeticOwned.
 */
const variantNames = new Map<string, string[]>()

export function expandCatalog(items: CosmeticItem[]): CosmeticItem[] {
  const out: CosmeticItem[] = []
  for (const item of items) {
    const list = (item.variants ?? []).filter((v) => v && v.name)
    if (list.length < 2) {
      out.push(item)
      continue
    }
    variantNames.set(item.id, list.map((v) => v.name))
    const titles = variantTitles(item.name, list.map((v) => v.name))
    list.forEach((v, i) => {
      out.push({
        ...item,
        id: v.code || variantCode(item.id, v.name),
        name: (v.title ? fixTitle(item.name, v.title, v.name) : '') || titles[i] || item.name,
        variants: [v],
        rarity: v.rarity || item.rarity,
        priceRubies: v.price === undefined ? item.priceRubies : v.price > 0 ? v.price : undefined,
        ...(item.sale ? { priceWas: v.price === undefined ? item.priceWas : v.priceWas } : null),
        baseId: item.id,
        // Hue tinting cannot turn a black or multi-coloured base into another palette, so an own render always wins.
        ...(v.preview ? { preview: v.preview } : i > 0 && v.color ? { tint: v.color, tintFrom: list[0]!.color } : {}),
      })
    })
  }
  return out
}

/** Карточка → пара для службы: код вещи и расцветка. */
function toServer(w: WornCosmetic): WornCosmetic {
  const { code, variant } = splitVariantCode(w.id)
  return variant ? { ...w, id: code, variant } : w
}

/** Пара службы → карточка: у вещи с расцветками — «КОД~имя» (без расцветки — базовая). */
function fromServer(w: WornCosmetic): WornCosmetic {
  const names = variantNames.get(w.id)
  if (!names) return w
  const name = w.variant && names.includes(w.variant) ? w.variant : names[0]!
  return { ...w, id: variantCode(w.id, name), variant: name }
}

export interface WornCosmetic {
  id: string
  slot: string
  variant?: string
}

/**
 * Каталог — 1,5 МБ и 3–12 секунд ответа. Его просили лобби, обе сцены
 * магазина, снимки наборов и гардероб — каждый своим запросом, впятером
 * одновременно; прокси разработки и прод на этом отвечали 502, и экраны
 * оставались пустыми («ничего не грузится», 06.10.2026). Теперь запрос один
 * на всех, неудача не запоминается и повторяется один раз.
 *
 * Сам разбор 1,5 МБ тоже стоит дорого: 13.10.2026 он давал кадр в 378 мс
 * (медиана) при входе в лобби у 5 247 установок, потому что каталог
 * перечитывался каждые 10 минут — с диска, из сети и снова на диск. Теперь
 * разобранный каталог живёт в памяти до закрытия лаунчера, из сети обновляется
 * не чаще раза в час и не в первые секунды экрана, а свежая копия с диска
 * сети не просит вовсе. Новая вещь, которой в копии нет, — повод обновить
 * сразу: `refreshCosmeticCatalog`.
 */
const CATALOG_FRESH_MS = 60 * 60_000
/** Обновление после показа экрана: разбор ответа не должен попасть в первые кадры лобби. */
const CATALOG_REFRESH_DELAY_MS = 8000

type Catalog = { items: CosmeticItem[]; /** Скидка магазина, которая идёт сейчас. */ sale?: ShopSale }
let catalogAsk: { at: number; locale: string; p: Promise<Catalog>; ready?: Catalog } | null = null
let catalogRefresh: { locale: string; p: Promise<Catalog> } | null = null
let catalogRefreshTimer: ReturnType<typeof setTimeout> | null = null

/** Item names come in the interface language, so every language keeps its own copy. */
export const catalogStoreKey = (locale: string): string => 'cosmetics-catalog-v1:' + locale
export const catalogPath = (locale: string): string => '/cosmetics/catalog?lang=' + encodeURIComponent(locale)

async function fetchCatalogRaw(locale: string): Promise<Catalog> {
  const once = () => api<Catalog>(catalogPath(locale))
  // Продажи — украшение каталога: не ответили вовремя, каталог их не ждёт.
  const sales = Promise.race([api<unknown>('/rubies/popularity').catch(() => null), new Promise<null>((ok) => setTimeout(ok, 1500, null))])
  const r = withSales(await once().catch(() => new Promise<void>((ok) => setTimeout(ok, 1500)).then(once)), await sales)
  if (!(import.meta.env.DEV && previewCatalog()) && r && Array.isArray(r.items) && r.items.length) void idbSet(catalogStoreKey(locale), r)
  return r
}

// hidden — платная вещь без текстуры в общем каталоге (служба, 18.12.2026): в магазине её не показываем.
const settled = (r: Catalog): Catalog => {
  const now = saleNow()
  const items = r.items.map((i) => settleSale(i, now))
  return { ...r, items, sale: items.find((i) => i.sale)?.sale }
}
const expanded = (r: Catalog): Catalog => {
  const c = settled({ ...r, items: (r.items || []).filter((i) => !(i as { hidden?: boolean }).hidden) })
  return { ...c, items: expandCatalog(c.items) }
}

/** Скидка кончилась, пока каталог лежал в памяти: цены возвращаются здесь, а сеть догоняет следом. */
function endSale() {
  const ask = catalogAsk
  if (!ask?.ready?.sale || !saleOver(ask.ready.sale, saleNow())) return
  const plain = settled(ask.ready)
  ask.ready = plain
  ask.p = Promise.resolve(plain)
  refreshCatalogLater()
}

/** Свежий каталог из сети подменяет ответ для следующих запросов; параллельные просьбы ждут один запрос. */
export function refreshCosmeticCatalog(): Promise<Catalog> {
  const locale = getLocale()
  if (catalogRefresh && catalogRefresh.locale === locale) return catalogRefresh.p
  const p = fetchCatalogRaw(locale).then((r) => {
    const fresh = expanded(r)
    if (fresh.items.length && getLocale() === locale) catalogAsk = { at: Date.now(), locale, p: Promise.resolve(fresh), ready: fresh }
    return fresh
  })
  catalogRefresh = { locale, p }
  const done = () => {
    if (catalogRefresh?.p === p) catalogRefresh = null
  }
  p.then(done, done)
  return p
}

function refreshCatalogLater() {
  if (catalogRefreshTimer || catalogRefresh) return
  catalogRefreshTimer = setTimeout(() => {
    catalogRefreshTimer = null
    void refreshCosmeticCatalog().catch(() => {})
  }, CATALOG_REFRESH_DELAY_MS)
}

/**
 * Только dev: демо (?preview) собирает каталог заново — dev-сервер подмешивает
 * в него свои эмоции из docs/emotes, и копия с прошлого запуска прятала бы
 * новые и правленые. Модуль демо сюда не тянем: он велик для этого файла.
 */
function previewCatalog(): boolean {
  try {
    return !('__TAURI_INTERNALS__' in window) && new URLSearchParams(location.search).has('preview')
  } catch {
    return false
  }
}

/**
 * Каталог с прошлого запуска отдаётся сразу из IndexedDB: вещи надеваются без
 * 3-12 секунд ожидания 1,5 МБ. Свежая копия сети не просит, старая — догоняется
 * в фоне после показа экрана.
 */
async function fetchCatalog(locale: string): Promise<{ at: number; value: Catalog }> {
  const cached = import.meta.env.DEV && import.meta.hot && previewCatalog() ? null : await idbGet<Catalog>(catalogStoreKey(locale))
  if (cached && Array.isArray(cached.value.items) && cached.value.items.length) {
    return { at: cached.at, value: expanded(cached.value) }
  }
  return { at: Date.now(), value: expanded(await fetchCatalogRaw(locale)) }
}

export function loadCosmeticCatalog(): Promise<Catalog> {
  const locale = getLocale()
  endSale()
  if (catalogAsk && catalogAsk.locale === locale) {
    if (Date.now() - catalogAsk.at >= CATALOG_FRESH_MS) refreshCatalogLater()
    return catalogAsk.p
  }
  const mine: { at: number; locale: string; p: Promise<Catalog>; ready?: Catalog } = { at: Date.now(), locale, p: Promise.resolve({ items: [] }) }
  mine.p = fetchCatalog(locale).then((r) => {
    // Возраст копии с диска — её собственный, а не этого запуска.
    if (catalogAsk === mine) mine.at = r.at
    mine.ready = r.value
    if (Date.now() - r.at >= CATALOG_FRESH_MS) refreshCatalogLater()
    return r.value
  })
  catalogAsk = mine
  mine.p.catch(() => {
    if (catalogAsk === mine) catalogAsk = null
  })
  return mine.p
}

/** Каталог, если он уже в памяти: примерка берёт его без ожидания. */
export const catalogNow = (): Catalog | null => {
  endSale()
  return (catalogAsk && catalogAsk.locale === getLocale() && catalogAsk.ready) || null
}

const unknownAfterRefresh = new Set<string>()

/**
 * Каталог, который знает эти вещи. Копия живёт час, а новую вещь человек может
 * купить и надеть сразу: вещь, которой в копии нет, — повод сходить в сеть сейчас.
 * Вещь, которой нет и в свежем каталоге, запоминается: иначе снятая с продажи
 * вещь гоняла бы 1,5 МБ при каждом входе в лобби.
 */
export async function catalogKnowing(ids: readonly string[]): Promise<Catalog> {
  const cat = await loadCosmeticCatalog()
  const knows = (c: Catalog, id: string) => (c.items || []).some((i) => i.id === id || i.baseId === id)
  const missing = ids.filter((id) => id && !unknownAfterRefresh.has(id) && !knows(cat, id))
  if (!missing.length) return cat
  const fresh = await refreshCosmeticCatalog().catch(() => null)
  if (!fresh || !fresh.items.length) return cat
  for (const id of missing) if (!knows(fresh, id)) unknownAfterRefresh.add(id)
  return fresh
}

/// На что у игрока есть право. Бесплатное сюда не попадает — оно и так у всех.
/// v3.1: коды вещей-расцветок. Старая служба не шлёт variants — тогда своя вещь
/// своя во всех расцветках (так было до v3).
/**
 * Свои вещи. Вещи подписки служба выдаёт на её срок (владелец 24.12.2026): `until` — до какого числа вещь твоя, `ended` — чей
 * срок кончился, их в `items` уже нет. Коды в обоих полях базовые. `since` — когда вещь получена, секунды; ключ как у карточки:
 * «КОД» или «КОД~цвет» (служба с 26.12.2026). Старая служба полей не шлёт.
 */
export async function loadCosmeticOwned(): Promise<{ items: string[]; until?: Record<string, string>; ended?: string[]; since?: Record<string, number> }> {
  const r = await api<{ items: string[]; variants?: Record<string, string[]>; until?: unknown; ended?: unknown; since?: unknown }>('/cosmetics/owned')
  // Цвета своих вещей собираются по каталогу: ответ, пришедший раньше него, терял бы их.
  if (r.variants && (r.items || []).some((code) => r.variants![code]?.length && !variantNames.has(code))) await loadCosmeticCatalog().catch(() => null)
  const items: string[] = []
  for (const code of r.items || []) {
    const names = variantNames.get(code)
    if (!names) {
      items.push(code)
      continue
    }
    const mine = r.variants ? r.variants[code] || [] : names
    for (const name of mine) items.push(variantCode(code, name))
  }
  const until = r.until && typeof r.until === 'object' ? Object.fromEntries(Object.entries(r.until).filter((x): x is [string, string] => typeof x[1] === 'string' && Number.isFinite(Date.parse(x[1])))) : {}
  const ended = Array.isArray(r.ended) ? r.ended.filter((x): x is string => typeof x === 'string') : []
  const since = r.since && typeof r.since === 'object' ? Object.fromEntries(Object.entries(r.since).filter((x): x is [string, number] => typeof x[1] === 'number')) : {}
  return { items, until, ended, since }
}

/// Что надето прямо сейчас. Адрес общий на всех игроков, поэтому спрашиваем
/// себя одним uuid.
export async function loadWornCosmetics(uuid: string): Promise<WornCosmetic[]> {
  const who = lookOwner()
  const answer = await api<{ players: Record<string, WornCosmetic[]> }>('/cosmetics/equipped', {
    method: 'POST',
    body: JSON.stringify({ players: [uuid] }),
  })
  const key = Object.keys(answer.players || {}).find((k) => k.replace(/-/g, '') === uuid.replace(/-/g, ''))
  const worn = key ? answer.players[key].map(fromServer) : []
  lastWorn = { who, worn }
  return worn
}

let lastWorn: { who: string; worn: WornCosmetic[] } | null = null
/** Последний ответ о надетом без запроса: экран сразу одет, пока едет свежий. null — этот аккаунт ещё не спрашивали. */
export const wornBefore = (): WornCosmetic[] | null => (lastWorn?.who === lookOwner() ? lastWorn.worn : null)

/// Гардероб целиком: сервер перезаписывает набор, поэтому шлём всё надетое, а
/// не разницу.
export function applyCosmetics(items: WornCosmetic[]): Promise<{ ok: boolean; applied: number }> {
  return api<{ ok: boolean; applied: number }>('/cosmetics/wardrobe', {
    method: 'POST',
    body: JSON.stringify({ items: items.map(toServer) }),
  }).then((r) => {
    // Служба приняла всё — лобби надевает этот список сразу; приняла не всё — читает службу.
    if (r.ok && r.applied >= items.length) noteWorn(items, who())
    else forgetWorn(who())
    bumpLook()
    return r
  })
}

/// Подписка PLUS: состояние, оформление и отмена.
export interface PlusStatus {
  active: boolean
  paidUntil: string | null
  canceled: boolean
  priceKopecks: number
  items: number
  /** Уровень оплаченной подписки (магазин v2). */
  tier?: 'PLUS' | 'DIAMOND' | null
  checkout?: 'gateway' | 'dollar-wallet'
  checkoutOptions?: ('gateway' | 'dollar-wallet' | 'stripe')[]
  autoRenew?: boolean
  quote?: Quote
  terms?: PlusTerm[]
  months?: PlusTermMonths
}

export type PlusTermMonths = 1 | 3 | 12

export interface PlusTerm {
  tier: PlusTier
  months: PlusTermMonths
  priceKopecks: number
  discountPct: number
  available: boolean
  availableFrom: string | null
}

const isPlusTerm = (x: unknown): x is PlusTerm => {
  const v = x as Partial<PlusTerm> | null
  return (
    !!v &&
    (v.tier === 'PLUS' || v.tier === 'DIAMOND') &&
    (v.months === 1 || v.months === 3 || v.months === 12) &&
    typeof v.priceKopecks === 'number' &&
    v.priceKopecks > 0 &&
    typeof v.discountPct === 'number' &&
    typeof v.available === 'boolean' &&
    (v.availableFrom === null || typeof v.availableFrom === 'string')
  )
}

/** Terms of one tier, shortest first; empty when the service sent none or none longer than a month. */
export function plusTermsOf(status: PlusStatus | null | undefined, tier: PlusTier): PlusTerm[] {
  const terms: unknown = status?.terms
  if (!Array.isArray(terms)) return []
  const own = terms.filter(isPlusTerm).filter((x) => x.tier === tier).sort((a, b) => a.months - b.months)
  return own.some((x) => x.months > 1) && own.some((x) => x.months === 1) ? own : []
}

export function loadPlus(): Promise<PlusStatus> {
  return api<PlusStatus>('/launcher/plus')
}

export type PlusTier = 'PLUS' | 'DIAMOND'

const PLUS_CHECKOUT_PATH = /^\/checkout\/subscription\/[A-Za-z0-9_.%-]+$/

/// PLUS is paid on the site checkout: it offers only the methods that renew the subscription by themselves.
export async function startPlusCheckout(tier: PlusTier = 'PLUS', months: PlusTermMonths = 1): Promise<{ url: string }> {
  const res = await api<{ checkoutPath?: unknown }>('/launcher/plus/checkout', {
    method: 'POST',
    body: JSON.stringify(months > 1 ? { tier, months } : { tier }),
  })
  const path = res?.checkoutPath
  if (typeof path !== 'string' || !PLUS_CHECKOUT_PATH.test(path)) throw new Error('plus checkout: unexpected answer')
  return { url: siteUrl(path) }
}

/// Геометрия вещи: отдаётся только вошедшему и под потолок на сутки, поэтому
/// просим её лишь для того, что игрок надел, а не для всего каталога.
export interface CosmeticModelFile {
  geometry: unknown
  geometrySlim?: unknown
  animations?: unknown
}

export function loadCosmeticModel(modelId: string): Promise<CosmeticModelFile> {
  return api<CosmeticModelFile>('/cosmetics/models/' + encodeURIComponent(modelId))
}
