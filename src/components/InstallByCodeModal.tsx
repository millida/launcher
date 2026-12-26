import { ModalX } from './ModalX'
import { useEffect, useState } from 'react'
import { Icon } from './Icon'
import { fmtSize } from '../lib/format'
import { hasTauri } from '../ipc/tauri'
import { backdropClose } from '../lib/dismiss'
import { showToast } from '../state/ui'
import { useProfiles } from '../state/profiles'
import { installSharedPack, packPreview, type PackPreview } from '../ipc/commands'
import { apiErrorText } from '../lib/apiError'
import { OwnJarsConsent, approvedOwnJars, needsOwnJarsConsent } from './OwnJarsConsent'
import { useT } from '../i18n'

/// Сырой ответ сервера («Unexpected token '<'», JSON) игроку не показываем:
/// сам текст уходит в консоль, на экране — короткая фраза.
function humanError(e: unknown, fallback: string): string {
  console.error('pack code', e)
  const t = apiErrorText(e, fallback)
  return /unexpected token|json|doctype|<html/i.test(t) ? fallback : t
}

interface Props {
  onClose: () => void
  initialCode?: string
}

/// Installing a build somebody shared. The preview step is deliberate: a code
/// from a chat should say what it will install before it installs it.
export function InstallByCodeModal({ onClose, initialCode = '' }: Props) {
  const t = useT()
  const [code, setCode] = useState(initialCode)
  const [preview, setPreview] = useState<PackPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [trusted, setTrusted] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const look = (value: string) => {
    if (!hasTauri()) return
    setBusy(true)
    setError('')
    setTrusted(false)
    packPreview(value)
      .then(setPreview)
      .catch((e) => setError(humanError(e, t('Код не найден'))))
      .finally(() => setBusy(false))
  }

  useEffect(() => {
    if (initialCode) look(initialCode)
    // Only the code handed in by a deep link opens the preview by itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCode])

  const install = () => {
    if (!preview) return
    setBusy(true)
    installSharedPack(preview.code, approvedOwnJars(preview, trusted))
      .then((p) => {
        showToast(t('Сборка «{name}» установлена', { name: p.name }), 'ok')
        void useProfiles.getState().refresh()
        onClose()
      })
      .catch((e) => showToast(humanError(e, t('Не получилось поставить сборку')), 'error'))
      .finally(() => setBusy(false))
  }

  return (
    <div className="modal-bg open vis" {...backdropClose(onClose)}>
      <div className="modal mw-sm">
        <ModalX onClick={onClose} />
        <div className="crash-head">
          <span className="crash-ic ok">
            <Icon id="i-download" />
          </span>
          <div>
            <h3>{t('Сборка по коду')}</h3>
            <div className="sub" style={{ marginTop: '2px' }}>
              {t('Код или ссылка от друга')}
            </div>
          </div>
        </div>

        <div className="wm-row">
          <div className="input sm" style={{ flex: 1 }}>
            <input
              autoFocus
              aria-label={t('Код')}
              placeholder="AB23-CD45"
              value={code}
              maxLength={64}
              onChange={(e) => {
                setCode(e.target.value)
                setPreview(null)
                setError('')
              }}
              onKeyDown={(e) => e.key === 'Enter' && look(code)}
            />
          </div>
          <button className="btn sm secondary" disabled={busy || !code.trim()} onClick={() => look(code)}>
            <Icon id="i-search" /> {t('Найти')}
          </button>
        </div>

        {error ? (
          <div className="nb-err">
            <Icon id="i-alert" />
            <span>{error}</span>
            <button className="btn sm secondary" disabled={busy} onClick={() => look(code)}>
              <Icon id="i-restart" /> {t('Повторить')}
            </button>
          </div>
        ) : null}

        {preview ? (
          <div className="pack-preview">
            <b>{preview.name}</b>
            <span className="safety-meta">
              {[
                preview.game,
                preview.loader,
                t('{n} файлов', { n: preview.files }),
                fmtSize(preview.sizeBytes),
                preview.author ? t('от {author}', { author: preview.author }) : '',
                preview.installs ? t('{n} установок', { n: preview.installs }) : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            {preview.summary ? <p className="safety-why">{preview.summary}</p> : null}
            <OwnJarsConsent preview={preview} trusted={trusted} onTrusted={setTrusted} />
          </div>
        ) : null}

        <div style={{ display: 'flex', gap: '10px', marginTop: '18px' }}>
          <button className="btn md primary" style={{ flex: 1 }} disabled={!preview || busy || (needsOwnJarsConsent(preview) && !trusted)} onClick={install}>
            <Icon id="i-download" /> {busy ? t('Ставим…') : t('Установить')}
          </button>
          <button className="btn md secondary" onClick={onClose}>
            {t('Отмена')}
          </button>
        </div>
      </div>
    </div>
  )
}
