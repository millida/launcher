import { INSUFFICIENT_FUNDS_PREFIX } from '../../lib/money'
import { FINAL_SLOT, type CupService, type House, type Player, type Product, type PurchaseError, type Quest, type Season, type Snapshot, type Standing } from './types'

// The House Cup runs on the service: membership, points, coins, house counts, prices, offers and prizes are its
// numbers. The launcher sends intents (join, buy, new list, switch) with the price the player saw and an
// idempotency key, and draws the state the service answers with. Contract: docs/HOUSE-CUP-SERVER.ru.md.
export type Call = (path: string, init?: { method: 'GET' | 'POST'; body?: string }) => Promise<unknown>

// The current season is read without an id; every write names the season it was made for, so an intent from one
// season can never land in the next.
export const CUP_PATHS = {
  state: '/launcher/cups/current',
  join: (season: string) => `/launcher/cups/${encodeURIComponent(season)}/join`,
  buy: (season: string) => `/launcher/cups/${encodeURIComponent(season)}/orders`,
  reroll: (season: string) => `/launcher/cups/${encodeURIComponent(season)}/reroll`,
  switch: (season: string) => `/launcher/cups/${encodeURIComponent(season)}/switch`,
  receipt: (season: string, key: string) => `/launcher/cups/${encodeURIComponent(season)}/receipts/${encodeURIComponent(key)}`,
} as const

// Service codes, mapped onto what the panels can say. Anything else is treated as an unknown result.
const CODES: Record<string, PurchaseError> = {
  INSUFFICIENT_FUNDS: 'funds',
  LIMIT_REACHED: 'limit',
  SWITCH_USED: 'limit',
  CUP_CLOSED: 'closed',
  PURCHASES_CLOSED: 'closed',
  SEASON_OVER: 'closed',
  NOT_IN_HOUSE: 'closed',
  WALLET_UNAVAILABLE: 'wallet',
  PRICE_CHANGED: 'changed',
  OFFER_CHANGED: 'changed',
  KEY_REUSED: 'changed',
}

/** The service code of a failed call: `code` in the browser; in the app the core's text, where a shortfall keeps
 *  its own `insufficient-funds: {…}` marker and any other code rides as a `[CODE]` tail (before `; Retry-After`). */
export function serviceCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code === 'string') return code
  const raw = String((error as { message?: unknown } | null)?.message ?? error ?? '').replace(/^Error:\s*/, '')
  if (raw.startsWith(INSUFFICIENT_FUNDS_PREFIX)) return 'INSUFFICIENT_FUNDS'
  return /\[([A-Z][A-Z0-9_]{2,63})\](?:;\s*Retry-After:\s*\d{1,6})?\s*$/i.exec(raw)?.[1] ?? ''
}

export function cupError(error: unknown): PurchaseError {
  return CODES[serviceCode(error)] ?? 'network'
}

// ---- Strict reading of the service answer: a malformed state is never drawn, the Cup shows "offline" instead.

class Malformed extends Error {}

export type ReadFailure = 'auth' | 'off' | 'invalid' | 'network'
export function readFailure(error: unknown): ReadFailure {
  if (error instanceof Malformed) return 'invalid'
  if (serviceCode(error) === 'CUP_OFF') return 'off'
  if (/^(?:Error: )?(?:unauthorized|http 401)$/i.test(String(error).trim())) return 'auth'
  return 'network'
}
const fail = (where: string): never => { throw new Malformed('cup state: ' + where) }
type Obj = Record<string, unknown>
const obj = (v: unknown, where: string): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : fail(where))
const list = (v: unknown, max: number, where: string): unknown[] => (Array.isArray(v) && v.length <= max ? v : fail(where))
const int = (v: unknown, where: string, max = 1e12): number =>
  (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max ? v : fail(where))
const bool = (v: unknown, where: string): boolean => (typeof v === 'boolean' ? v : fail(where))
const optBool = (v: unknown, where: string): boolean | undefined => (v === undefined ? undefined : bool(v, where))
const ID = /^[A-Za-z0-9_.:-]{1,64}$/
const id = (v: unknown, where: string): string => (typeof v === 'string' && ID.test(v) ? v : fail(where))
// Player-facing text from the service: bounded, no control or text-direction characters; React renders it as text.
const text = (v: unknown, max: number, where: string): string =>
  (typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f‪-‮⁦-⁩]/.test(v) ? v : fail(where))
const time = (v: unknown, where: string): number => {
  const ms = typeof v === 'string' ? Date.parse(v) : NaN
  return Number.isFinite(ms) ? ms : fail(where)
}
const house = (v: unknown, where: string): House => (v === 0 || v === 1 || v === 2 || v === 3 ? v : fail(where))
const houseOrNull = (v: unknown, where: string): House | null => (v === null ? null : house(v, where))
// Shop artwork is loaded as an image or a skin texture: only https or a path on the launcher's own origin.
const url = (v: unknown, where: string): string =>
  (typeof v === 'string' && v.length <= 2048 && (/^https:\/\/[^\s"'<>\\]+$/.test(v) || /^\/[^/\\\s"'<>][^\s"'<>\\]*$/.test(v)) ? v : fail(where))

