import { ModalX } from './ModalX'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from './Icon'
import { applyCrashFix, openUrl } from '../ipc/commands'
import { copyText } from '../lib/clipboard'
import { copyLaunchLogLink } from '../lib/crashSupport'
import { backdropClose } from '../lib/dismiss'
import { culpritPattern, lineKind, liveLogFix } from '../lib/liveLog'
import { readPref, writePref } from '../lib/prefs'
import { markFixApplied } from '../lib/repair'
import { useCrash } from '../state/crash'
import { showToast } from '../state/ui'
import { tx, useT } from '../i18n'
import { LIVE_LOG_PREF as PREF, useLiveLog } from './liveLogStore'

/** Окно живого лога запуска: ошибки цветом, виновный мод красным, после вылета — «Починить» тем же исправлением, что и окно вылета. */
export function LiveLog() {
  const t = useT()
  const { open, profile, lines, crash } = useLiveLog()
  const [fixing, setFixing] = useState(false)
  const [manualLink, setManualLink] = useState<string | null>(null)
  const shareRequest = useRef(0)
  const [always, setAlways] = useState(() => readPref(PREF, '0') === '1')
  const box = useRef<HTMLPreElement>(null)
  const culprit = useMemo(() => culpritPattern(crash?.culprits ?? []), [crash])
  const fix = liveLogFix(crash?.actions)

  useEffect(() => {
    const b = box.current
    if (b) b.scrollTop = b.scrollHeight
  }, [lines, open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && useLiveLog.setState({ open: false })
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  useEffect(() => {
    setManualLink(null)
    return () => {
      shareRequest.current++
    }
  }, [open, profile, crash])

  const share = async () => {
    const request = ++shareRequest.current
    setManualLink(null)
    try {
      const link = await copyLaunchLogLink(profile, crash?.logFile, copyText)
      if (request !== shareRequest.current) return
      if (link === null) showToast(t('Ссылка на лог скопирована'), 'ok')
      else {
        setManualLink(link)
        showToast(t('Не удалось скопировать'), 'error')
      }
    } catch (e) {
      if (request === shareRequest.current) showToast(String(e), 'error')
    }
  }

  if (!open) return null
  const close = () => useLiveLog.setState({ open: false })
  const repair = () => {
    if (!fix || !crash) return
    if (fix.kind === 'open-url') {
      openUrl(fix.arg ?? '')
      return
    }
    setFixing(true)
    applyCrashFix(crash.profile, fix.kind, fix.arg ?? '')
      .then((msg) => {
        showToast(msg, 'ok')
        markFixApplied(crash.profile, 'log:' + fix.kind)
        useCrash.getState().close()
        useLiveLog.setState({ open: false, crash: null })
        void import('../lib/autoHeal').then((h) => h.relaunchAfterFix(crash.profile))
      })
      .catch((e) => showToast(String(e), 'error'))
      .finally(() => setFixing(false))
  }

  return (
    <div className="modal-bg open vis" style={{ zIndex: 200 }} {...backdropClose(close)}>
      <div className="modal mw-lg" role="dialog" aria-labelledby="live-log-title">
        <ModalX onClick={close} />
        <div className="crash-head">
          <div>
            <h3 id="live-log-title">{t('Лог запуска')}</h3>
            {profile ? (
              <div className="sub" style={{ marginTop: '2px' }}>
                {profile}
              </div>
            ) : null}
          </div>
        </div>
        <pre ref={box} className="host-console" style={{ height: '360px', margin: 0 }}>
          {lines.length
            ? lines.map((line, i) => {
                const kind = lineKind(line, culprit)
                const cls = kind === 'culprit' ? 'err' : kind === 'err' ? 'lvl-err' : kind === 'warn' ? 'lvl-warn' : undefined
                return (
                  <span key={i} className={cls}>
                    {line + '\n'}
                  </span>
                )
              })
            : t('Игра ещё ничего не написала')}
        </pre>
        {crash ? <p className="crash-reason" style={{ marginTop: '12px' }}>{tx(crash.reason)}</p> : null}
        <div className="crash-acts">
          {fix ? (
            <button className="btn lg primary" data-track="live_log_fix" disabled={fixing} onClick={repair}>
              <Icon id="i-restart" /> {fixing ? t('Чиним…') : tx(fix.label)}
            </button>
          ) : null}
          {manualLink ? (
            <label className="input">
              <input readOnly aria-label={t('Ссылка')} value={manualLink} onFocus={(e) => e.currentTarget.select()} />
            </label>
          ) : null}
          <div className="crash-acts-min live-log-acts">
            {profile ? (
              <button className="btn md ghost" data-track="live_log_share" onClick={share}>
                <Icon id="i-link" /> {t('Поделиться логом')}
              </button>
            ) : null}
            <label className="btn md ghost">
              <input
                type="checkbox"
                checked={always}
                onChange={(e) => {
                  setAlways(e.target.checked)
                  writePref(PREF, e.target.checked ? '1' : '0')
                }}
              />{' '}
              {t('Открывать при каждом запуске')}
            </label>
            <button className="btn md ghost" onClick={close}>
              {t('Закрыть')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
