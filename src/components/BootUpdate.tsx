import { useUpdate } from '../state/update'
import { t, useT } from '../i18n'

const TITLES: Record<string, string> = {
  get checking() {
    return t('Проверяем обновления…')
  },
  get downloading() {
    return t('Скачиваем обновление')
  },
  get installing() {
    return t('Устанавливаем обновление')
  },
}

export function BootUpdate() {
  const t = useT()
  const phase = useUpdate((s) => s.bootPhase)
  const pct = useUpdate((s) => s.bootPct)
  const version = useUpdate((s) => s.version)
  if (phase === 'idle' || phase === 'checking') return null

  return (
    <div className="boot-upd">
      <div className="boot-upd-card">
        <img src="/millida-logo.svg" alt="" width={44} height={44} />
        <div className="boot-upd-title">{TITLES[phase]}</div>
        <div className="boot-upd-sub">{version ? t('Версия {version}', { version }) : 'Millida Launcher'}</div>
        <div className="boot-upd-bar">
          <span
            className={'boot-upd-fill' + (phase === 'installing' || !pct ? ' pulse' : '')}
            style={pct ? { width: pct + '%' } : undefined}
          />
        </div>
        {/* «Это займёт несколько секунд» снято: обещание без замера (аудит 22.09.2026). */}
        {phase === 'installing' ? <div className="boot-upd-note">{t('Лаунчер перезапустится сам')}</div> : null}
        {phase === 'downloading' ? (
          <button type="button" className="btn sm ghost" onClick={() => void import('../lib/updater').then((m) => m.skipBootUpdate())}>
            {t('Продолжить без обновления')}
          </button>
        ) : null}
      </div>
    </div>
  )
}
