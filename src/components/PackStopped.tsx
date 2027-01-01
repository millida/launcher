import { Overlay } from './v8/Overlay'
import { Icon } from './Icon'
import { hasTauri } from '../ipc/tauri'
import { openUrl } from '../ipc/commands'
import type { CrashInfo } from '../ipc/events'
import { realLaunch } from '../lib/launch'
import { tx, useT } from '../i18n'

/** Stopped this many times in a row, the start does not go through by itself. */
const STOPPED_ROW = 3
/** Where the authors of Arcania answer players. Empty: the line is not shown, an advice to write nowhere helps nobody. */
const SUPPORT_URL: string = ''

/** A paid pack stopped its own start: nothing here is broken and nothing can be repaired, the next start usually goes through. */
export function PackStopped({ info, close }: { info: CrashInfo; close: () => void }) {
  const t = useT()
  return (
    <Overlay center size={480} label={tx(info.reason)} onClose={close}>
      <div>
        <div className="crash-head">
          <span className="crash-ic">
            <Icon id="i-alert" />
          </span>
          <div>
            <h3>{tx(info.reason)}</h3>
            <div className="sub" style={{ marginTop: '2px' }}>
              {info.profile}
            </div>
          </div>
        </div>
        <p className="crash-reason">{t('Запусти ещё раз')}</p>
        <div className="crash-acts">
          <button
            className="btn lg primary"
            data-enter
            data-track="pack_stopped_again"
            onClick={() => {
              close()
              if (hasTauri()) realLaunch(info.profile)
            }}
          >
            <Icon id="i-play" flat /> {t('Запустить')}
          </button>
          {SUPPORT_URL && (info.row ?? 0) >= STOPPED_ROW ? (
            <button className="btn lg secondary" data-track="pack_stopped_support" onClick={() => openUrl(SUPPORT_URL)}>
              <Icon id="i-headset" /> {t('Напиши в поддержку Arcania')}
            </button>
          ) : null}
        </div>
      </div>
    </Overlay>
  )
}
