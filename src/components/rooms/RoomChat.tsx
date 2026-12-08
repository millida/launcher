import { useEffect, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { Head } from '../Head'
import { api } from '../../lib/api'
import { hasTauri } from '../../ipc/tauri'
import { cleanName, roomErrorCode, type Room } from '../../lib/rooms'
import { joinPartyVoice, leaveRoomVoice, setPeerVolume, toggleDeafen, toggleMute, useCall } from '../../state/call'
import { tierNick } from '../top/TierBoard'
import { showToast } from '../../state/ui'
import { useT } from '../../i18n'

/** Сообщение чата комнаты: из лаунчера или из игры (`GET /v2/rooms/:id/chat?after=`). */
interface Msg {
  id: string
  from: string
  source: 'launcher' | 'game'
  text: string
  at: number
}

const POLL_MS = 2000

const parse = (raw: unknown): Msg[] =>
  (Array.isArray((raw as { messages?: unknown })?.messages) ? (raw as { messages: unknown[] }).messages : [])
    .map((x) => (x || {}) as Record<string, unknown>)
    .filter((o) => typeof o.text === 'string' && o.text)
    .map((o) => ({
      id: String(o.id ?? ''),
      from: String(o.nick ?? ''),
      source: (o.from === 'game' ? 'game' : 'launcher') as Msg['source'],
      text: String(o.text).slice(0, 256),
      at: Number(o.at) || Date.now(),
    }))

/** Цвета ников — как цвета чата Minecraft. */
const MC_COLORS = ['#55ff55', '#55ffff', '#ffaa00', '#ff5555', '#ff77ff', '#ffff55', '#8c8cff', '#ffffff']
const nickColor = (nick: string) => {
  let h = 0
  for (const ch of nick) h = (h * 31 + ch.charCodeAt(0)) % 997
  return MC_COLORS[h % MC_COLORS.length]
}

const idNum = (id: string) => Number(id.replace(/\D/g, '')) || 0

interface Seat {
  key: string
  nick: string
  speaking: boolean
  muted: boolean
  deaf: boolean
  me: boolean
}

/** В браузере голоса нет — показываем, как выглядит звонок: говорящие по очереди, один заглушён. */
function useDemoSeats(on: boolean): Seat[] {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!on) return
    const id = setInterval(() => setTick((n) => n + 1), 1400)
    return () => clearInterval(id)
  }, [on])
  return ['Grom228', 'Kirpich', 'Nastya_Lis', 'Steve_2011'].map((nick, i) => ({ key: nick, nick, speaking: tick % 4 === i, muted: i === 3, deaf: false, me: false }))
}

