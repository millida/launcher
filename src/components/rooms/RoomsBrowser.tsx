import { useEffect, useMemo, useState } from 'react'
import { Icon } from '../Icon'
import { api } from '../../lib/api'
import { fmtN } from '../../lib/format'
import { roomFull, roomMatches, roomRisky, type Room } from '../../lib/rooms'
import { askRooms, useRoomLive, withLive } from '../../lib/roomLive'
import { hostingPlanPrice } from '../../lib/useMoney'
import { useFriends } from '../../state/friends'
import { useRoomQueue } from '../../state/roomQueue'
import { useServerDetail } from '../../state/serverDetail'
import { StagePage } from '../../stage/StagePage'
import { EmptyState } from '../v8/EmptyState'
import { Tabs } from '../v8/Tabs'
import { hostPlanFacts, type HostPlanLite } from '../hosting/HostRoads'
import { giveWorlds } from '../servers/roomLook'
import { RoomCard } from './RoomCard'
import { RoomSelect } from './RoomSelect'
import { JOINED_KEY, hiddenRooms, useRoomEntry } from './useRoomEntry'
import { useLocale, useT } from '../../i18n'
import '../../styles/pixel/go-button.css'
import './room-card.css'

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

const NUDGE_KEY = 'm-rooms-nudged'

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
 * «Комнаты» во всё окно: сразу сетка — комнаты с людьми, потом пустые и полные. Одну комнату не выделяем
 * (владелец 26.12.2026: «мы ничего не рекламируем»), «Быстрая игра» стоит в шапке. Лица — ники, которые отдаёт сам сервер.
 */
