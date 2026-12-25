import { useEffect, useState } from 'react'
import { Icon } from '../Icon'
import { showReward } from '../reward/rewardBus'
import { openAccountAdd } from '../../state/accountAdd'
import { useShopLook } from '../../state/shopLook'
import { wearNow } from '../../state/wearIntent'
import { WELCOME_ART, WELCOME_CODE, useGiftPhase, useWelcomeGift } from '../../state/welcomeGift'
import { showToast } from '../../state/ui'
import { restTry } from '../../lib/shopTry'
import { apiErrorText } from '../../lib/apiError'
import { trackImpression } from '../../lib/uiTrack'
import { useFitText } from '../../lib/useFitText'
import { track } from '../../lib/telemetry'
import { t, useT } from '../../i18n'
import '../../styles/pixel/welcome-gift.css'

/** Забрать нимб: выдача, миг награды, понятный ответ на сбой. Работает и после ухода плашки с экрана. */
async function take() {
  const r = await useWelcomeGift.getState().claim()
  if (!r) return
  if (r.kind === 'granted') {
    // Имя события в whitelist службы одно на все нажатия; по el считается доля новичков, дошедших до вещи.
    track('ui_click', { screen: 'rubies', section: 'welcome_gift', el: 'welcome_claimed', id: WELCOME_CODE })
    const { item, equipped } = r
    showReward({
      items: [{ name: item.name, preview: WELCOME_ART, rarity: item.rarity }],
      ...(equipped ? { sub: t('Надето') } : { onWear: () => wearNow([{ code: item.code }]) }),
    })
  } else if (r.kind === 'owned') showToast(t('Вещь уже твоя'), 'ok')
  else showToast(r.kind === 'failed' ? apiErrorText(r.error, t('Магазин не ответил, попробуй позже')) : t('Магазин не ответил, попробуй позже'), 'error')
}

/** Первая плашка магазина у новичка: нимб, «Бесплатно», «Забрать». Забран или неизвестно — плашки нет вовсе. */
export function WelcomeGiftPlate({ on }: { on: boolean }) {
  const t = useT()
  const phase = useGiftPhase()
  const busy = useWelcomeGift((s) => s.busy)
  const hat = useShopLook((s) => !!s.tried.hat)
  const shown = phase === 'claim' || phase === 'login'
  const nameFit = useFitText<HTMLHeadingElement>(shown ? t('Нимб') : '', 24)
  // Фигура магазина надетого не показывает, только примерку: нимб стоит на ней и после «Забрать», до ухода из магазина.
  const [offered, setOffered] = useState(false)
  if (offered !== (on && (offered || phase === 'claim'))) setOffered(!offered)
  const trying = offered && !hat

  // Магазин открыт: служба могла не ответить раньше или выдать нимб сама — спрашиваем ещё раз.
  useEffect(() => {
    if (on) void useWelcomeGift.getState().load()
  }, [on])
  useEffect(() => {
    if (on && shown) trackImpression('welcome_gift', [WELCOME_CODE], 'rubies')
  }, [on, shown])
  useEffect(() => {
    if (!trying) return
    restTry(WELCOME_CODE)
    return () => restTry(null)
  }, [trying])

  if (!shown) return null
  return (
    <div className="v8-shop-panel">
      <section className="wg" data-section="welcome_gift" aria-label={t('Нимб') + ': ' + t('Подарок')}>
        <img className="wg-art" src={WELCOME_ART} alt="" draggable={false} />
        <div className="wg-side">
          <h2 ref={nameFit}>{t('Нимб')}</h2>
          <span className="wg-free">{t('Подарок')}</span>
          <button
            className="btn lg primary wg-take"
            disabled={busy}
            aria-busy={busy || undefined}
            data-track="welcome_claim"
            data-id={WELCOME_CODE}
            onClick={() => (phase === 'login' ? openAccountAdd('millida') : void take())}
          >
            {busy ? <span className="spin" aria-hidden="true" /> : <Icon id="i-gift" />}
            {t('Забрать')}
          </button>
        </div>
      </section>
    </div>
  )
}
