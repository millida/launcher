import { CUP_PATHS, type Call } from './remote'
import type { CupService, PurchaseError, Snapshot } from './types'

// DEV stand only: the demo service behind the same HTTP contract the real one answers (docs/HOUSE-CUP-SERVER.ru.md),
// so the launcher reads the stand through the very client and parser it uses with the service.
const REFUSAL: Record<Exclude<PurchaseError, 'network'>, string> = {
  funds: 'http 402: Не хватает средств [INSUFFICIENT_FUNDS]',
  limit: 'http 409: Лимит исчерпан [LIMIT_REACHED]',
  closed: 'http 409: Кубок закрыт [CUP_CLOSED]',
  wallet: 'http 503: Кошелёк недоступен [WALLET_UNAVAILABLE]',
  changed: 'http 409: Цена изменилась [PRICE_CHANGED]',
}

const iso = (ms: number) => new Date(ms).toISOString()

/** The wire form of a state: times as ISO 8601. */
export function toWire(s: Snapshot): unknown {
  return {
    ...s, now: iso(s.now), reset: iso(s.reset), ends: iso(s.ends), seasonEnd: iso(s.seasonEnd), shopEnd: iso(s.shopEnd),
    season: { ...s.season, rounds: s.season.rounds.map((r) => ({ ...r, start: iso(r.start), end: iso(r.end) })) },
  }
}

export function createDemoServer(service: CupService): Call {
  return async (path, init) => {
    const method = init?.method ?? 'GET'
    let body: Record<string, unknown> = {}
    try { body = init?.body ? JSON.parse(init.body) : {} } catch { throw new Error('http 400') }
    const str = (v: unknown) => (typeof v === 'string' ? v : '')
    const num = (v: unknown) => (typeof v === 'number' ? v : NaN)
    try {
      if (method === 'GET' && path === CUP_PATHS.state) return toWire(await service.read())
      const scoped = /^\/launcher\/cups\/([^/]+)\/(join|orders|reroll|switch|receipts\/([^/]+))$/.exec(path)
      if (!scoped) throw new Error('http 404')
      const current = await service.read()
      // A write for another season is refused, as the service refuses it.
      if (decodeURIComponent(scoped[1]!) !== current.season.id) throw new Error('http 409: Сезон сменился [SEASON_OVER]')
      const action = scoped[2]!
      if (method === 'GET' && scoped[3]) {
        const found = await service.receipt(decodeURIComponent(scoped[3]))
        if (!found) throw new Error('http 404: Квитанции нет [RECEIPT_NOT_FOUND]')
        return toWire(found)
      }
      if (method !== 'POST') throw new Error('http 405')
      if (action === 'join') return toWire(await service.join())
      if (action === 'orders')
        return toWire(await service.buy({ code: str(body.code), price: num(body.expect), requestId: str(body.idempotencyKey) }))
      if (action === 'reroll')
        return toWire(await service.reroll({ price: num(body.expect), requestId: str(body.idempotencyKey) }))
      if (action === 'switch')
        return toWire(await service.switchHouse({ house: num(body.house) as never, price: num(body.expect), requestId: str(body.idempotencyKey) }))
      throw new Error('http 404')
    } catch (error) {
      if (error === 'network') throw new TypeError('Load failed')
      if (typeof error === 'string' && error in REFUSAL) throw new Error(REFUSAL[error as keyof typeof REFUSAL])
      throw error
    }
  }
}
