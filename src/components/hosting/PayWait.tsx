import { ModalX } from '../ModalX'
import { useT } from '../../i18n'
import { moneyText } from '../../lib/useMoney'
import { openHostPay, type HostPay } from '../../lib/hostingPayWatch'

/**
 * «Проверяем оплату»: пиксельный индикатор, сумма, «Открыть ещё раз» (страница оплаты Millida в браузере) и «Отменить».
 * Крестик — общий ModalX, он отменяет так же, как «Отменить». Один экран для комнат, нового сервера и смены тарифа.
 */
export function PayWait({ pay, onCancel, track }: { pay: HostPay | null; onCancel: () => void; track: string }) {
  const t = useT()
  return (
    <div className="pw" aria-busy="true">
      <ModalX onClick={onCancel} esc track={track + '_close'} />
      <span className="pw-spin" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
      <b className="pw-h">{t('Проверяем оплату')}</b>
      {pay ? <span className="pw-sum">{moneyText(pay.amountMinor, pay.currency)}</span> : null}
      <div className="pw-acts">
        <button className="btn md primary" data-track={track + '_open'} onClick={() => void openHostPay()}>
          {t('Открыть ещё раз')}
        </button>
        <button className="btn md secondary" data-track={track + '_cancel'} onClick={onCancel}>
          {t('Отменить')}
        </button>
      </div>
    </div>
  )
}
