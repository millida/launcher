import { ModalX } from '../ModalX'
import { Icon } from '../Icon'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { intlTag, useT } from '../../i18n'
import { api, openExt, SUPPORT_URL } from '../../lib/api'
import { formatMoney } from '../../lib/money'
import { payByCard, payOnDesk } from '../../lib/nyPay'
import { openPaymentUrl } from '../../lib/openPayment'
import { usePayQr } from '../../lib/payQr'
import { Ecc, QrCode } from '../../lib/qrcodegen'
// Окно живёт и вне магазина (оплата хостинга и комнат): его вид приезжает вместе с ним.
import '../../styles/pixel/shop2.css'

/** QR как один путь SVG: модули — квадраты 1×1, рамка тишины — 2 модуля. */
function qrPath(text: string): { size: number; d: string } {
  const qr = QrCode.encodeText(text, Ecc.MEDIUM)
  const border = 2
  let d = ''
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (qr.getModule(x, y)) d += `M${x + border} ${y + border}h1v1h-1z`
    }
  }
  return { size: qr.size + border * 2, d }
}

/** «Написать в поддержку»: сервер сам опишет этот платёж в диалоге, отвечает человек. Диалог открывается на сайте. */
function PayHelp({ topupId }: { topupId: string }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const ask = async () => {
    if (busy) return
    setBusy(true)
    // Не дошло описание платежа или служба молчит — диалог всё равно откроем, человек напишет сам.
    const told = api('/chats/support/payment', { method: 'POST', body: JSON.stringify({ kind: 'topup', id: topupId }) }).catch(() => undefined)
    await Promise.race([told, new Promise((done) => setTimeout(done, 3_000))])
    openExt(SUPPORT_URL)
    setBusy(false)
  }
  return (
    <button type="button" className="pq-other" data-track="pay_qr_support" aria-busy={busy} onClick={() => void ask()}>
      {t('Написать в поддержку')}
    </button>
  )
}

/**
 * Окно «Оплати по СБП»: QR на недостающую сумму. Закрывается само, когда служба отметит
 * оплату (watchPay), или крестиком. Покупка при этом не теряется: оплата дойдёт и позже.
 */
export function PayQrHost() {
  const wallet = usePayQr((s) => s.wallet)
  const closeWallet = usePayQr((s) => s.closeWallet)
  const spec = usePayQr((s) => s.spec)
  const close = usePayQr((s) => s.close)
  const dismiss = usePayQr((s) => s.dismiss)
  const t = useT()
  const qr = useMemo(() => (spec ? qrPath(spec.url) : null), [spec])

  useEffect(() => {
    if (!spec) return
    const key = (e: KeyboardEvent) => e.key === 'Escape' && dismiss()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [spec, dismiss])

  if (wallet)
    return createPortal(
      <div className="modal-bg open vis bs-bg pq-bg" onClick={closeWallet}>
        <div className="modal bs pq" role="dialog" aria-modal="true" aria-label={t('Деньги на кошельке')} onClick={(e) => e.stopPropagation()}>
          <ModalX onClick={closeWallet} />
          <b className="pq-sum">{t('Деньги на кошельке')}</b>
          <span className="pq-line">{t('{sum} ждут на балансе Millida — пакет уже недоступен', { sum: formatMoney(wallet.amountKopecks, 'RUB') })}</span>
          <button className="btn primary" data-track="pay_wallet_ok" onClick={closeWallet}>
            {t('Понятно')}
          </button>
        </div>
      </div>,
      document.body,
    )
  if (!spec || !qr) return null
  const sum = formatMoney(spec.amountKopecks, 'RUB')
  const code = (
    <div className="pq-code">
      <svg viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" role="img" aria-label={t('QR-код для оплаты')}>
        <path d={qr.d} fill="#0b0d0c" />
      </svg>
    </div>
  )
  const goods = spec.goods
  const head = goods ? (
    <div className="pq-goods">
      <div className="pq-art">{goods.art}</div>
      <b className="pq-name">{goods.name}</b>
      <span className="pq-line">{goods.chest ? (goods.left === null ? t('Сундук откроется сразу после оплаты') : t('Сундук откроется сразу, останется {n} рубинов', { n: goods.left.toLocaleString(intlTag()) })) : goods.left === null ? t('Вещь твоя сразу после оплаты') : t('Вещь твоя сразу, останется {n} рубинов', { n: goods.left.toLocaleString(intlTag()) })}</span>
    </div>
  ) : null
  // За компьютером телефон с банком не всегда под рукой: карта стоит рядом с QR на равных.
  if (payOnDesk(navigator.userAgent))
    return createPortal(
      <div className="modal-bg open vis bs-bg pq-bg" onClick={dismiss}>
        <div className={'modal bs pq pq-desk' + (head ? ' has-goods' : '')} role="dialog" aria-modal="true" aria-label={t('Оплатить')} onClick={(e) => e.stopPropagation()}>
          <ModalX onClick={dismiss} />
          {head}
          <b className="pq-sum">{sum}</b>
          <div className="pq-ways">
            <div className="pq-way">
              {code}
              <span className="pq-line">{t('Наведи камеру телефона — откроется банк')}</span>
            </div>
            <div className="pq-way">
              <button
                className="btn primary pq-card"
                data-track="pay_qr_card"
                onClick={() => {
                  void payByCard(spec.topupId, spec.checkoutUrl).then((ok) => ok && close())
                }}
              >
                <Icon id="i-wallet" flat />
                {t('Картой')}
              </button>
              <span className="pq-line">{t('Откроется в браузере')}</span>
            </div>
          </div>
          <PayHelp topupId={spec.topupId} />
        </div>
      </div>,
      document.body,
    )
  return createPortal(
    <div className="modal-bg open vis bs-bg pq-bg" onClick={dismiss}>
      <div className="modal bs pq" role="dialog" aria-modal="true" aria-label={t('Оплата по СБП')} onClick={(e) => e.stopPropagation()}>
        <ModalX onClick={dismiss} />
        {head}
        {code}
        <b className="pq-sum">{t('{sum} по СБП', { sum })}</b>
        <span className="pq-line">{t('Наведи камеру телефона — откроется банк')}</span>
        <button
          className="pq-other"
          data-track="pay_qr_other"
          onClick={() => {
            if (openPaymentUrl(spec.checkoutUrl)) close()
          }}
        >
          {t('Другой способ')}
        </button>
        <PayHelp topupId={spec.topupId} />
      </div>
    </div>,
    document.body,
  )
}
