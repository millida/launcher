import { useEffect, useRef, useState } from 'react'
import { listContent, toggleContent } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { voiceState } from '../lib/voiceMods'
import { showToast } from '../state/ui'
import { tx, useT } from '../i18n'

export const isSwitchKey = (key: string): boolean => key === ' ' || key === 'Enter'

export function switchVoiceChat(profile: string, files: string[], next: boolean, onUpdated?: () => void): Promise<void> {
  return Promise.all(files.map((f) => toggleContent(profile, 'mod', f, next))).then(() => onUpdated?.())
}

export function VoiceChatSwitch({ on, busy, running, onToggle }: { on: boolean; busy: boolean; running: boolean; onToggle: () => void }) {
  const t = useT()
  const blocked = busy || running
  const toggle = () => {
    if (!blocked) onToggle()
  }
  return (
    <div className="set-row" id="bsVoiceChat">
      <span className="lab">
        {t('Голосовой чат')}
        {running ? <small>{t('Закрой игру, чтобы переключить')}</small> : null}
      </span>
      <span
        className={'tgl' + (on ? ' on' : '') + (blocked ? ' busy' : '')}
        data-voicechat={on ? 'on' : 'off'}
        role="switch"
        tabIndex={0}
        aria-checked={on}
        aria-disabled={running || undefined}
        aria-label={t('Голосовой чат')}
        onClick={toggle}
        onKeyDown={(e) => {
          if (!isSwitchKey(e.key)) return
          e.preventDefault()
          toggle()
        }}
      ></span>
    </div>
  )
}

/** Переключатель голосового чата сборки: выключает и возвращает его моды. Нет модов голоса — строки нет. */
export function VoiceChatRow({
  profile,
  revision,
  running,
  onUpdated,
}: {
  profile: string
  revision?: number
  running?: boolean
  onUpdated?: () => void
}) {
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
    switchVoiceChat(profile, state.files, next, onUpdated)
      .then(() => {
        setState({ ...state, on: next })
      })
      .catch((e) => showToast(tx(e), 'error'))
      .finally(() => setBusy(false))
  }

  return <VoiceChatSwitch on={state.on} busy={busy} running={!!running} onToggle={toggle} />
}
