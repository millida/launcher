import { roomModeIcon } from '../playhub/roomModeIcon'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { api } from '../../lib/api'
import { hasTauri } from '../../ipc/tauri'
import { pingServer } from '../../ipc/commands'
import { playRoom, releaseSeat } from '../../lib/roomJoin'
import { Head } from '../Head'
import { useFriends } from '../../state/friends'
import { RoomChat } from './RoomChat'
import { RoomSelect } from './RoomSelect'
import { cleanName, roomErrorCode, roomFull, roomMatches, roomRisky, type Room } from '../../lib/rooms'
import { hostPlanFacts, type HostPlanLite } from '../hosting/HostRoads'
import { hostingPlanPrice } from '../../lib/useMoney'
import { useRoomQueue } from '../../state/roomQueue'
import { showToast } from '../../state/ui'
import { useLocale, useT } from '../../i18n'

type Mode = 'all' | 'vanilla' | 'mods' | 'minigame'

/** Языки в фильтре: свой первым, дальше основные; флаг — полосы, без эмодзи. */
const LANGS: Record<string, { label: string; flag: string[]; vertical?: boolean }> = {
  ru: { label: 'RU', flag: ['#fff', '#1c57a5', '#d52b1e'] },
  en: { label: 'EN', flag: ['#bf0a30', '#fff', '#002868'] },
  uk: { label: 'UA', flag: ['#0057b7', '#ffd700'] },
  kk: { label: 'KZ', flag: ['#00afca'] },
  be: { label: 'BY', flag: ['#c8313e', '#c8313e', '#4aa657'] },
  de: { label: 'DE', flag: ['#000', '#dd0000', '#ffce00'] },
  pl: { label: 'PL', flag: ['#fff', '#dc143c'] },
  es: { label: 'ES', flag: ['#aa151b', '#f1bf00', '#aa151b'] },
  pt: { label: 'PT', flag: ['#009c3b', '#ffdf00', '#009c3b'] },
  tr: { label: 'TR', flag: ['#e30a17'] },
  fr: { label: 'FR', flag: ['#0055a4', '#fff', '#ef4135'], vertical: true },
}
const baseLang = (l: string) => l.toLowerCase().split('-')[0] || 'ru'

/** «Больше не спрашивать для этой комнаты» и скрытые жалобой — на этом компьютере. */
const TRUST_KEY = 'm-rooms-trust'
const HIDDEN_KEY = 'm-rooms-hidden'
const JOINED_KEY = 'm-rooms-joined'
const NUDGE_KEY = 'm-rooms-nudged'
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

const mb = (bytes: number) => Math.max(1, Math.round(bytes / 1048576))

export function Flag({ lang, name }: { lang: string; name?: string }) {
  const f = LANGS[baseLang(lang)]
  if (!f) return <span className="rooms-flag-code">{lang.toUpperCase() || '—'}</span>
  return (
    <span className="rooms-flag" aria-label={f.label}>
      <span className={'rooms-flag-pic' + (f.vertical ? ' v' : '')} aria-hidden="true">
        {f.flag.map((c, i) => (
          <i key={i} style={{ backgroundColor: c }} />
        ))}
      </span>
      {name || f.label}
    </span>
  )
}

/** Пинг — только значок из столбиков и только при слабой связи; хорошая связь ничего не рисует. */
/** Иконка режима по умолчанию, когда у сервера нет своей: пиксельный набор из mode-art. */
function DefaultModeIcon({ r }: { r: Room }) {
  const art = roomModeIcon([r.name, r.pack.name, r.modpack || ''].join(' '), r.mode === 'minigame' ? 'minigame' : r.modded ? 'premium' : r.pack.type === 'vanilla' ? 'version' : 'build')
  if (!art) return <span className="vrow-icon ph" aria-hidden="true"><Icon id="i-server" /></span>
  return (
    <span className="vrow-icon ph is-mode" aria-hidden="true" style={{ backgroundColor: art.color, backgroundImage: 'url(' + art.bg + ')' }}>
      <img src={art.icon} alt="" />
    </span>
  )
}