const GROUPS = ['daily', 'weekly', 'season', 'launcher'] as const
const PERIODS = ['day', 'round', 'season'] as const

function quest(v: unknown, i: number): Quest | null {
  const q = obj(v, `tasks[${i}]`)
  // A group or period this launcher does not know yet is skipped, not fatal: the service may add new kinds.
  if (!GROUPS.includes(q.group as Quest['group']) || !PERIODS.includes(q.period as Quest['period'])) return null
  const target = int(q.target, `tasks[${i}].target`)
  if (target < 1) fail(`tasks[${i}].target`)
  return {
    id: id(q.id, `tasks[${i}].id`), group: q.group as Quest['group'], period: q.period as Quest['period'],
    points: int(q.points, `tasks[${i}].points`, 1e6), target, progress: int(q.progress, `tasks[${i}].progress`),
    repeat: optBool(q.repeat, `tasks[${i}].repeat`), minutes: optBool(q.minutes, `tasks[${i}].minutes`), pending: optBool(q.pending, `tasks[${i}].pending`),
  }
}

function product(v: unknown, i: number): Product {
  const p = obj(v, `shop[${i}]`)
  const out: Product = {
    code: id(p.code, `shop[${i}].code`), price: int(p.price, `shop[${i}].price`, 1e9), left: int(p.left, `shop[${i}].left`, 1e6),
    limit: int(p.limit, `shop[${i}].limit`, 1e6), quantity: int(p.quantity, `shop[${i}].quantity`, 1e6),
  }
  if (p.rotation !== undefined) out.rotation = bool(p.rotation, `shop[${i}].rotation`)
  if (p.slot !== undefined) out.slot = id(p.slot, `shop[${i}].slot`)
  if (p.locked !== undefined) out.locked = bool(p.locked, `shop[${i}].locked`)
  if (p.cosmetic !== undefined) {
    const c = obj(p.cosmetic, `shop[${i}].cosmetic`)
    const names = obj(c.names, `shop[${i}].cosmetic.names`)
    const entries = Object.entries(names)
    if (!entries.length || entries.length > 8) fail(`shop[${i}].cosmetic.names`)
    out.cosmetic = {
      slot: id(c.slot, `shop[${i}].cosmetic.slot`), preview: url(c.preview, `shop[${i}].cosmetic.preview`),
      names: Object.fromEntries(entries.map(([lang, name]) => [id(lang, `shop[${i}].cosmetic.names`), text(name, 80, `shop[${i}].cosmetic.names`)])),
    }
    if (c.rarity !== undefined) out.cosmetic.rarity = id(c.rarity, `shop[${i}].cosmetic.rarity`)
    if (c.rubies !== undefined) out.cosmetic.rubies = int(c.rubies, `shop[${i}].cosmetic.rubies`, 1e7)
  }
  return out
}

// Each house exactly once, in house order.
function standings(v: unknown, where: string): Standing[] {
  const rows = list(v, 4, where).map((r, i) => {
    const s = obj(r, `${where}[${i}]`)
    return {
      house: house(s.house, `${where}[${i}].house`), members: int(s.members, `${where}[${i}].members`, 1e8),
      active: int(s.active, `${where}[${i}].active`, 1e8), points: int(s.points, `${where}[${i}].points`),
      distribution: list(s.distribution, 8, `${where}[${i}].distribution`).map((n, j) => int(n, `${where}[${i}].distribution[${j}]`, 1e8)),
    }
  })
  if (rows.length !== 4 || new Set(rows.map((s) => s.house)).size !== 4) fail(where)
  return rows.sort((a, b) => a.house - b.house)
}

function season(v: unknown): Season {
  const s = obj(v, 'season')
  const month = typeof s.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s.month) ? s.month : fail('season.month')
  const rounds = list(s.rounds, 8, 'season.rounds').map((r, i) => {
    const o = obj(r, `season.rounds[${i}]`)
    const start = time(o.start, `season.rounds[${i}].start`), end = time(o.end, `season.rounds[${i}].end`)
    if (end <= start) fail(`season.rounds[${i}]`)
    return { start, end, prize: id(o.prize, `season.rounds[${i}].prize`) }
  })
  if (!rounds.length) fail('season.rounds')
  const banner = obj(s.banner, 'season.banner')
  return {
    id: id(s.id, 'season.id'), month, rounds, champion: id(s.champion, 'season.champion'),
    banner: { prize: id(banner.prize, 'season.banner.prize'), points: int(banner.points, 'season.banner.points', 1e6) },
  }
}

