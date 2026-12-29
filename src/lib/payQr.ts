import { create } from 'zustand'
import { track } from './telemetry'

/**
 * QR СБП прямо в лаунчере (06.12.2026, 03-seo/исследования-1206/рубины-обрыв-оплаты.md):
 * 52 % неоплаченных попыток купить рубины (565 за 30 дней, 113 тыс. ₽) обрывались на странице
 * выбора способа оплаты — человек уходил, не выбрав. Теперь при нехватке денег окно сразу
 * показывает QR СБП на недостающую сумму; страница со способами — запасная ссылка.
 */
export interface PayQrSpec {
  topupId: string
  /** Ссылка НСПК, её и кодирует QR. */
  url: string
  amountKopecks: number
  /** Страница оплаты со всеми способами — «Другой способ». */
  checkoutUrl: string
}

interface PayQrState {
  spec: PayQrSpec | null
  /** Оплата прошла, а разовый пакет уже недоступен: деньги остались на кошельке (services#527). */
  wallet: { amountKopecks: number } | null
  showWallet: (amountKopecks: number) => void
  closeWallet: () => void
  open: (spec: PayQrSpec) => void
  close: () => void
}

export const usePayQr = create<PayQrState>((set) => ({
  spec: null,
  wallet: null,
  showWallet: (amountKopecks) => {
    set({ spec: null, wallet: { amountKopecks } })
    track('pay_wallet_note', { kopecks: amountKopecks })
  },
  closeWallet: () => set({ wallet: null }),
  open: (spec) => {
    set({ spec })
    track('pay_qr_open', { kopecks: spec.amountKopecks })
  },
  close: () => set({ spec: null }),
}))

export const closePayQr = (topupId?: string) => {
  const cur = usePayQr.getState().spec
  if (cur && (!topupId || cur.topupId === topupId)) usePayQr.getState().close()
}