function Ping({ ms }: { ms: number | null }) {
  const t = useT()
  if (ms === null) return null
  const level = ms < 60 ? 4 : ms < 110 ? 3 : ms < 180 ? 2 : 1
  return (
    <span className={'rooms-ping ' + (ms < 110 ? 'good' : ms < 180 ? 'mid' : 'bad')} role="img" aria-label={ms >= 110 ? t('Слабая связь') : ''}>
      <span className="rooms-ping-bars" aria-hidden="true">
        {[1, 2, 3, 4].map((n) => (
          <i key={n} className={n <= level ? 'on' : ''} />
        ))}
      </span>
    </span>
  )
}

/** Живые данные сервера из пинга ядра: связь, онлайн, слоты и значок. Службе комнат верим, пока она не отдала пустоту. */
interface Live {
  ms: number
  online: number
  max: number
  icon: string
}

/** Пинг комнат в приложении — ядро спрашивает сам сервер; в браузере берём то, что пришло со службы. */
function usePings(rooms: Room[]): Record<string, Live> {
  const [pings, setPings] = useState<Record<string, Live>>({})
  const asked = useRef(new Set<string>())
  useEffect(() => {
    if (!hasTauri()) return
    const todo = rooms.filter((r) => r.address && !asked.current.has(r.address)).slice(0, 24)
    let live = true
    void (async () => {
      for (const r of todo) {
        asked.current.add(r.address)
        const res = await pingServer(r.address).catch(() => null)
        if (!live) return
        if (res && res.ms > 0) setPings((p) => ({ ...p, [r.address]: { ms: Math.round(res.ms), online: res.online, max: res.max, icon: res.favicon || '' } }))
      }
    })()
    return () => {
      live = false
    }
  }, [rooms])
  return pings
}

/** Нижняя строка через 20 минут в чужой комнате: мягко про свою. */
function useNudge(): { show: boolean; price: string | null; hide: () => void } {
  const [show, setShow] = useState(false)
  const [price, setPrice] = useState<string | null>(null)
  useEffect(() => {
    let joined: { at?: number } = {}
    try {
      joined = JSON.parse(localStorage.getItem(JOINED_KEY) || '{}')
    } catch {}
    const at = Number(joined.at) || 0
    const ago = Date.now() - at
    if (!at || ago < 20 * 60_000 || ago > 12 * 3_600_000 || localStorage.getItem(NUDGE_KEY) === String(at)) return
    setShow(true)
    api<HostPlanLite[] | { plans?: HostPlanLite[] }>('/hosting/plans?brand=millida')
      .then((r) => {
        const plans = Array.isArray(r) ? r : r?.plans || []
        const cheapest = hostPlanFacts(plans).cheapest
        setPrice(cheapest ? hostingPlanPrice(cheapest.code) : null)
      })
      .catch(() => {})
  }, [])
  const hide = () => {
    try {
      const at = JSON.parse(localStorage.getItem(JOINED_KEY) || '{}').at
      localStorage.setItem(NUDGE_KEY, String(at))
    } catch {}
    setShow(false)
  }
  return { show, price, hide }
}

/**
 * Браузер комнат один в один по устройству Goose Goose Duck: сверху большие кнопки «Быстрая игра», «Создать комнату»,
 * вход по коду и «Обновить»; под ними фильтры (язык, режим, версия, скрыть полные и закрытые, порядок, поиск);
 * ниже таблица: замок, название, язык, режим, версия, игроки, пинг и «Войти». Клик по строке — вход.
 */
