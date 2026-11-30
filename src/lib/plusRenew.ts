import { api } from './api'

/**
 * Продлить PLUS с баланса - только по нажатию (разбор денег 29.11.2026). Пока привязка СБП жива, шлюз может списать сам,
 * поэтому служба с баланса автоматически не берёт ничего: лаунчер при входе предлагает кнопку, если срок вышел,
 * а денег на балансе хватает. Старая служба ручек не знает (404): тогда предложения нет.
 */
export interface PlusRenewOffer {
  tier: string
  priceKopecks: number
  canPay: boolean
}

export function isRenewOffer(v: unknown): v is PlusRenewOffer {
  const p = v as Partial<PlusRenewOffer> | null
  return !!p && typeof p === 'object' && typeof p.priceKopecks === 'number' && p.priceKopecks > 0 && p.canPay === true
}

export async function fetchRenewOffer(): Promise<PlusRenewOffer | null> {
  const res = await api<{ offer?: unknown }>('/launcher/plus/wallet/renew-offer')
  return isRenewOffer(res?.offer) ? res.offer : null
}

export const renewFromWallet = () => api<{ paidUntil: string }>('/launcher/plus/wallet/renew', { method: 'POST', body: '{}' })
