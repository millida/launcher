import { Icon } from './Icon'
import { useUi } from '../state/ui'
import { pressCancel } from '../lib/launch'
import { prelaunchCounter, prelaunchPct, prelaunchStageName } from '../lib/launchView'
import { FIRST_WINDOW_MS } from '../lib/windowEta'
import { OpeningNotice } from './GameOpening'
import { tx, useT } from '../i18n'

export function Toast() {
  const toastMsg = useUi((s) => s.toastMsg)
  const toastShow = useUi((s) => s.toastShow)
  const toastKind = useUi((s) => s.toastKind)
  const toastAction = useUi((s) => s.toastAction)
  const hideToast = useUi((s) => s.hideToast)
  return (
    <div
      className={'toast ' + toastKind + (toastShow ? ' show' : '') + (toastAction ? ' has-act' : '')}
      id="toast"
      role={toastKind === 'error' ? 'alert' : 'status'}
      aria-live={toastKind === 'error' ? 'assertive' : 'polite'}
    >
      <Icon id={toastKind === 'error' ? 'i-alert' : 'i-check'} />
      <span id="toastMsg">{tx(toastMsg)}</span>
      {toastAction ? (
        <button
          className="toast-act"
          onClick={() => {
            toastAction.run()
            hideToast()
          }}
        >
          {toastAction.label}
        </button>
      ) : null}
    </div>
  )
}

/// The lobby shows launch progress on the Play button itself; on every other
/// screen it lives here, in the same shell as the other notices.
export function LaunchToast() {
  const t = useT()
  const pl = useUi((s) => s.prelaunch)
  const lobby = useUi((s) => s.screen === 'play')
  if (!pl.open || lobby) return null
  const pct = prelaunchPct(pl.pct)
  const count = prelaunchCounter(pl.msg)
  if (pl.waiting && pl.waitingSince)
    return (
      <div className="toast show has-act launch-toast" id="launchToast" role="status">
        <span className="spin" aria-hidden="true"></span>
        <OpeningNotice since={pl.waitingSince} expected={pl.waitingMs || FIRST_WINDOW_MS} />
        <button className="launch-toast-x" aria-label={t('Остановить')} data-track="stop_waiting_game" onClick={() => pressCancel()}>
          <Icon id="i-x" />
        </button>
      </div>
    )
  return (
    <div className="toast show has-act launch-toast" id="launchToast" role="status">
      <span className="spin" aria-hidden="true"></span>
      <span className="launch-toast-body">
        <span className="launch-toast-row">
          <span className="launch-toast-name">{tx(prelaunchStageName(pl))}</span>
          <b className="launch-toast-pct">{(count ? count + ' · ' : '') + pct + '%'}</b>
        </span>
        <span className="launch-toast-bar">
          <i style={{ width: pct + '%' }} />
        </span>
      </span>
      <button className="launch-toast-x" aria-label={t('Отменить запуск')} data-track="cancel_launch" onClick={() => pressCancel()}>
        <Icon id="i-x" />
      </button>
    </div>
  )
}
