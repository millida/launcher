import { ModalX } from './ModalX'
import { useEffect, useState } from 'react'
import { useConfirm } from '../state/confirm'
import { backdropClose } from '../lib/dismiss'
import { useT } from '../i18n'

export function ConfirmModal() {
  const t = useT()
  const { open, title, message, confirmLabel, cancelLabel, danger, rememberKey, rememberLabel, typeToConfirm, altLabel, close } =
    useConfirm()
  const [remember, setRemember] = useState(false)
  const [typed, setTyped] = useState('')
  const armed = !typeToConfirm || typed.trim().toLowerCase() === typeToConfirm.toLowerCase()

  useEffect(() => {
    if (open) {
      setRemember(false)
      setTyped('')
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close('dismiss')
      if (e.key === 'Enter' && armed) close('yes', remember)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, close, remember, armed])

  if (!open) return null
  // Above every window a confirm can be opened from: ordinary modals sit at 400,
  // the room member list at 960 — under it the question about leaving the group
  // or kicking someone was invisible while the launcher waited for an answer.
  return (
    <div
      className="modal-bg open vis"
      style={{ zIndex: 980 }}
      {...backdropClose(() => close('dismiss'))}
    >
      <div className="modal mw-xs">
        <ModalX onClick={() => close('dismiss')} />
        <h3>{title}</h3>
        <div className="sub" style={{ marginTop: '6px' }}>
          {message}
        </div>
        {typeToConfirm ? (
          <input
            className="input confirm-type"
            autoFocus
            spellCheck={false}
            autoComplete="off"
            placeholder={typeToConfirm}
            aria-label={t('Введи «{text}», чтобы подтвердить', { text: typeToConfirm ?? '' })}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            style={{ width: '100%', marginTop: '16px' }}
          />
        ) : null}
        {rememberKey ? (
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '9px',
              marginTop: '18px',
              cursor: 'pointer',
              fontSize: '13px',
              color: 'var(--m-fg-muted)',
            }}
            onClick={(e) => {
              e.preventDefault()
              setRemember(!remember)
            }}
          >
            <span className={'chk' + (remember ? ' on' : '')}></span>
            {rememberLabel}
          </label>
        ) : null}
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '10px', marginTop: '22px' }}>
          <button className="btn md secondary" onClick={() => close('no')}>
            {cancelLabel}
          </button>
          {altLabel ? (
            <button className="btn md secondary" onClick={() => close('alt')}>
              {altLabel}
            </button>
          ) : null}
          <button
            className={'btn md ' + (danger ? 'danger' : 'primary')}
            data-nosound
            disabled={!armed}
            onClick={() => armed && close('yes', remember)}
            autoFocus={!typeToConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
