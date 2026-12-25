import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { api } from '../../lib/api'
import { hasTauri } from '../../ipc/tauri'
import { pingServer } from '../../ipc/commands'
import { track } from '../../lib/telemetry'
import { fmtN } from '../../lib/format'
import { roomPingStats } from '../../lib/roomPingStats'
import { roomFull, roomMatches, roomRisky, type Room } from '../../lib/rooms'
import { versionScene } from '../../lib/sceneArt'
import { hostingPlanPrice } from '../../lib/useMoney'
import { useFriends } from '../../state/friends'
import { useRoomQueue } from '../../state/roomQueue'
import { useServerDetail } from '../../state/serverDetail'
import { showToast } from '../../state/ui'
import { StagePage } from '../../stage/StagePage'
import { EmptyState } from '../v8/EmptyState'
import { Tabs } from '../v8/Tabs'
import { hostPlanFacts, type HostPlanLite } from '../hosting/HostRoads'
import { dressRooms, roomCode, roomScene } from '../servers/roomLook'
import { RoomTile } from '../servers/RoomTile'
import { RoomSelect } from './RoomSelect'
import { JOINED_KEY, hiddenRooms, useRoomEntry } from './useRoomEntry'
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

/** Пинг — только значок из столбиков и только при слабой связи; хорошая связь ничего не рисует. */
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
      const got: { address: string; ms: number }[] = []
      for (const r of todo) {
        asked.current.add(r.address)
        const res = await pingServer(r.address).catch(() => null)
        if (!live) return
        if (res && res.ms > 0) {
          got.push({ address: r.address, ms: res.ms })
          setPings((p) => ({ ...p, [r.address]: { ms: Math.round(res.ms), online: res.online, max: res.max, icon: res.favicon || '' } }))
        }
      }
      // Один раз на открытие списка: медиана пинга у игрока и по трём верхним комнатам, регион — часовой пояс, без IP.
      let tz = ''
      try {
        tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''
      } catch {}
      const stats = roomPingStats(got, tz, todo.map((r) => r.address))
      if (stats) track('perf', { ...stats })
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
 * «Комнаты» во всё окно: плитки живых комнат, рамка на плитке — её мир на сцене, нажатие — страница комнаты.
 * Главное действие одно — «Быстрая игра»: самая людная комната на твоём языке. Рядом — создать свою и войти по коду.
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
  const pings = usePings(raw)
  /** Онлайн службы нулевой у наших серверов — спрашиваем сам сервер. */
  const all = useMemo(() => raw.map((r) => ({ ...r, online: r.online > 0 ? r.online : (pings[r.address]?.online ?? 0), max: r.max || pings[r.address]?.max || 0, icon: r.icon || pings[r.address]?.icon || '' })), [raw, pings])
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

  const quick = () => {
    const best = all.filter((r) => !r.private && !roomFull(r) && !roomRisky(r) && r.online > 0 && (!r.lang || baseLang(r.lang) === locale)).sort((a, b) => b.online - a.online)[0]
    if (best) entry.enter(best)
    else showToast(t('Свободных комнат на твоём языке нет — создай свою'))
  }

  const items = dressRooms(shown).map(({ r, code }) => <RoomTile key={r.id} r={r} code={code} lang={LANGS[baseLang(r.lang || '')]?.label || (r.lang || '').toUpperCase()} />)

  return (
    <StagePage
      key="rooms"
      follow
      scene={shown[0] ? roomScene(shown[0], roomCode(shown[0])) : versionScene('1.14')}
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
          <button className="btn lg primary sp-play" data-autofocus data-track="rooms_quick" disabled={!!entry.busy || !rooms} onClick={quick}>
            <Icon id="i-play" flat /> {t('Быстрая игра')}
          </button>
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
      {rooms === null || items.length ? (
        <div className="rst-grid">{rooms === null ? Array.from({ length: 10 }, (_, i) => <span key={i} className="rst-skel skel" aria-hidden="true" />) : items}</div>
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
