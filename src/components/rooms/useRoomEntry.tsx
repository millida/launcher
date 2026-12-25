import { useRef, useState, type ReactNode } from 'react'
import { Icon } from '../Icon'
import { Overlay } from '../v8/Overlay'
import { api } from '../../lib/api'
import { playRoom } from '../../lib/roomJoin'
import { cleanName, roomErrorCode, roomFull, roomRisky, type Room } from '../../lib/rooms'
import { useRoomQueue } from '../../state/roomQueue'
import { showToast } from '../../state/ui'
import { useT } from '../../i18n'
import './rooms-stage.css'

/** «Больше не спрашивать для этой комнаты» и скрытые жалобой — на этом компьютере. */
const TRUST_KEY = 'm-rooms-trust'
const HIDDEN_KEY = 'm-rooms-hidden'
export const JOINED_KEY = 'm-rooms-joined'
const readSet = (key: string): Set<string> => {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '[]')
    return new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(-200) : [])
  } catch {
    return new Set()
  }
}
const addToSet = (key: string, id: string) => {
  const s = readSet(key)
  s.add(id)
  try {
    localStorage.setItem(key, JSON.stringify([...s].slice(-200)))
  } catch {}
}
export const hiddenRooms = () => readSet(HIDDEN_KEY)

const mb = (bytes: number) => Math.max(1, Math.round(bytes / 1048576))

type Sheet = { kind: 'join' | 'report'; room: Room } | { kind: 'code'; room?: Room }

/**
 * Вход в комнату: сразу, по коду, в очередь или через вопрос о непроверенных модах. Окна рисует сам (`sheets`).
 * `onGo` закрывает то, откуда вошли: вопросы запуска и ход загрузки не должны прятаться под ним.
 */
