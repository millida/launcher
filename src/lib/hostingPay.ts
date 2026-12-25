// Нехватка денег на хостинг и комнату — сразу оплата, без повторного выбора (владелец 10.12.2026).
// Тот же путь, что у сайта: пополнение с намерением (`POST /core/wallet/topup` с `intent`), служба после
// зачисления сама доводит покупку (HostingTopupIntentService в trade-api). Здесь — только чистые правила:
// хватает ли баланса, сколько платить, какое намерение и какой сервер получился.
import type { MoneyCurrency, MoneyShortfall, MoneyView } from './money'

export type HostIntentKind = 'hosting-new' | 'hosting-plan'

export interface HostIntent {
  kind: HostIntentKind
  ref: string
  meta: Record<string, string | number>
}

/** Сроки, которые служба принимает в намерении нового сервера (NEW_SERVER_MONTHS); иное она сводит к месяцу. */
const NEW_SERVER_MONTHS = [1, 3, 6, 12]
const ROOM_NAME_MAX = 32
const ROOM_LANG = /^[a-z]{2}$/

export interface HostNewChoice {
  planCode: string
  months: number
  playKind: string
  crossplay?: boolean
  /** Мастер комнат: сервер сразу становится комнатой с этим названием и языком. */
  room?: { name: string; lang: string; access?: 'all' | 'friends' | 'code'; voice?: boolean }
}

/**
 * Намерение «новый сервер» — те же поля, что шлёт мастер сайта (`/hosting/new`), плюс `direct`: мастера, который
 * доделает покупку сам, после банка нет, поэтому сервер создаёт служба сразу после зачисления, без 20 минут ожидания.
 */
export function hostingNewIntent(c: HostNewChoice): HostIntent {
  const months = NEW_SERVER_MONTHS.includes(c.months) ? c.months : 1
  const meta: Record<string, string | number> = { months, playKind: c.playKind, direct: 'y' }
  if (c.crossplay && c.playKind === 'vanilla') meta.crossplay = 'y'
  if (c.room) {
    meta.openRoom = 'y'
    const name = Array.from(c.room.name.replace(/\s+/g, ' ').trim()).slice(0, ROOM_NAME_MAX).join('')
    if (name) meta.roomName = name
    // Служба берёт две латинские буквы: pt-BR — это pt.
    const lang = c.room.lang.toLowerCase().slice(0, 2)
    if (ROOM_LANG.test(lang)) meta.roomLang = lang
    // Шаг «Кто войдёт и голос» (за флагом): значения по умолчанию в намерение не кладём.
    if (c.room.access && c.room.access !== 'all') meta.roomAccess = c.room.access
    if (c.room.voice === false) meta.roomVoice = 'n'
  }
  return { kind: 'hosting-new', ref: c.planCode, meta }
}

/** Намерение «сменить тариф» — как окно тарифа на сайте (`hosting-plan-modal`). */
export const hostingPlanIntent = (serverId: string, code: string, months = 1): HostIntent => ({
  kind: 'hosting-plan',
  ref: serverId,
  meta: { code, months },
})

export type WalletSplit = { kind: 'enough' } | { kind: 'unknown' } | { kind: 'short'; fromBalance: number; due: number; currency: MoneyCurrency }

const MIN_TOPUP: Partial<Record<MoneyCurrency, number>> = { RUB: 10_000, USD: 500 }

/**
 * Хватает ли баланса на покупку по цене из котировки (`priceMinor` в валюте показа). Нехватка — сколько уйдёт
 * с баланса и сколько доплатить: доплата — не меньше минимального пополнения, рубли — целыми.
 * Валюта баланса другая или баланса нет — 'unknown': решит ответ службы.
 */
export function walletSplit(priceMinor: number, cur: MoneyCurrency, view: MoneyView | null): WalletSplit {
  if (!view || !(priceMinor > 0) || view.balance.displayCurrency !== cur) return { kind: 'unknown' }
  const balance = Math.max(0, view.balance.displayMinor)
  if (balance >= priceMinor) return { kind: 'enough' }
  const missing = priceMinor - balance
  const offer = cur === 'RUB' || cur === 'USD' ? view.topup?.[cur] : undefined
  const min = Math.max(offer?.minMinor ?? 0, MIN_TOPUP[cur] ?? 0)
  const rounded = cur === 'RUB' ? Math.ceil(missing / 100) * 100 : missing
  const due = Math.min(Math.max(rounded, min), offer?.maxMinor ?? Number.MAX_SAFE_INTEGER)
  return { kind: 'short', fromBalance: balance, due, currency: cur }
}

export interface TopupPay {
  currency: 'RUB' | 'USD'
  amountMinor: number
}

/**
 * Сколько пополнить по отказу службы: её сумма (уже поднята до минимума), без неё — недостающее по балансу.
 * Рубли — от 100 ₽, доллары — от $5 (меньше счёт на карту не выставляется). Рупий у кошелька нет — null.
 */
export function topupForShortfall(s: MoneyShortfall, view: MoneyView | null): TopupPay | null {
  let currency: MoneyCurrency | null = s.topup?.currency ?? null
  let amount = s.topup?.amountMinor ?? 0
  if (!(amount > 0) && s.missingKopecks !== null && s.missingKopecks > 0 && view) {
    currency = view.displayCurrency === 'USD' ? 'USD' : 'RUB'
    amount = currency === 'USD' ? Math.ceil(s.missingKopecks / Math.max(view.rubPerUsd, 1e-9)) : s.missingKopecks
  }
  if ((currency !== 'RUB' && currency !== 'USD') || !(amount > 0)) return null
  const offer = view?.topup?.[currency]
  const min = Math.max(offer?.minMinor ?? 0, MIN_TOPUP[currency] ?? 0)
  const rounded = currency === 'RUB' ? Math.ceil(amount / 100) * 100 : Math.ceil(amount)
  return { currency, amountMinor: Math.min(Math.max(rounded, min), offer?.maxMinor ?? Number.MAX_SAFE_INTEGER) }
}

export interface ListedServer {
  id: string
  name?: string
  address?: string
  planCode?: string | null
}

/** Новый сервер — первый, которого не было до оплаты. Пока его нет — null. */
export function paidNewServer(list: readonly ListedServer[], known: readonly string[]): ListedServer | null {
  const before = new Set(known)
  return list.find((s) => s && typeof s.id === 'string' && !before.has(s.id)) ?? null
}

/** Смена тарифа исполнена, когда сервер уже на новом тарифе. */
export function planReached(list: readonly ListedServer[], serverId: string, code: string): ListedServer | null {
  return list.find((s) => s.id === serverId && s.planCode === code) ?? null
}

/** Статус пополнения (`GET /core/wallet/topups/:id/status`): ждём, оплачено, не прошло. */
export function topupPhase(status: unknown): 'pending' | 'paid' | 'failed' {
  if (status === 'PAID') return 'paid'
  if (status === 'FAILED' || status === 'CANCELLED' || status === 'EXPIRED' || status === 'REFUNDED') return 'failed'
  return 'pending'
}
