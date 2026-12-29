import { api } from './api'
import { isPayStart, type PayStart } from './nyPay'
import { formatMoney } from './money'

/**
 * «Докупить недостающее» (24.12.2026): рубинов не хватает — одна оплата на недостающее, и вещь, сундук или набор приходят сразу.
 * Сумму и рубины считает служба. Старая служба ручки не знает — null, остаётся оплата пакетом (`payItem`).
 */
export type GapTarget = { code: string; source: string } | { caseId: string; count?: number } | { setId: string; colorway?: string }

export interface GapOffer {
  pack: string
  /** Сколько рубинов начислится. */
  rubies: number
  /** Сколько останется после покупки. */
  left: number
  sum: string
}

export interface GapQuote {
  price: number
  short: number
  offer: GapOffer | null
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export function readGap(raw: unknown): GapQuote | null {
  const r = raw as { price?: unknown; short?: unknown; offer?: Record<string, unknown> | null } | null
  if (!r || typeof r !== 'object' || !num(r.price) || !num(r.short)) return null
  const o = r.offer
  const cur = o?.currency === 'RUB' || o?.currency === 'USD' ? o.currency : null
  const ok = !!o && !!cur && typeof o.pack === 'string' && num(o.rubies) && num(o.left) && num(o.amountMinor) && o.amountMinor > 0
  return { price: r.price, short: r.short, offer: ok ? { pack: o.pack as string, rubies: o.rubies as number, left: o.left as number, sum: formatMoney(o.amountMinor as number, cur) } : null }
}

const query = (target: GapTarget) => new URLSearchParams(Object.entries(target).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])).toString()

export const loadGap = (target: GapTarget): Promise<GapQuote | null> => api<unknown>('/launcher/pay/gap?' + query(target)).then(readGap, () => null)

/** Ответ оплаты сундука несёт номер открытия: с ним служба отдаёт приз, купленный этой оплатой. */
export const paidCase = (start: PayStart): string | undefined => {
  const id = (start as { caseRequestId?: unknown }).caseRequestId
  return typeof id === 'string' && id ? id : undefined
}

/** `expect` — цена, которую видел человек: сменилась — служба откажет, а не спишет другую. */
export async function payGap(target: GapTarget, expect: number): Promise<PayStart> {
  const res = await api<unknown>('/launcher/pay/gap', { method: 'POST', body: JSON.stringify({ ...target, expect }) })
  if (!isPayStart(res)) throw new Error('pay: unexpected answer')
  return res
}