export function useRoomEntry(onGo: () => void, onHidden?: () => void): { enter: (r: Room) => void; askCode: (room?: Room) => void; askReport: (r: Room) => void; busy: string; sheets: ReactNode } {
  const t = useT()
  const queue = useRoomQueue()
  const [busy, setBusy] = useState('')
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [code, setCode] = useState('')
  const [codeErr, setCodeErr] = useState('')
  const [trust, setTrust] = useState(false)
  const flying = useRef(false)

  const go = (r: Room, address = r.address) => {
    if (flying.current || !address) return
    flying.current = true
    if (r.source === 'hosting') {
      try {
        localStorage.setItem(JOINED_KEY, JSON.stringify({ at: Date.now(), id: r.id }))
      } catch {}
    }
    void playRoom(r, () => {}, address)
    setSheet(null)
    onGo()
  }

  const askCode = (room?: Room) => {
    setCodeErr('')
    setSheet({ kind: 'code', room })
  }

  const enter = (r: Room) => {
    if (busy) return
    if (r.private) return askCode(r)
    if (roomFull(r)) {
      setBusy(r.id)
      queue
        .join(r)
        .then(() => showToast(t('Ждёшь место в «{name}» — зайдём сами', { name: r.name })))
        .catch(() => showToast(t('Очередь не открылась'), 'error'))
        .finally(() => setBusy(''))
      return
    }
    if (!roomRisky(r) || readSet(TRUST_KEY).has(r.id)) return go(r)
    setTrust(false)
    setSheet({ kind: 'join', room: r })
  }

  const joinByCode = async () => {
    const c = code.trim()
    if (busy || !/^[A-Za-z0-9]{4,12}$/.test(c)) return
    setBusy('code')
    setCodeErr('')
    try {
      const res = await api<{ address?: string; roomId?: string }>('/rooms/join', { method: 'POST', body: JSON.stringify({ code: c }) })
      if (!res?.address) return setCodeErr(t('Нет комнаты с таким кодом'))
      const known = sheet?.kind === 'code' && sheet.room?.id === res.roomId ? sheet.room : null
      go(known ?? ({ id: res.roomId || c, name: t('Комната {code}', { code: c.toUpperCase() }), source: 'hosting' } as Room), res.address)
    } catch (e) {
      const why = roomErrorCode(e)
      if (why === 'ROOM_BANNED') setCodeErr(t('Ты забанен в этой комнате'))
      else if (why === 'ROOM_QUEUE_FULL' || why === 'ROOM_FULL') setCodeErr(t('Комната полная — попробуй позже'))
      else setCodeErr(t('Нет комнаты с таким кодом'))
    } finally {
      setBusy('')
    }
  }

  const report = async (r: Room, reason: string) => {
    setBusy('report')
    try {
      await api('/rooms/' + encodeURIComponent(r.id) + '/report', { method: 'POST', body: JSON.stringify({ reason }) })
    } catch {}
    addToSet(HIDDEN_KEY, r.id)
    setSheet(null)
    setBusy('')
    onHidden?.()
    showToast(t('Жалоба отправлена, комнату скрыли'))
  }

  const close = () => setSheet(null)
  let sheets: ReactNode = null
  if (sheet?.kind === 'code')
    sheets = (
      <Overlay center size={440} title={t('Код комнаты')} onClose={close} onSubmit={() => void joinByCode()}>
        <div className={'input rcode' + (codeErr ? ' bad' : '')}>
          <input
            autoFocus
            value={code}
            maxLength={12}
            onChange={(e) => {
              setCode(e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 12).toUpperCase())
              setCodeErr('')
            }}
            placeholder="ABCD12"
            aria-label={t('Код комнаты')}
            aria-invalid={!!codeErr}
          />
        </div>
        {codeErr ? (
          <p className="rcode-err" role="alert">
            {codeErr}
          </p>
        ) : null}
        <div className="v8-dlg-btns">
          <button type="button" className="btn md primary" data-track="rooms_code" disabled={busy === 'code' || code.length < 4} onClick={() => void joinByCode()}>
            <Icon id="i-play" /> {t('Зайти')}
          </button>
        </div>
      </Overlay>
    )
  else if (sheet?.kind === 'report')
    sheets = (
      <Overlay center size={440} title={t('Что не так с «{name}»?', { name: cleanName(sheet.room.name) })} onClose={close}>
        <div className="rrep">
          {(
            [
              ['name', t('Мат в названии')],
              ['cheats', t('Читы или вред')],
              ['scam', t('Обман')],
              ['other', t('Другое')],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" className="btn md secondary" disabled={!!busy} onClick={() => void report(sheet.room, k)}>
              {label}
            </button>
          ))}
        </div>
      </Overlay>
    )
  else if (sheet) {
    const r = sheet.room
    sheets = (
      <Overlay center size={480} title={t('Сборка от игрока. Моды не проверены Millida и могут содержать вредное. Войти?')} onClose={close}>
        <p className="v8-dlg-line">{t('Непроверенных модов: {n}', { n: r.unknownMods })}</p>
        <label className="v8-dlg-chk">
          <input type="checkbox" checked={trust} onChange={(e) => setTrust(e.target.checked)} />
          <span>{t('Больше не спрашивать для этой комнаты')}</span>
        </label>
        <div className="v8-dlg-btns">
          <button type="button" className="btn md secondary" data-autofocus onClick={close}>
            {t('Отмена')}
          </button>
          <button
            type="button"
            className="btn md primary"
            data-track="rooms_sheet_join"
            onClick={() => {
              if (trust) addToSet(TRUST_KEY, r.id)
              go(r)
            }}
          >
            <Icon id={r.packSize ? 'i-download' : 'i-play'} /> {r.packSize ? t('Скачать {mb} МБ и войти', { mb: mb(r.packSize) }) : t('Зайти')}
          </button>
        </div>
      </Overlay>
    )
  }
  return { enter, askCode, askReport: (room) => setSheet({ kind: 'report', room }), busy, sheets }
}