export function RoomsBrowser({ rooms, failed, reload, onCreate, onBuy, close }: { rooms: Room[] | null; failed: boolean; reload: () => void; onCreate: () => void; onBuy: () => void; close: () => void }) {
  const t = useT()
  const locale = baseLang(useLocale())
  const [lang, setLang] = useState<string>(LANGS[locale] ? locale : 'all')
  const [version, setVersion] = useState('')
  const [mode, setMode] = useState<Mode>('all')
  const [q, setQ] = useState('')
  const friends = useFriends((s) => s.friends)
  const [hidden, setHidden] = useState(hiddenRooms)
  const queue = useRoomQueue()
  const nudge = useNudge()
  const entry = useRoomEntry(close)
  // Пожаловались на странице комнаты — вернулись сюда, а её уже нет.
  const inside = useServerDetail((s) => !!s.room)
  useEffect(() => {
    if (!inside) setHidden(hiddenRooms())
  }, [inside])

  const raw = useMemo(() => (rooms || []).filter((r) => !hidden.has(r.id)), [rooms, hidden])
  const live = useRoomLive((s) => s.by)
  useEffect(() => void askRooms(raw, true), [raw])
  const all = useMemo(() => {
    giveWorlds(raw)
    return raw.map((r) => withLive(r, live[r.address]))
  }, [raw, live])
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
    return list.sort((a, b) => mates(b) - mates(a) || b.online - a.online)
    // modeOf не меняется между кадрами.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, lang, mode, version, q, friends])

  const langOf = (r: Room) => LANGS[baseLang(r.lang || '')]?.label || (r.lang || '').toUpperCase()
  /** Кто внутри: сначала свои друзья, дальше ники с сервера. */
  const namesOf = (r: Room) => {
    const mine = friends.filter((f) => f.room?.id === r.id).map((f) => f.nickname || '').filter(Boolean)
    return [...new Set([...mine, ...(live[r.address]?.names ?? [])])]
  }
  const openNow = (r: Room) => !r.private && !roomFull(r) && r.online > 0
  // «Быстрая игра» всегда ведёт к людям: свободная комната из показанных, нет такой — самая людная из всех.
  const canLead = (r: Room) => openNow(r) && !roomRisky(r)
  const quick = shown.find(canLead) ?? [...all].sort((a, b) => b.online - a.online).find(canLead)
  const busyRooms = shown.filter((r) => openNow(r) || (r.private && !roomFull(r)))
  const empty = shown.filter((r) => !busyRooms.includes(r) && !roomFull(r))
  // Людных мало — пустые встают в тот же ряд: одна карточка на полэкрана смотрелась бы дырой.
  const mixed = busyRooms.length < 4
  const people = mixed ? [...busyRooms, ...empty] : busyRooms
  const quiet = mixed ? [] : empty
  const full = shown.filter((r) => roomFull(r))
  const card = (r: Room) => <RoomCard key={r.id} r={r} names={namesOf(r)} lang={langOf(r)} busy={!!entry.busy} onGo={() => entry.enter(r)} />
  const skeleton = Array.from({ length: 6 }, (_, i) => <span key={i} className="rst-skel skel" aria-hidden="true" />)

  return (
    <StagePage
      key="rooms"
      title={t('Комнаты')}
      line={rooms ? <span>{t('{n} в сети', { n: fmtN(all.reduce((n, r) => n + r.online, 0)) })}</span> : undefined}
      onClose={close}
      section="rooms"
      acts={
        <>
          <button className="btn lg secondary" data-track="rooms_code_open" onClick={() => entry.askCode()}>
            <Icon id="i-key" /> {t('По коду')}
          </button>
          <button className="btn lg secondary" data-track="rooms_create" onClick={onCreate}>
            <Icon id="i-plus" flat /> {t('Создать')}
          </button>
          {rooms === null || quick ? (
            <button className="btn lg fh-go rfr-quick" data-autofocus data-track="rooms_quick" disabled={!quick || !!entry.busy} onClick={() => quick && entry.enter(quick)}>
              <Icon id="i-play" flat /> {t('Быстрая игра')}
            </button>
          ) : null}
        </>
      }
      tabs={
        <div className="rst-bar">
          <Tabs<Mode>
            label={t('Режим')}
            value={mode}
            onChange={setMode}
            tabs={[
              { key: 'all', label: t('Все'), icon: 'i-globe' },
              { key: 'vanilla', label: t('Ванилла'), icon: 'i-play' },
              { key: 'mods', label: t('Моды'), icon: 'i-box2' },
              { key: 'minigame', label: t('Мини-игры'), icon: 'i-zap' },
            ]}
          />
          <RoomSelect
            label={t('Язык')}
            value={lang}
            onChange={setLang}
            options={[
              { value: 'all', label: <><Icon id="i-globe" />{t('Любой')}</> },
              ...langs.map((l) => ({ value: l, label: <Flag lang={l} name={langName(l)} /> })),
            ]}
          />
          <RoomSelect label={t('Версия')} value={version} onChange={setVersion} options={[{ value: '', label: t('Версия') }, ...versions.map((v) => ({ value: v, label: v }))]} />
          <label className="input mr-search">
            <Icon id="i-search" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Поиск')} aria-label={t('Поиск комнат')} maxLength={48} />
          </label>
        </div>
      }
    >
      {queue.room ? (
        <div className="rst-note">
          <Icon id="i-clock" />
          <b>{t('Очередь в «{name}»: {n}-й', { name: queue.room.name, n: queue.position })}</b>
          <button className="btn md secondary" onClick={queue.leave}>
            {t('Выйти из очереди')}
          </button>
        </div>
      ) : nudge.show ? (
        <div className="rst-note">
          <Icon id="i-server" />
          <b>{t('Хочешь свою комнату?')}</b>
          {nudge.price ? <span>{t('Хостинг от {price}', { price: nudge.price })}</span> : null}
          <button
            className="btn md secondary"
            data-track="rooms_nudge"
            onClick={() => {
              nudge.hide()
              onBuy()
            }}
          >
            {t('Своя комната')}
          </button>
          <button className="btn md secondary rst-x" aria-label={t('Скрыть')} onClick={nudge.hide}>
            <Icon id="i-x" />
          </button>
        </div>
      ) : null}
      {rooms === null || shown.length ? (
        <div className="rfs">
          <div className={'rfr-grid' + (mixed ? ' mixed' : '')}>{rooms === null ? skeleton : people.map(card)}</div>
          {quiet.length ? (
            <>
              <h2>{t('Зайди первым')}</h2>
              <div className="rfr-grid small">{quiet.map(card)}</div>
            </>
          ) : null}
          {full.length ? (
            <>
              <h2>{t('Мест нет')}</h2>
              <div className="rfr-grid small">{full.map(card)}</div>
            </>
          ) : null}
        </div>
      ) : (
        <EmptyState icon="i-search" title={failed ? t('Комнаты не загрузились') : t('Комнат нет')}>
          {failed ? (
            <button className="btn md primary" data-track="rooms_refresh" onClick={reload}>
              <Icon id="i-restart" /> {t('Ещё раз')}
            </button>
          ) : (
            <button className="btn md primary" data-track="rooms_empty_create" onClick={onCreate}>
              <Icon id="i-plus" /> {all.length ? t('Создать свою') : t('Создай первую комнату')}
            </button>
          )}
        </EmptyState>
      )}
      {entry.sheets}
    </StagePage>
  )
}
