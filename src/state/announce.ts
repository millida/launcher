import { create } from 'zustand'
import { nextEdge, pickAnnouncement, readAnnouncements, trimSeen, type Announcement, type Seen } from '../lib/announce'
import { api } from '../lib/api'
import { festiveNow } from '../lib/festive'
import { getLocale, useI18n } from '../i18n'

/**
 * Объявления службы: список едет заранее и лежит на диске, показ — по своим часам, без запроса в минуту показа. Перечитываем
 * раз в несколько часов, вразнобой: в новогоднюю ночь лаунчеры не должны прийти к службе все разом.
 */
const DISK = 'm-announce'
const SEEN = 'm-announce-seen'
const AGAIN_MS = 3 * 3_600_000
/** Не ответила — ещё раз не сразу. */
const FAIL_MS = 20 * 60_000
/** Таймер дольше не ставим: компьютер мог спать, часы перевели. */
const LOOK_MS = 15 * 60_000

export const useAnnounce = create<{ cur: Announcement | null; /** Новый список службы: плашка лобби пересчитывает ночь. */ rev: number }>(() => ({ cur: null, rev: 0 }))

let raw: unknown = null
/** Время службы на миг ответа: часы компьютера могут врать. */
let clock: { at: number; tick: number } | null = null
let timer = 0
let fetchTimer = 0
let started = false

const read = <T,>(key: string, or: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? or
  } catch {
    return or
  }
}
const write = (key: string, v: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {}
}

export const announceNow = (): number => (clock ? clock.at + (performance.now() - clock.tick) : festiveNow())
const listNow = (): Announcement[] => readAnnouncements(raw, getLocale()).list
/** Новогодняя ночь, идёт она или впереди: по ней лобби считает время до сундука. */
export const nightAhead = (): Announcement | null => listNow().find((a) => a.kind === 'newyear' && a.to > announceNow()) ?? null

/** Служба назвала ночь, прошедшую тоже: сундук мог остаться неоткрытым. */
export const nightListed = (): boolean => listNow().some((a) => a.kind === 'newyear')

function look() {
  window.clearTimeout(timer)
  const list = listNow()
  const now = announceNow()
  const cur = useAnnounce.getState().cur
  // Открытое окно само не меняется: его закрывает человек, конец срока или служба, снявшая объявление.
  if (!cur || !list.some((a) => a.id === cur.id && now >= a.from && now < a.to)) {
    const next = pickAnnouncement(list, read<Seen>(SEEN, {}), now)
    if (next?.id !== cur?.id) useAnnounce.setState({ cur: next })
  }
  timer = window.setTimeout(look, Math.min(LOOK_MS, nextEdge(list, now) - now + 300))
}

function warm() {
  // Картинка едет вместе со списком: в минуту показа она уже на диске.
  for (const a of listNow()) if (a.art) new Image().src = a.art
}

async function load() {
  window.clearTimeout(fetchTimer)
  let wait = AGAIN_MS
  try {
    const got = await api<unknown>('/launcher/announcements')
    const { now } = readAnnouncements(got, getLocale())
    if (Number.isFinite(now)) clock = { at: now, tick: performance.now() }
    raw = got
    write(DISK, got)
    useAnnounce.setState((s) => ({ rev: s.rev + 1 }))
    warm()
    look()
  } catch {
    wait = FAIL_MS
  }
  fetchTimer = window.setTimeout(() => void load(), wait * (0.7 + Math.random() * 0.6))
}

/** Закрыли крестиком или кнопкой: больше не показываем (или до завтра — решает `once`). */
export function closeAnnounce() {
  const { cur } = useAnnounce.getState()
  if (!cur) return
  const now = announceNow()
  write(SEEN, trimSeen({ ...read<Seen>(SEEN, {}), [cur.id]: now }, now))
  useAnnounce.setState({ cur: null })
}

export function startAnnounce(): () => void {
  if (started) return () => {}
  started = true
  // Прошлый список — без привязки часов: его время службы давно прошло.
  raw = read<unknown>(DISK, null)
  look()
  void load()
  const offLang = useI18n.subscribe((s, was) => s.locale !== was.locale && (useAnnounce.setState({ cur: null }), look()))
  const onBack = () => !document.hidden && look()
  document.addEventListener('visibilitychange', onBack)
  return () => {
    started = false
    window.clearTimeout(timer)
    window.clearTimeout(fetchTimer)
    document.removeEventListener('visibilitychange', onBack)
    offLang()
  }
}
