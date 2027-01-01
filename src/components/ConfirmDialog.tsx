import { Overlay } from './v8/Overlay'
import { useEffect, useState } from 'react'
import { useConfirm } from '../state/confirm'
import { useT } from '../i18n'

export default function ConfirmDialog() {
  const t = useT()
  const { open, title, message, confirmLabel, cancelLabel, danger, rememberKey, rememberLabel, typeToConfirm, altLabel, steps, notice, close } =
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

  if (!open) return null
  // Above every window a confirm can be opened from (modals 400, Overlay 950, member list 960, checkout window hpp-bg 1000).
  return (
    <Overlay center size={440} z={1010} backdrop label={title} title={title} onClose={() => close('dismiss')} onSubmit={() => armed && close('yes', remember)}>
      {message ? <div className="v8-dlg-line">{message}</div> : null}
      {steps.length ? (
        <ol className="v8-dlg-steps">
          {steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      ) : null}
      {typeToConfirm ? (
        <input
          className="input confirm-type"
          spellCheck={false}
          autoComplete="off"
          placeholder={typeToConfirm}
          aria-label={t('Введи «{text}», чтобы подтвердить', { text: typeToConfirm ?? '' })}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
      ) : null}
      {rememberKey ? (
        <label
          className="v8-dlg-chk"
          onClick={(e) => {
            e.preventDefault()
            setRemember(!remember)
          }}
        >
          <span className={'chk' + (remember ? ' on' : '')}></span>
          {rememberLabel}
        </label>
      ) : null}
      <div className="v8-dlg-btns">
        {notice ? null : (
          <button className="btn md secondary" onClick={() => close('no')}>
            {cancelLabel}
          </button>
        )}
        {altLabel ? (
          <button className="btn md secondary" onClick={() => close('alt')}>
            {altLabel}
          </button>
        ) : null}
        <button className={'btn md ' + (danger ? 'danger' : 'primary')} data-nosound data-enter disabled={!armed} onClick={() => armed && close('yes', remember)} data-autofocus={typeToConfirm ? undefined : ''}>
          {confirmLabel}
        </button>
      </div>
    </Overlay>
  )
}
