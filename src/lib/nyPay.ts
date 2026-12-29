import { api } from './api'
import { liveInterval } from './liveInterval'
import { openPaymentUrl } from './openPayment'
import { isPaymentUrl, isSbpQrUrl } from './payHosts'
import { closePayQr, usePayQr, type PayGoods } from './payQr'
import { usdCentsCoveringKopecks } from './money'
import { refreshMoney } from './useMoney'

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
  /** Оплата прошла, пакет недоступен: деньги на кошельке. */
  wallet?: boolean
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

/**
 * Сумма на кнопке «Купить · N ₽» у вещи — ровно та, что попросит QR (18.12.2026: на кнопке было «99 ₽»,
 * а QR просил 100 ₽). Служба берёт недостающее до цены пакета (charge − кошелёк), но не меньше минимального
 * пополнения. Кошелёк покрывает пакет — денег не просят, на кнопке цена пакета. Кошелёк неизвестен — считаем пустым.
 */
export function itemPayKopecks(chargeKopecks: number, missingKopecks: number | null, covered: boolean): number {
  if (covered) return chargeKopecks
  return payAmountKopecks(missingKopecks ?? chargeKopecks)
}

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

/**
 * Вещь в одно нажатие (06.12.2026, «сначала покупаешь»): рубинов хватает — служба покупает сразу; нет — сама
 * подбирает пакет и заводит одну оплату «пакет, потом вещь». Старая служба ручки не знает — null, путь прежний.
 */
export async function payItem(code: string, source: string, pack?: string): Promise<PayStart | null> {
  const res = await api<unknown>('/launcher/pay/item', { method: 'POST', body: JSON.stringify(pack ? { code, source, pack } : { code, source }) }).catch((e) => {
    if (isMissingRoute(e)) return null
    throw e
  })
  if (res === null) return null
  if (!isPayStart(res)) throw new Error('pay: unexpected answer')
  return res
}

const isMissingRoute = (e: unknown) => /404|not found|cannot post|нет такой/i.test(String((e as { message?: string })?.message ?? e))

const WATCH_MS = 3_000
const WATCH_LIMIT_MS = 20 * 60_000

let stop: (() => void) | null = null

/**
 * Ждёт, пока оплаченное пополнение закончится покупкой. Один ожидатель на лаунчер: новая оплата
 * заменяет прежнюю. Опрос идёт только пока окно видно (liveInterval) и не дольше 20 минут.
 */
/** `onFail(paid)`: true — деньги пришли, а покупка не прошла (скидка кончилась): рубины остались у человека. */
export function watchPay(topupId: string, amountKopecks: number, onDone: () => void, onFail: (paid: boolean) => void): void {
  stop?.()
  const until = Date.now() + WATCH_LIMIT_MS
  let busy = false
  const end = () => {
    cancel()
    if (stop === cancel) stop = null
  }
  const cancel = liveInterval(() => {
    if (busy) return
    if (Date.now() > until) {
      end()
      closePayQr(topupId)
      return
    }
    busy = true
    void payState(topupId)
      .then((s) => {
        // Stopping the timer does not cancel an in-flight reply from an older checkout.
        if (stop !== cancel) return
        if (s.wallet) {
          end()
          closePayQr(topupId)
          usePayQr.getState().showWallet(amountKopecks)
          void refreshMoney()
        } else if (s.done) {
          end()
          closePayQr(topupId)
          onDone()
        } else if (s.failed) {
          end()
          closePayQr(topupId)
          onFail(s.paid === true)
        }
      })
      .catch(() => undefined)
      .finally(() => {
        busy = false
      })
  }, WATCH_MS)
  stop = cancel
}

/** Открыть страницу оплаты пополнения. false - адрес не прошёл проверку хостов. */
export const openCheckout = (start: Extract<PayStart, { status: 'topup' }>): boolean => openPaymentUrl(start.checkoutUrl)

/**
 * Пакет под нехватку — то же правило, что у службы (pay-pick.ts): самый дешёвый из покрывающих, иначе самый большой.
 * Разовые, кроме стартового, служба для этого не берёт.
 */
export function packFor<P extends { code: string; rubies: number; kopecks: number; oneTime?: boolean }>(packs: readonly P[], shortRubies: number): P | null {
  const list = packs.filter((p) => !p.oneTime || p.code === 'starter')
  if (!list.length) return null
  const covering = list.filter((p) => p.rubies >= shortRubies).sort((a, b) => a.kopecks - b.kopecks || b.rubies - a.rubies)
  return covering[0] ?? [...list].sort((a, b) => b.rubies - a.rubies)[0] ?? null
}

/** Ответ службы на «оплатить СБП» по готовому пополнению (та же ручка, что у страницы оплаты сайта). */
interface SbpInit {
  sbpQrUrl?: string | null
}

/**
 * Не хватает денег: сразу QR СБП в окне лаунчера. Служба не дала ссылку НСПК (касса другая,
 * валюта не рубли, сбой) — открываем страницу оплаты в браузере, как раньше.
 * 'qr' — показан QR, 'browser' — открыта страница, false — ссылка не прошла проверку.
 */
export async function startPay(start: Extract<PayStart, { status: 'topup' }>, goods?: PayGoods): Promise<'qr' | 'browser' | false> {
  const init = await api<SbpInit>(
    '/core/wallet/topups/' + encodeURIComponent(start.topupId) + '/payment-init?method=sbp&qr=1',
  ).catch(() => null)
  const url = init?.sbpQrUrl ?? null
  if (isSbpQrUrl(url)) {
    usePayQr.getState().open({ topupId: start.topupId, url: url as string, amountKopecks: start.amountKopecks, checkoutUrl: start.checkoutUrl, goods })
    return 'qr'
  }
  return openCheckout(start) ? 'browser' : false
}

/**
 * QR рядом с картой (18.12.2026, штаб/_сейчас/economy-items/РУБИНЫ-ОПЛАТА-1218.md): 98 % показов QR — на Windows,
 * игрок сидит за компьютером, а карта пряталась за ссылкой «Другой способ». С 13.12 наборы рубинов упали
 * с 8–11 до 2,5–5,5 тыс. ₽ в день. На компьютере QR и карта — равные способы; на телефоне QR и ссылка, как было.
 */
export const payOnDesk = (ua: string): boolean => !/android|iphone|ipad|ipod|mobile/i.test(ua)

/** Ответ службы на «оплатить картой» по готовому пополнению. */
interface CardInit {
  paymentUrl?: string | null
}

/**
 * Куда ведёт «Картой»: страница карты кассы (Aurapay, Antilopay — служба сама выбирает, кто сейчас берёт карту),
 * если её адрес из списка платёжных; иначе страница оплаты сайта со всеми способами.
 */
export function cardTarget(init: CardInit | null, checkoutUrl: string): string {
  const url = init?.paymentUrl ?? null
  return url && isPaymentUrl(url) && !isSbpQrUrl(url) ? url : checkoutUrl
}

/** «Картой» в окне QR: заводим оплату картой по тому же пополнению и открываем её в браузере. */
export async function payByCard(topupId: string, checkoutUrl: string): Promise<boolean> {
  const init = await api<CardInit>('/core/wallet/topups/' + encodeURIComponent(topupId) + '/payment-init?method=card').catch(() => null)
  return openPaymentUrl(cardTarget(init, checkoutUrl))
}