/** Звонок как в Discord: участники списком, по клику громкость и «Заглушить для себя»; снизу микрофон, звук, выход. */
function Call({ room }: { room: Room }) {
  const t = useT()
  const path = 'room:' + room.id
  const status = useCall((s) => s.status)
  const roomId = useCall((s) => s.roomId)
  const parts = useCall((s) => s.parts)
  const muted = useCall((s) => s.muted)
  const deafened = useCall((s) => s.deafened)
  const peerVolume = useCall((s) => s.peerVolume)
  const iSpeak = useCall((s) => s.speaking)
  const real = hasTauri()
  const [demoOn, setDemoOn] = useState(false)
  const [demoMute, setDemoMute] = useState(false)
  const [demoDeaf, setDemoDeaf] = useState(false)
  const [demoVol, setDemoVol] = useState<Record<string, number>>({})
  const [open, setOpen] = useState('')
  const demo = useDemoSeats(!real && demoOn)
  const inCall = real ? roomId === path && status !== 'idle' : demoOn
  const me = tierNick() || t('Ты')
  const mute = real ? muted : demoMute
  const deaf = real ? deafened : demoDeaf
  const seats: Seat[] = real
    ? [{ key: 'me', nick: me, speaking: iSpeak && !muted, muted, deaf: deafened, me: true }, ...parts.map((p) => ({ key: p.userId, nick: p.nick, speaking: !!p.speaking, muted: !!p.muted, deaf: false, me: false }))]
    : [{ key: 'me', nick: me, speaking: false, muted: demoMute, deaf: demoDeaf, me: true }, ...demo]
  const vol = (s: Seat) => (real ? peerVolume?.[s.key] ?? 100 : demoVol[s.key] ?? 100)
  const setVol = (s: Seat, v: number) => (real ? setPeerVolume(s.key, v) : setDemoVol((m) => ({ ...m, [s.key]: v })))
  if (!inCall)
    return (
      <div className="rc-call idle">
        <button className="btn primary" data-track="room_call_join" onClick={() => (real ? void joinPartyVoice(path, true) : setDemoOn(true))}>
          <Icon id="i-headset" />
          {t('Звонок')}
        </button>
      </div>
    )
  return (
    <div className="rc-call">
      <div className="rc-parts">
        {seats.map((s) => (
          <div key={s.key} className="rc-partwrap">
            <button className={'rc-part' + (s.speaking ? ' speaking' : '')} onClick={() => !s.me && setOpen(open === s.key ? '' : s.key)} aria-expanded={open === s.key}>
              <Head nick={s.nick} size={32} />
              <b>{s.nick}</b>
              {vol(s) === 0 && !s.me ? <Icon id="i-headset" className="icon rc-mic off" /> : null}
              <Icon id={s.muted || s.deaf ? 'i-mic-off' : 'i-mic'} className={'icon rc-mic' + (s.muted || s.deaf ? ' off' : '')} />
            </button>
            {open === s.key && !s.me ? (
              <div className="rc-tune">
                <input type="range" min={0} max={200} step={5} value={vol(s)} aria-label={t('Громкость')} onChange={(e) => setVol(s, Number(e.target.value))} />
                <b>{vol(s)}%</b>
                <button className="btn secondary" onClick={() => setVol(s, vol(s) === 0 ? 100 : 0)}>
                  {vol(s) === 0 ? t('Вернуть звук') : t('Заглушить для себя')}
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <div className="rc-dock">
        <button className={'rc-dbtn' + (mute ? ' off' : '')} aria-pressed={!mute} aria-label={mute ? t('Включить микрофон') : t('Выключить микрофон')} data-track="room_call_mic" onClick={real ? toggleMute : () => setDemoMute((v) => !v)}>
          <Icon id={mute ? 'i-mic-off' : 'i-mic'} />
          {t('Микрофон')}
        </button>
        <button className={'rc-dbtn' + (deaf ? ' off' : '')} aria-pressed={!deaf} aria-label={deaf ? t('Включить звук') : t('Заглушить всех')} data-track="room_call_deaf" onClick={real ? toggleDeafen : () => setDemoDeaf((v) => !v)}>
          <Icon id="i-headset" />
          {t('Звук')}
        </button>
        <button className="rc-dbtn leave" data-track="room_call_leave" onClick={() => (real ? void leaveRoomVoice() : setDemoOn(false))}>
          <Icon id="i-phone" />
          {t('Выйти')}
        </button>
      </div>
    </div>
  )
}

/**
 * Чат комнаты до захода на сервер: то, что пишут в игре, видно здесь, и наоборот (служба шлёт tellraw через консоль хостинга).
 * Раз в 2 секунды читаем `?after=`; рядом — групповой звонок.
 */
export function RoomChat({ room, close }: { room: Room; close: () => void }) {
  const t = useT()
  const base = '/rooms/' + encodeURIComponent(room.id) + '/chat'
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [failed, setFailed] = useState(false)
  const last = useRef(0)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    const pull = () =>
      api<unknown>(base + '?after=' + last.current)
        .then((r) => {
          if (!live) return
          setFailed(false)
          const fresh = parse(r).filter((m) => idNum(m.id) > last.current)
          if (!fresh.length) return
          last.current = Math.max(last.current, ...fresh.map((m) => idNum(m.id)))
          setMsgs((l) => [...l, ...fresh].slice(-200))
        })
        .catch(() => live && setFailed(true))
    void pull()
    const id = setInterval(pull, POLL_MS)
    return () => {
      live = false
      clearInterval(id)
    }
  }, [base])

  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight })
  }, [msgs.length])

  const send = async () => {
    const v = text.trim()
    if (!v) return
    setText('')
    try {
      await api(base, { method: 'POST', body: JSON.stringify({ text: v }) })
    } catch (e) {
      const why = roomErrorCode(e) || String((e as { code?: unknown })?.code || '')
      if (why === 'CHAT_RATE') showToast(t('Не так быстро'))
      else if (why === 'CHAT_PROFANITY') showToast(t('Так нельзя писать'), 'error')
      else if (why !== 'CHAT_EMPTY') setFailed(true)
    }
  }

  const hours = room.sessionStartedAt ? Math.max(0, Math.floor((Date.now() - room.sessionStartedAt) / 60_000)) : 0
  const played = hours >= 60 ? t('{h} ч {m} мин', { h: Math.floor(hours / 60), m: hours % 60 }) : hours > 0 ? t('{n} мин', { n: hours }) : ''

  return (
    <div className="rooms-sheet-back" onPointerDown={close}>
      <div className="rooms-sheet rc-win" role="dialog" aria-modal="true" aria-label={t('Чат комнаты')} onPointerDown={(e) => e.stopPropagation()}>
        <div className="rc-head">
          <b className="rooms-sheet-h">{cleanName(room.name)}</b>
          {played ? <span className="rc-played">{t('Играют {time}', { time: played })}</span> : null}
          <button className="pim-x" aria-label={t('Закрыть')} onClick={close}>
            <Icon id="i-x" />
          </button>
        </div>
        <Call room={room} />
        <div className="rc-list" ref={box} aria-live="polite">
          {msgs.map((m) => (
            <div key={m.id} className="rc-line">
              <b style={{ color: nickColor(m.from) }}>{'<' + m.from + '>'}</b> <span>{m.text}</span>
              {m.source === 'game' ? <Icon id="i-server" className="icon rc-game" /> : null}
            </div>
          ))}
          {failed && !msgs.length ? <div className="rc-empty">{t('Чат не открылся')}</div> : null}
        </div>
        <form
          className="rc-form"
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <input value={text} maxLength={256} onChange={(e) => setText(e.target.value)} placeholder={t('Сообщение')} aria-label={t('Сообщение')} />
          <button className="btn primary" disabled={!text.trim()} aria-label={t('Отправить')}>
            <Icon id="i-send" />
          </button>
        </form>
      </div>
    </div>
  )
}
