import { api } from './api'
import { openPaymentUrl } from './openPayment'

/**
 * Сгоревшая ссылка СБП (разбор денег 29.11.2026): ссылка Antilopay живёт ~16 минут, 60% отказов пополнений -
 * ссылка, которую не оплатили. При следующем входе в течение суток служба отдаёт такую оплату один раз,
 * лаунчер показывает тост «Новая ссылка», кнопка заводит свежее пополнение на ту же сумму и открывает оплату.
 * Старая служба ручки не знает (404): тогда тоста нет.
 */
export interface UnfinishedPay {
  topupId: string
  amountKopecks: number
}

export function isUnfinishedPay(v: unknown): v is UnfinishedPay {
  const p = v as Partial<UnfinishedPay> | null
  return !!p && typeof p === 'object' && typeof p.topupId === 'string' && p.topupId.length > 0 && typeof p.amountKopecks === 'number' && p.amountKopecks > 0
}

/** Сумма для тоста: рубли без копеек. */
export const unfinishedSum = (amountKopecks: number): string => Math.round(amountKopecks / 100).toLocaleString('ru-RU')

export async function fetchUnfinishedPay(): Promise<UnfinishedPay | null> {
  const res = await api<{ unfinished?: unknown }>('/launcher/pay/unfinished')
  return isUnfinishedPay(res?.unfinished) ? res.unfinished : null
}

/** Свежее пополнение на ту же сумму и открыть страницу оплаты. false - адрес не прошёл проверку или служба отказала. */
export async function openFreshLink(topupId: string): Promise<boolean> {
  const res = await api<{ checkoutUrl?: unknown }>('/launcher/pay/' + encodeURIComponent(topupId) + '/renew', { method: 'POST', body: '{}' })
  return typeof res?.checkoutUrl === 'string' && openPaymentUrl(res.checkoutUrl)
}