export function parseSnapshot(raw: unknown): Snapshot {
  const d = obj(raw, 'state')
  const ses = season(d.season)
  const round = int(d.round, 'round', 64)
  if (round < 1 || round > ses.rounds.length) fail('round')
  const inventory = obj(d.inventory, 'inventory')
  if (Object.keys(inventory).length > 64) fail('inventory')
  const switchPrices = list(d.switchPrices, 4, 'switchPrices').map((n, i) => int(n, `switchPrices[${i}]`, 1e7))
  if (switchPrices.length !== 4) fail('switchPrices')
  const winners = list(d.winners, ses.rounds.length, 'winners').map((h, i) => houseOrNull(h, `winners[${i}]`))
  const ranking: Player[] = list(d.ranking, 100, 'ranking').map((r, i) => {
    const p = obj(r, `ranking[${i}]`)
    const player: Player = { nick: text(p.nick, 48, `ranking[${i}].nick`), house: house(p.house, `ranking[${i}].house`),
      place: int(p.place, `ranking[${i}].place`, 1e8), points: int(p.points, `ranking[${i}].points`) }
    if (p.me === true) player.me = true
    return player
  })
  if (ranking.filter((p) => p.me).length > 1) fail('ranking.me')
  const shop = list(d.shop, 64, 'shop').map(product)
  // The final position must not be kept: the service and the panel agree on it.
  if (shop.some((p) => p.slot === FINAL_SLOT && p.locked)) fail('shop.final')
  return {
    season: ses, revision: int(d.revision, 'revision'),
    now: time(d.now, 'now'), round, reset: time(d.reset, 'reset'), ends: time(d.ends, 'ends'),
    seasonEnd: time(d.seasonEnd, 'seasonEnd'), shopEnd: time(d.shopEnd, 'shopEnd'),
    house: houseOrNull(d.house, 'house'), points: int(d.points, 'points'), week: int(d.week, 'week'), coins: int(d.coins, 'coins'),
    finished: bool(d.finished, 'finished'), closed: bool(d.closed, 'closed'),
    tasks: list(d.tasks, 64, 'tasks').map(quest).filter((q): q is Quest => q !== null),
    shop, weekly: standings(d.weekly, 'weekly'), monthly: standings(d.monthly, 'monthly'), ranking,
    switchPrices, switched: bool(d.switched, 'switched'),
    draw: int(d.draw, 'draw', 1e6), rerollPrice: int(d.rerollPrice, 'rerollPrice', 1e6),
    inventory: Object.fromEntries(Object.entries(inventory).map(([k, n]) => [id(k, 'inventory'), int(n, 'inventory.' + k, 1e9)])),
    prizes: list(d.prizes, 32, 'prizes').map((p, i) => id(p, `prizes[${i}]`))
      .filter(p => !['gold', 'silver', 'bronze', 'violet'].includes(p)),
    winners, champion: houseOrNull(d.champion, 'champion'),
  }
}

// ---- The client.

const key = () => crypto.randomUUID()

export function createRemote(call: Call): CupService {
  // The season of the last state read; writes go to it. A receipt asks the season its intent was sent to.
  let season = ''
  const sentTo = new Map<string, string>()
  // Only a season ending no earlier moves the writes: a late answer of the old season does not pull them back.
  let seasonEnd = 0
  const seen = (state: Snapshot) => {
    if (state.seasonEnd >= seasonEnd) { season = state.season.id; seasonEnd = state.seasonEnd }
    return state
  }
  const scoped = (path: (season: string) => string) => {
    if (!season) throw 'changed' as PurchaseError
    return path(season)
  }
  const post = async (path: (season: string) => string, body: { idempotencyKey: string } & Record<string, unknown>): Promise<Snapshot> => {
    const target = scoped(path)
    sentTo.set(body.idempotencyKey, season)
    let raw: unknown
    try { raw = await call(target, { method: 'POST', body: JSON.stringify(body) }) }
    catch (error) { throw cupError(error) }
    try { return seen(parseSnapshot(raw)) }
    // The request may have gone through: a malformed answer is an unknown result, the receipt settles it.
    catch { throw 'network' as PurchaseError }
  }
  return {
    async read() { return seen(parseSnapshot(await call(CUP_PATHS.state, { method: 'GET' }))) },
    async join() { return post(CUP_PATHS.join, { idempotencyKey: key() }) },
    async receipt(requestId) {
      const pinned = sentTo.get(requestId)
      const target = pinned ? CUP_PATHS.receipt(pinned, requestId) : scoped((s) => CUP_PATHS.receipt(s, requestId))
      let raw: unknown
      try { raw = await call(target, { method: 'GET' }) }
      catch (error) {
        // Only the service's own answer proves the operation never arrived; a bare 404 (gateway, route) proves nothing.
        if (serviceCode(error) === 'RECEIPT_NOT_FOUND') return null
        // An operation refused for good: the receipt repeats that refusal.
        throw cupError(error)
      }
      try { return seen(parseSnapshot(raw)) } catch { throw 'network' as PurchaseError }
    },
    async buy({ code, price, requestId }) { return post(CUP_PATHS.buy, { code, expect: price, idempotencyKey: requestId }) },
    async reroll({ price, requestId }) { return post(CUP_PATHS.reroll, { expect: price, idempotencyKey: requestId }) },
    async switchHouse({ house: to, price, requestId }) { return post(CUP_PATHS.switch, { house: to, expect: price, idempotencyKey: requestId }) },
  }
}
