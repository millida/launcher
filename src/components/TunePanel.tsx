import { useCallback, useEffect, useState } from 'react'
import { apiErrorText } from '../lib/apiError'
import { Icon } from './Icon'
import { hasTauri } from '../ipc/tauri'
import { showToast } from '../state/ui'
import { autoTuneGlobal, loadProfileSettings, setAutoTune, tuneProfile, type Tuning } from '../ipc/commands'
import { useT } from '../i18n'

interface Props {
  profile: string
  /// Manual memory from the build slider, in GB; 0 means the tuner decides.
  manualGb: number
}

/// Auto memory and JVM flags, with the reasoning visible. The numbers matter
/// less than the explanation: two gigabytes for 180 mods is the most common
/// cause of a build that crashes on the loading screen, and a player only
/// stops setting it by hand once they see why.
export function TunePanel({ profile, manualGb }: Props) {
  const t = useT()
  const [tuning, setTuning] = useState<Tuning | null>(null)
  const [on, setOn] = useState(true)
  // Off in the launcher settings: wins over the build's own switch.
  const [globalOn, setGlobalOn] = useState(true)
  const [showFlags, setShowFlags] = useState(false)

  const load = useCallback(() => {
    if (!hasTauri()) {
      if (import.meta.env.DEV) void import('../lib/demo').then((d) => setTuning(d.demoTuning()))
      return
    }
    void tuneProfile(profile).then(setTuning).catch(() => {})
    void loadProfileSettings(profile)
      .then((s) => setOn((s as { autoTune?: boolean }).autoTune !== false))
      .catch(() => {})
    void autoTuneGlobal()
      .then(setGlobalOn)
      .catch(() => {})
  }, [profile])

  useEffect(load, [load])

  if (!tuning) return null
  const overridden = manualGb > 0
  const toggleAuto = () => {
    if (!globalOn) return
    const next = !on
    setOn(next)
    setAutoTune(profile, next)
      .then(load)
      .catch((err) => {
        setOn(!next)
        showToast(apiErrorText(err, t('Не сохранилось')), 'error')
      })
  }
  return (
    <div className="set-row" style={{ alignItems: 'flex-start' }}>
      <span className="lab">
        {t('Авто-подбор памяти')}
        <small>
          {overridden
            ? t('Вручную {manual} ГБ · авто дал бы {auto} ГБ', { manual: manualGb, auto: Math.round(tuning.ramMb / 1024) })
            : !globalOn
              ? t('Выключен в настройках лаунчера — половина ОЗУ')
              : on
                ? t('{n} ГБ памяти', { n: Math.round(tuning.ramMb / 1024) })
                : t('Выключен — половина ОЗУ')}
        </small>
      </span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '320px' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span
            className={'tgl' + (on && globalOn ? ' on' : '')}
            role="switch"
            aria-checked={on && globalOn}
            aria-disabled={!globalOn}
            aria-label={t('Авто-подбор памяти')}
            tabIndex={0}
            style={globalOn ? undefined : { opacity: 0.5, pointerEvents: 'none' }}
            onClick={toggleAuto}
            onKeyDown={(e) => {
              if (e.key === ' ' || e.key === 'Enter') {
                e.preventDefault()
                toggleAuto()
              }
            }}
          ></span>
        </span>
        <ul className="tune-why">
          {tuning.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        <button className="crash-toggle" onClick={() => setShowFlags((v) => !v)}>
          <Icon id={showFlags ? 'i-chev-d' : 'i-chev-r'} /> {showFlags ? t('Скрыть флаги') : t('Флаги JVM')}
        </button>
        {showFlags ? <pre className="host-console crash-tail">{tuning.flags.join('\n')}</pre> : null}
      </div>
    </div>
  )
}
