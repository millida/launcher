import { useEffect, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { applyOutput } from '../../lib/audioDevices'
import { dropSound, takeSound } from '../../lib/chatSound'
import { CIRCLE_MAX_MS, type CircleRecorder } from '../../lib/circle'
import { isOwnMediaUrl } from '../../lib/ownMedia'
import { fmtVoiceTime } from '../../lib/voice'
import type { ChatAttachment } from '../../state/friends'
import { useT } from '../../i18n'

const R = 48.5
const LEN = 2 * Math.PI * R

/** Кольцо вокруг кружка: сколько записано или прослушано. */
function Ring({ part }: { part: number }) {
  return (
    <svg className="tg-ring" viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r={R} strokeDasharray={LEN} strokeDashoffset={LEN * (1 - Math.min(1, Math.max(0, part)))} />
    </svg>
  )
}

/** Кружок в ленте: стоит первый кадр, нажатие играет со звуком, второе — пауза. */
export function CircleMessage({ att }: { att: ChatAttachment }) {
  const t = useT()
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [at, setAt] = useState(0)
  const [failed, setFailed] = useState(!isOwnMediaUrl(att.url))
  const total = att.durationMs || 0
  useEffect(() => {
    const el = video.current
    return () => void (el && dropSound(el))
  }, [])
  if (failed) return <span className="msg-gone">{t('Видеосообщение')}</span>
  const toggle = () => {
    const el = video.current
    if (!el) return
    if (playing) return el.pause()
    takeSound(el)
    void applyOutput(el)
      .then(() => el.play())
      .catch(() => setPlaying(false))
  }
  return (
    <button className={'msg-circle' + (playing ? ' on' : '')} aria-label={playing ? t('Пауза') : t('Смотреть')} data-track="circle_play" onClick={toggle}>
      <video
        ref={video}
        // Метка времени в адресе — чтобы до нажатия стоял первый кадр, а не чёрный круг.
        src={att.url + '#t=0.01'}
        preload="metadata"
        playsInline
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => (setPlaying(false), setAt(0))}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime * 1000)}
        onError={() => setFailed(true)}
      />
      {playing || at > 50 ? <Ring part={total ? at / total : 0} /> : null}
      {playing ? null : <Icon id="i-play" flat className="msg-circle-play" />}
      <span className="msg-circle-t">{fmtVoiceTime(playing ? Math.max(0, total - at) : total)}</span>
    </button>
  )
}

/** Запись кружка поверх ленты: видно себя, кольцо — сколько осталось до минуты. */
export function CircleRecording({ rec, onCancel, onSend }: { rec: CircleRecorder; onCancel: () => void; onSend: () => void }) {
  const t = useT()
  const [ms, setMs] = useState(0)
  const done = useRef({ onCancel, onSend })
  done.current = { onCancel, onSend }
  useEffect(() => {
    let sent = false
    const id = window.setInterval(() => {
      const now = performance.now() - rec.startedAt
      setMs(Math.min(CIRCLE_MAX_MS, now))
      if (now >= CIRCLE_MAX_MS && !sent) {
        sent = true
        done.current.onSend()
      }
    }, 200)
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Enter') return
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') done.current.onCancel()
      else done.current.onSend()
    }
    document.addEventListener('keydown', key, true)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('keydown', key, true)
    }
  }, [rec])
  return (
    <div className="tg-circle-rec">
      <div className="tg-circle-view">
        <video
          ref={(el) => {
            if (el && el.srcObject !== rec.stream) el.srcObject = rec.stream
          }}
          autoPlay
          muted
          playsInline
        />
        <Ring part={ms / CIRCLE_MAX_MS} />
      </div>
      <div className="tg-circle-bar">
        <button className="tg-ic" aria-label={t('Отменить')} data-track="circle_cancel" onClick={onCancel}>
          <Icon id="i-trash" flat />
        </button>
        <span>
          <i className="chat-rec-dot" />
          {fmtVoiceTime(ms)}
        </span>
        <button className="tg-ic send" aria-label={t('Отправить')} data-track="circle_send" onClick={onSend}>
          <Icon id="i-send" flat />
        </button>
      </div>
    </div>
  )
}
