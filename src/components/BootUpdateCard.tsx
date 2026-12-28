import { useUpdate } from '../state/update'
import { t, useT } from '../i18n'
import { Overlay } from './v8/Overlay'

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

export default function BootUpdateCard() {
  const t = useT()
  const phase = useUpdate((s) => s.bootPhase)
  const pct = useUpdate((s) => s.bootPct)
  const version = useUpdate((s) => s.version)
  if (phase === 'idle' || phase === 'checking') return null

  const skip = () => void import('../lib/updater').then((m) => m.skipBootUpdate())
  const canSkip = phase === 'downloading'
  return (
    <Overlay center size={380} z={10000} closable={canSkip} label={TITLES[phase]} onClose={skip}>
      <div className="boot-upd-card">
        <img src="/millida-logo.svg" alt="" width={44} height={44} />
        <h2 className="boot-upd-title">{TITLES[phase]}</h2>
        <div className="boot-upd-sub">{version ? t('Версия {version}', { version }) : 'Millida Launcher'}</div>
        <div className="boot-upd-bar" role="progressbar" aria-valuenow={pct || undefined}>
          <span className={'boot-upd-fill' + (phase === 'installing' || !pct ? ' pulse' : '')} style={pct ? { width: pct + '%' } : undefined} />
        </div>
        {/* «Это займёт несколько секунд» снято: обещание без замера (аудит 22.09.2026). */}
        {phase === 'installing' ? <div className="boot-upd-note">{t('Лаунчер перезапустится сам')}</div> : null}
        {canSkip ? (
          <button type="button" className="btn sm secondary" onClick={skip}>
            {t('Продолжить без обновления')}
          </button>
        ) : null}
      </div>
    </Overlay>
  )
}