export function RoomsBrowser({
  rooms,
  onManage,
  failed,
  reload,
  onCreate,
  onBuy,
  close,
}: {
  rooms: Room[] | null
  onManage: (r: Room) => void
  failed: boolean
  reload: () => void
  onCreate: () => void
  onBuy: () => void
  close: () => void
}) {
  const t = useT()
  const locale = baseLang(useLocale())
  const [lang, setLang] = useState<string>(LANGS[locale] ? locale : 'all')
  const [version, setVersion] = useState('')
  const [mode, setMode] = useState<Mode>('all')
  const [q, setQ] = useState('')
  const [code, setCode] = useState('')
  const [codeOpen, setCodeOpen] = useState(false)
  const [busy, setBusy] = useState('')
  const [hold, setHold] = useState<{ room: Room; until: number } | null>(null)
  const [chat, setChat] = useState<Room | null>(null)
  const [sel, setSel] = useState('')
  const cancelled = useRef(false)
  const friends = useFriends((s) => s.friends)
  const [sheet, setSheet] = useState<{ room: Room; kind: 'join' | 'report' } | null>(null)
  const [hidden, setHidden] = useState(() => readSet(HIDDEN_KEY))
  const codeRef = useRef<HTMLInputElement>(null)
  const queue = useRoomQueue()
  const nudge = useNudge()

  const all = useMemo(() => (rooms || []).filter((r) => !hidden.has(r.id)), [rooms, hidden])
  const pings = usePings(all)
  const pingOf = (r: Room): number | null => pings[r.address]?.ms ?? r.ping
  /** Онлайн службы нулевой у наших серверов — спрашиваем сам сервер. */
  const onlineOf = (r: Room): number => (r.online > 0 ? r.online : pings[r.address]?.online ?? 0)
  const maxOf = (r: Room): number => r.max || pings[r.address]?.max || 0
  const iconOf = (r: Room): string => r.icon || pings[r.address]?.icon || ''
  const modeOf = (r: Room): Exclude<Mode, 'all'> => (r.mode === 'minigame' ? 'minigame' : r.pack.type === 'vanilla' ? 'vanilla' : 'mods')

  const versions = useMemo(() => [...new Set(all.map((r) => r.version).filter(Boolean))].sort((a, b) => b.localeCompare(a, undefined, { numeric: true })), [all])
  const langName = (l: string) => {
    try {
      const n = new Intl.DisplayNames([locale], { type: 'language' }).of(l) || LANGS[l]?.label || l
      return n.charAt(0).toUpperCase() + n.slice(1)
    } catch {
      return LANGS[l]?.label || l
    }
  }
  const langs = useMemo(() => {
    const out = [...(LANGS[locale] ? [locale] : []), ...Object.keys(LANGS).filter((l) => l !== locale)]
    for (const r of all) if (r.lang && !out.includes(baseLang(r.lang))) out.push(baseLang(r.lang))
    return out
  }, [all, locale])

  const shown = useMemo(() => {
    const list = all.filter((r) => (lang === 'all' || !r.lang || baseLang(r.lang) === lang) && (mode === 'all' || modeOf(r) === mode) && (!version || r.version === version) && roomMatches(r, q))
    const mates = (r: Room) => friends.filter((f) => f.room?.id === r.id).length
    return list.sort((a, b) => mates(b) - mates(a) || onlineOf(b) - onlineOf(a))
    // modeOf не меняется между кадрами.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, lang, mode, version, q, friends])

  const remember = (r: Room) => {
    if (r.source !== 'hosting') return
    try {
      localStorage.setItem(JOINED_KEY, JSON.stringify({ at: Date.now(), id: r.id }))
    } catch {}
  }

  const go = (r: Room, address = r.address) => {
    if (busy || !address) return
    setBusy(r.id)
    remember(r)
    cancelled.current = false
    void playRoom(r, (until) => setHold({ room: r, until }), address, () => cancelled.current).then((ok) => {
      setHold(null)
      setBusy('')
      if (ok) {
        setSheet(null)
        close()
      }
    })
  }

  const cancelHold = () => {
    if (!hold) return
    cancelled.current = true
    void releaseSeat(hold.room.id)
    setHold(null)
    setBusy('')
  }

  const waitSeat = (r: Room) => {
    if (busy) return
    setBusy(r.id)
    queue
      .join(r)
      .then(() => showToast(t('Ждёшь место в «{name}» — зайдём сами', { name: r.name })))
      .catch(() => showToast(t('Очередь не открылась'), 'error'))
      .finally(() => setBusy(''))
  }

  const open = (r: Room) => {
    if (r.private) {
      setCodeOpen(true)
      setTimeout(() => codeRef.current?.focus(), 0)
      return
    }
    if (roomFull(r)) return waitSeat(r)
    if (!roomRisky(r) || readSet(TRUST_KEY).has(r.id)) return go(r)
    setSheet({ room: r, kind: 'join' })
  }

  const quick = () => {
    const best = all.filter((r) => !r.private && !roomFull(r) && !roomRisky(r) && r.online > 0 && (!r.lang || baseLang(r.lang) === locale)).sort((a, b) => onlineOf(b) - onlineOf(a))[0]
    if (best) open(best)
    else showToast(t('Свободных комнат на твоём языке нет — создай свою'))
  }

  const joinByCode = async () => {
    const c = code.trim()
    if (busy || !/^[A-Za-z0-9]{4,12}$/.test(c)) return
    setBusy('code')
    try {
      const res = await api<{ address?: string; roomId?: string }>('/rooms/join', { method: 'POST', body: JSON.stringify({ code: c }) })
      const known = all.find((r) => r.id === res?.roomId)
      setBusy('')
      setCodeOpen(false)
      if (res?.address) go(known || ({ id: res.roomId || c, name: t('Комната {code}', { code: c.toUpperCase() }), source: 'hosting' } as Room), res.address)
    } catch (e) {
      setBusy('')
      const why = roomErrorCode(e)
      if (why === 'ROOM_BANNED') showToast(t('Ты забанен в этой комнате'), 'error')
      else if (why === 'ROOM_QUEUE_FULL' || why === 'ROOM_FULL') showToast(t('Комната полная — попробуй позже'), 'error')
      else showToast(t('Нет комнаты с таким кодом'), 'error')
    }
  }

  const report = async (r: Room, reason: string) => {
    setBusy('report')
    try {
      await api('/rooms/' + encodeURIComponent(r.id) + '/report', { method: 'POST', body: JSON.stringify({ reason }) })
    } catch {}
    addToSet(HIDDEN_KEY, r.id)
    setHidden(readSet(HIDDEN_KEY))
    setSheet(null)
    setBusy('')
    showToast(t('Жалоба отправлена, комнату скрыли'))
  }

  const modes: [Mode, string][] = [
    ['all', t('Все')],
    ['vanilla', t('Ванилла')],
    ['mods', t('Моды')],
    ['minigame', t('Мини-игры')],
  ]
  const modeLabel = (r: Room) => {
    const m = modeOf(r)
    if (m === 'minigame') return t('Мини-игра')
    if (m === 'vanilla') return t('Ванилла')
    return r.pack.type === 'catalog' ? t('Моды Millida') : t('Своя сборка')
  }
  const ours = all.filter((r) => r.source === 'millida')

  return (
    <div className="rooms-browser">
      <div className="rooms-bar">
        <button className="btn primary rooms-big" data-track="rooms_quick" disabled={!!busy || !rooms} onClick={quick}>
          <Icon id="i-zap" />
          {t('Быстрая игра')}
        </button>
        <button className="btn secondary rooms-big" data-track="rooms_create" onClick={onCreate}>
          <Icon id="i-plus" />
          {t('Создать комнату')}
        </button>
        <button className="btn secondary rooms-big" data-track="rooms_code_open" onClick={() => setCodeOpen(true)}>
          <Icon id="i-key" />
          {t('По коду')}
        </button>
        <button className="btn secondary rooms-refresh" data-track="rooms_refresh" aria-label={t('Обновить')} onClick={reload}>
          <Icon id="i-restart" />
        </button>
      </div>

      <div className="rooms-filters">
        <RoomSelect
          label={t('Язык')}
          value={lang}
          onChange={setLang}
          options={[
            { value: 'all', label: <><Icon id="i-globe" />{t('Любой')}</> },
            ...langs.map((l) => ({ value: l, label: <Flag lang={l} name={langName(l)} /> })),
          ]}
        />
        <RoomSelect label={t('Режим')} value={mode} onChange={(v) => setMode(v as Mode)} options={modes.map(([k, label]) => ({ value: k, label: k === 'all' ? t('Режим') : label }))} />
        <RoomSelect
          label={t('Версия')}
          value={version}
          onChange={setVersion}
          options={[{ value: '', label: t('Версия') }, ...versions.map((v) => ({ value: v, label: v }))]}
        />
        <label className="input rt-find rooms-search">
          <Icon id="i-search" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Поиск')} aria-label={t('Поиск комнат')} maxLength={48} />
        </label>
      </div>

      <div className="rooms-table" role="table" aria-label={t('Комнаты')}>
        <div className="rooms-tbody rt-list">
          {rooms === null ? (
            [0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="srv-row rooms-skel" aria-hidden="true" />)
          ) : shown.length ? (
            shown.map((r) => {
              const full = roomFull(r)
              const mates = friends.filter((f) => f.room?.id === r.id)
              return (
                <div
                  key={r.id}
                  role="row"
                  tabIndex={0}
                  aria-selected={sel === r.id}
                  className={'vrow' + (sel === r.id ? ' sel' : '') + (full ? ' full' : '')}
                  data-track="rooms_select"
                  onClick={() => setSel(r.id)}
                  onDoubleClick={() => open(r)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') open(r)
                    if (e.key === ' ') {
                      e.preventDefault()
                      setSel(r.id)
                    }
                  }}
                >
                  {iconOf(r) ? <img className="vrow-icon" src={iconOf(r)} alt="" loading="lazy" /> : <DefaultModeIcon r={r} />}
                  <span className="vrow-main">
                    <b>
                      {r.private ? <Icon id="i-lock" className="icon rooms-lock" /> : null}
                      {cleanName(r.name)}
                    </b>
                    <i>
                      {[modeLabel(r), r.version, r.onlineMode ? t('Только лицензия') : ''].filter(Boolean).join(' · ')}
                      {roomRisky(r) ? <Icon id="i-alert" className="icon rooms-risk" /> : null}
                    </i>
                    <i>
                      {r.lang ? <Flag lang={r.lang} /> : null}
                      {mates.slice(0, 4).map((f) => (
                        <Head key={f.userId} nick={f.nickname} size={16} alt={f.nickname || ''} />
                      ))}
                    </i>
                  </span>
                  <span className="vrow-side">
                    <span className={'vrow-online' + (full ? ' full' : '')}>
                      {maxOf(r) > 0 ? onlineOf(r) + '/' + maxOf(r) : onlineOf(r)}
                      <Ping ms={pingOf(r)} />
                    </span>
                    {r.reserved > 0 ? (
                      <em className="rooms-hold" role="img" aria-label={t('Бронь: {n}', { n: r.reserved })}>
                        <Icon id="i-clock" />
                        {r.reserved}
                      </em>
                    ) : null}
                  </span>
                </div>
              )
            })
          ) : (
            <div className="rooms-empty">
              <b>{failed ? t('Комнаты не загрузились') : t('Комнат нет')}</b>
              <div className="rooms-empty-acts">
                {failed ? (
                  <button className="btn secondary" onClick={reload}>
                    {t('Ещё раз')}
                  </button>
                ) : null}
                <button className="btn primary" data-track="rooms_empty_create" onClick={onCreate}>
                  <Icon id="i-plus" />
                  {all.length ? t('Создать свою') : t('Создай первую комнату')}
                </button>
              </div>
              {ours.length ? (
                <div className="rooms-empty-ours">
                  {ours.map((r) => (
                    <button key={r.id} className="btn secondary rooms-our" onClick={() => open(r)}>
                      {roomModeIcon(r.name, r.mode === 'minigame' ? 'minigame' : 'server') ? <img className="rooms-our-ico" src={roomModeIcon(r.name, r.mode === 'minigame' ? 'minigame' : 'server')!.icon} alt="" /> : <Icon id="i-play" />}
                      <b>{r.name}</b>
                      <span>{r.online}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {rooms && shown.length ? (
        <div className="vbar">
          {(() => {
            const r = shown.find((x) => x.id === sel) || null
            const waiting = !!r && queue.room?.id === r.id
            return (
              <>
                <button className="btn md primary" data-track="rooms_join" disabled={!r || busy === r?.id || waiting} onClick={() => r && open(r)}>
                  {!r ? t('Войти') : waiting ? t('В очереди') : roomFull(r) ? t('Ждать место') : r.private ? t('По коду') : t('Войти')}
                </button>
                <button className="btn md secondary" data-track="rooms_chat" disabled={!r || r.private} onClick={() => r && setChat(r)}>
                  <Icon id="i-msg" />
                  {t('Чат комнаты')}
                </button>
                {r?.myRole ? (
                  <button className="btn md secondary" data-track="rooms_gear" onClick={() => onManage(r)}>
                    <Icon id="i-settings" />
                    {t('Управление')}
                  </button>
                ) : null}
                {r?.source === 'hosting' ? (
                  <button className="btn md secondary" onClick={() => setSheet({ room: r, kind: 'report' })}>
                    <Icon id="i-flag" />
                    {t('Пожаловаться')}
                  </button>
                ) : null}
              </>
            )
          })()}
        </div>
      ) : null}

      {hold ? (
        <div className="rooms-strip hold">
          <Icon id="i-clock" />
          <b>
            <HoldLeft until={hold.until} />
          </b>
          <div className="rooms-progress" aria-label={t('Готовим сборку')}>
            <i />
          </div>
          <button className="btn secondary" onClick={cancelHold}>
            {t('Отмена')}
          </button>
        </div>
      ) : queue.room ? (
        <div className="rooms-strip">
          <Icon id="i-clock" />
          <b>{t('Очередь в «{name}»: {n}-й', { name: queue.room.name, n: queue.position })}</b>
          <button className="btn secondary" onClick={queue.leave}>
            {t('Выйти из очереди')}
          </button>
        </div>
      ) : nudge.show ? (
        <div className="rooms-strip nudge">
          <Icon id="i-server" />
          <b>{t('Хочешь свою комнату?')}</b>
          {nudge.price ? <span>{t('Хостинг от {price}', { price: nudge.price })}</span> : null}
          <button
            className="btn primary"
            data-track="rooms_nudge"
            onClick={() => {
              nudge.hide()
              onBuy()
            }}
          >
            {t('Своя комната')}
          </button>
          <button className="pim-x" aria-label={t('Скрыть')} onClick={nudge.hide}>
            <Icon id="i-x" />
          </button>
        </div>
      ) : null}

      {codeOpen ? (
        <div className="rooms-sheet-back" onPointerDown={() => setCodeOpen(false)}>
          <form
            className="rooms-sheet rooms-codebox"
            role="dialog"
            aria-modal="true"
            aria-label={t('Код комнаты')}
            onPointerDown={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault()
              void joinByCode()
            }}
          >
            <b className="rooms-sheet-h">{t('Код комнаты')}</b>
            <input
              ref={codeRef}
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 12).toUpperCase())}
              onKeyDown={(e) => e.key === 'Escape' && setCodeOpen(false)}
              placeholder="ABCD12"
              aria-label={t('Код комнаты')}
            />
            <div className="rooms-sheet-acts">
              <button className="btn primary" data-track="rooms_code" disabled={busy === 'code' || code.length < 4}>
                {t('Войти')}
              </button>
              <button type="button" className="btn secondary" onClick={() => setCodeOpen(false)}>
                {t('Отмена')}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {chat ? <RoomChat room={chat} close={() => setChat(null)} /> : null}

      {sheet ? <RoomSheet {...sheet} busy={!!busy} close={() => setSheet(null)} join={(trust) => {
        if (trust) addToSet(TRUST_KEY, sheet.room.id)
        go(sheet.room)
      }} report={(why) => void report(sheet.room, why)} /> : null}
    </div>
  )
}

/** «Место за тобой ещё 4:12». */
function HoldLeft({ until }: { until: number }) {
  const t = useT()
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const s = Math.max(0, Math.round((until - now) / 1000))
  return <>{t('Место за тобой ещё {time}', { time: Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') })}</>
}

/** Окно поверх списка: вход в комнату со сборкой (размер, предупреждение) или жалоба. */
function RoomSheet({
  room,
  kind,
  busy,
  close,
  join,
  report,
}: {
  room: Room
  kind: 'join' | 'report'
  busy: boolean
  close: () => void
  join: (trust: boolean) => void
  report: (reason: string) => void
}) {
  const t = useT()
  const [trust, setTrust] = useState(false)
  const risky = roomRisky(room)
  if (kind === 'report') {
    const reasons: [string, string][] = [
      ['name', t('Мат в названии')],
      ['cheats', t('Читы или вред')],
      ['scam', t('Обман')],
      ['other', t('Другое')],
    ]
    return (
      <div className="rooms-sheet-back" onPointerDown={close}>
        <div className="rooms-sheet" role="dialog" aria-modal="true" aria-label={t('Жалоба')} onPointerDown={(e) => e.stopPropagation()}>
          <b className="rooms-sheet-h">{t('Что не так с «{name}»?', { name: cleanName(room.name) })}</b>
          <div className="rooms-sheet-list">
            {reasons.map(([k, label]) => (
              <button key={k} className="btn secondary" disabled={busy} onClick={() => report(k)}>
                <Icon id="i-flag" />
                {label}
              </button>
            ))}
          </div>
          <button className="btn secondary" onClick={close}>
            {t('Отмена')}
          </button>
        </div>
      </div>
    )
  }
  const size = room.packSize ? t('Скачать {mb} МБ и войти', { mb: mb(room.packSize) }) : t('Войти')
  return (
    <div className="rooms-sheet-back" onPointerDown={close}>
      <div className="rooms-sheet" role="dialog" aria-modal="true" aria-label={room.name} onPointerDown={(e) => e.stopPropagation()}>
        <b className="rooms-sheet-h">{cleanName(room.name)}</b>
        <div className="rooms-sheet-facts">
          <span>{room.pack.type === 'catalog' ? t('Моды Millida') : t('Своя сборка игрока')}</span>
          {room.pack.name ? <span>{room.pack.name}</span> : null}
          <span>{room.version}</span>
          <span>{room.packSize ? mb(room.packSize) + ' ' + t('МБ') : t('размер неизвестен')}</span>
        </div>
        {risky ? (
          <div className="rooms-warn" role="alert">
            <Icon id="i-alert" />
            <div>
              <b>{t('Сборка от игрока. Моды не проверены Millida и могут содержать вредное. Войти?')}</b>
              <span>{t('Непроверенных модов: {n}', { n: room.unknownMods })}</span>
            </div>
          </div>
        ) : null}
        {busy ? <div className="rooms-progress" aria-label={t('Готовим сборку')}><i /></div> : null}
        {risky ? (
          <label className="rooms-check">
            <input type="checkbox" checked={trust} onChange={(e) => setTrust(e.target.checked)} />
            <span>{t('Больше не спрашивать для этой комнаты')}</span>
          </label>
        ) : null}
        <div className="rooms-sheet-acts">
          <button className="btn primary" data-track="rooms_sheet_join" disabled={busy} onClick={() => join(trust || !risky)}>
            <Icon id={room.packSize ? 'i-download' : 'i-play'} />
            {size}
          </button>
          <button className="btn secondary" onClick={close}>
            {t('Отмена')}
          </button>
        </div>
      </div>
    </div>
  )
}
