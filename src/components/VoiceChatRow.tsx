import { useEffect, useRef, useState } from 'react'
import { listContent, toggleContent } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { voiceState } from '../lib/voiceMods'
import { showToast } from '../state/ui'
import { tx, useT } from '../i18n'

/** Переключатель голосового чата сборки: выключает и возвращает его моды. Нет модов голоса — строки нет. */
export function VoiceChatRow({ profile, revision, running }: { profile: string; revision?: number; running?: boolean }) {
  const t = useT()
  const [state, setState] = useState<{ files: string[]; on: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const seq = useRef(0)

  useEffect(() => {
    if (!hasTauri()) return
    const my = ++seq.current
    listContent(profile, 'mod')
      .then((m) => {
        if (my === seq.current) setState(voiceState(m))
      })
      .catch(() => {})
  }, [profile, revision])

  if (!state) return null

  const toggle = () => {
    if (busy || running) return
    const next = !state.on
    setBusy(true)
    Promise.all(state.files.map((f) => toggleContent(profile, 'mod', f, next)))
      .then(() => {
        setState({ ...state, on: next })
      })
      .catch((e) => showToast(tx(e), 'error'))
      .finally(() => setBusy(false))
  }

  return (
    <div className="set-row" id="bsVoiceChat">
      <span className="lab">{t('Голосовой чат')}</span>
      <span
        className={'tgl' + (state.on ? ' on' : '') + (busy ? ' busy' : '')}
        data-voicechat={state.on ? 'on' : 'off'}
        role="switch"
        aria-checked={state.on}
        aria-disabled={running || undefined}
        aria-label={t('Голосовой чат')}
        onClick={toggle}
      ></span>
    </div>
  )
}
