import { api } from './api'
import { liveInterval } from './liveInterval'
import { openPaymentUrl } from './openPayment'
import { usdCentsCoveringKopecks } from './money'

/**
 * Оплата одним шагом (разбор денег 29.11.2026, docs/NEW-YEAR-2026-API.md, раздел 12).
 * Не хватает денег на пакет рубинов: служба заводит пополнение ровно на недостающее,
 * игрок платит картой или СБП на странице оплаты, а покупка завершается сама. Лаунчер только
 * открывает страницу и ждёт отметку «готово». Старая служба ручки не знает (404): тогда всё как было.
 */
export type PayStart =
  | { status: 'bought'; kind: string; balance?: number; paidUntil?: string }
  | { status: 'topup'; kind: string; topupId: string; checkoutUrl: string; amountKopecks: number; missingKopecks: number }

export interface PayState {
  topupId: string
  paid: boolean
  done: boolean
  failed: boolean
}

const MIN_TOPUP_KOPECKS = 10_000

export function isPayStart(v: unknown): v is PayStart {
  const p = v as Partial<PayStart & { topupId: unknown; checkoutUrl: unknown }> | null
  if (!p || typeof p !== 'object') return false
  if (p.status === 'bought') return true
  return p.status === 'topup' && typeof p.topupId === 'string' && typeof p.checkoutUrl === 'string'
}

/** Сколько человек заплатит на странице оплаты: недостающее, но не меньше минимального пополнения. */
export const payAmountKopecks = (missingKopecks: number): number => Math.max(missingKopecks, MIN_TOPUP_KOPECKS)

const MIN_USD_CENTS = 500
const MAX_USD_CENTS = 100_000

/// The same sum the service asks on the checkout: a dollar price list tops up in dollars.
export function payAmount(missingKopecks: number, currency: 'RUB' | 'USD', rubPerUsd: number | null): { currency: 'RUB' | 'USD'; minor: number } | null {
  if (currency === 'RUB') return { currency, minor: payAmountKopecks(missingKopecks) }
  if (!rubPerUsd || rubPerUsd <= 0) return null
  return { currency, minor: Math.min(Math.max(MIN_USD_CENTS, usdCentsCoveringKopecks(missingKopecks, rubPerUsd)), MAX_USD_CENTS) }
}

export async function payPack(pack: string, promo?: string): Promise<PayStart> {
  const res = await api<unknown>('/launcher/pay/pack', { method: 'POST', body: JSON.stringify(promo ? { pack, promo } : { pack }) })
  if (!isPayStart(res)) throw new Error('pay: unexpected answer')
  return res
}

export const payState = (topupId: string) => api<PayState>('/launcher/pay/' + encodeURIComponent(topupId))

const WATCH_MS = 3_000
const WATCH_LIMIT_MS = 20 * 60_000

let stop: (() => void) | null = null

/**
 * Ждёт, пока оплаченное пополнение закончится покупкой. Один ожидатель на лаунчер: новая оплата
 * заменяет прежнюю. Опрос идёт только пока окно видно (liveInterval) и не дольше 20 минут.
 */
export function watchPay(topupId: string, onDone: () => void, onFail: () => void): void {
  stop?.()
  const until = Date.now() + WATCH_LIMIT_MS
  let busy = false
  const end = () => {
    stop?.()
    stop = null
  }
  stop = liveInterval(() => {
    if (busy) return
    if (Date.now() > until) return end()
    busy = true
    void payState(topupId)
      .then((s) => {
        if (s.done) {
          end()
          onDone()
        } else if (s.failed) {
          end()
          onFail()
        }
      })
      .catch(() => undefined)
      .finally(() => {
        busy = false
      })
  }, WATCH_MS)
}

/** Открыть страницу оплаты пополнения. false - адрес не прошёл проверку хостов. */
export const openCheckout = (start: Extract<PayStart, { status: 'topup' }>): boolean => openPaymentUrl(start.checkoutUrl)
