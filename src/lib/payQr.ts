import type { ReactNode } from 'react'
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
  /** За что платят: вещь на герое, имя и остаток рубинов. Без этого окно показывает только сумму. */
  goods?: PayGoods
}

/** Из 199 оплат вещи дошли две: люди закрывали QR через две секунды, потому что окно показывало одну сумму (24.12.2026). */
export interface PayGoods {
  code: string
  name: string
  art: ReactNode
  /** Сундук: после оплаты он откроется, а не «вещь твоя». */
  chest?: boolean
  /** Рубинов на счету после покупки. */
  left: number | null
  /** Закрыли, не заплатив: вернуть человека к вещи. */
  back?: () => void
}

interface PayQrState {
  spec: PayQrSpec | null
  /** Закрытая, но не оплаченная оплата вещи: «Продолжить оплату» открывает её же. */
  held: PayQrSpec | null
  /** Крестик, Esc или клик мимо. */
  dismiss: () => void
  /** Оплата прошла, а разовый пакет уже недоступен: деньги остались на кошельке (services#527). */
  wallet: { amountKopecks: number } | null
  showWallet: (amountKopecks: number) => void
  closeWallet: () => void
  open: (spec: PayQrSpec) => void
  close: () => void
}

export const usePayQr = create<PayQrState>((set, get) => ({
  spec: null,
  held: null,
  wallet: null,
  showWallet: (amountKopecks) => {
    set({ spec: null, held: null, wallet: { amountKopecks } })
    track('pay_wallet_note', { kopecks: amountKopecks })
  },
  closeWallet: () => set({ wallet: null }),
  open: (spec) => {
    set({ spec, held: null, wallet: null })
    track('pay_qr_open', { kopecks: spec.amountKopecks })
  },
  close: () => set({ spec: null }),
  dismiss: () => {
    const { spec } = get()
    set({ spec: null, held: spec?.goods ? spec : null })
    if (spec?.goods) track('ui_click', { el: 'pay_qr_back', item: spec.goods.code, kopecks: spec.amountKopecks })
    spec?.goods?.back?.()
  },
}))

/** Начатая оплата этой вещи. */
export const heldPay = (code: string): PayQrSpec | null => {
  const { held } = usePayQr.getState()
  return held?.goods?.code === code ? held : null
}

export const closePayQr = (topupId?: string) => {
  const { spec: cur, held } = usePayQr.getState()
  if (held && (!topupId || held.topupId === topupId)) usePayQr.setState({ held: null })
  if (cur && (!topupId || cur.topupId === topupId)) usePayQr.getState().close()
}
