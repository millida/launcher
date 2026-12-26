import { create } from 'zustand'
import { api, hasMillidaAccount } from '../lib/api'
import { readPref, writePref } from '../lib/prefs'
import { getMillidaAccount } from './accounts'
import { partyWithOthers, usePartyStore } from './party'
import { useFriends } from './friends'
import { gameSession } from '../lib/launch'

/**
 * Путь новичка: смени скин -> добавь друга -> зайди на сервер с другом -> забери награду.
 * Контракт службы: docs/NEWBIE-QUESTS.md. Пока ручек нет (404), наград нет и интерфейс
 * первых шагов (state/firstSteps) их не обещает; сам путь от службы не зависит.
 */
export type NewbieId = 'skin' | 'friend' | 'server' | 'claim'
export const NEWBIE_IDS: readonly NewbieId[] = ['skin', 'friend', 'server', 'claim']

export interface NewbieStep {
  id: NewbieId
  shards: number
  /** Условие выполнено (служба видит скин и друзей сама, «сервер» — по нашему отчёту). */
  done: boolean
  claimed: boolean
}

interface NewbieAnswer {
  eligible: boolean
  steps: NewbieStep[]
}

interface NewbieState {
  /** Ответ службы; null — ручки нет или ещё не ответила. */
  server: NewbieAnswer | null
  busy: NewbieId | ''
  serverSeen: boolean
}

const SERVER_KEY = 'm-newbie-server'

export const useNewbie = create<NewbieState>(() => ({
  server: null,
  busy: '',
  serverSeen: readPref(SERVER_KEY, '') === '1',
}))

const isMissing = (e: unknown) => /\bhttp 404\b|^cannot (get|post) /i.test(String((e as { message?: string } | null)?.message ?? e ?? '').trim())

let asked = ''

export async function loadNewbie(force = false): Promise<void> {
  if (!hasMillidaAccount()) return
  const who = getMillidaAccount()?.id || 'millida'
  if (!force && asked === who) return
  asked = who
  try {
    const r = await api<NewbieAnswer>('/launcher/newbie')
    useNewbie.setState({ server: r && Array.isArray(r.steps) ? r : null })
  } catch (e) {
    useNewbie.setState({ server: null })
    if (!isMissing(e)) asked = ''
  }
}

/** Пока игра идёт на сервере с другом (или пати в игре), шаг «сервер с другом» выполнен. */
export function checkServerWithFriend(): void {
  const s = useNewbie.getState()
  if (s.serverSeen) return
  const sess = gameSession()
  if (!sess) return
  const withParty = partyWithOthers(usePartyStore.getState().party)
  const addr = (sess.server || '').toLowerCase()
  const withFriend = !!addr && useFriends.getState().friends.some((f) => f.playing && (f.serverIp || '').toLowerCase() === addr)
  if (!withParty && !withFriend) return
  writePref(SERVER_KEY, '1')
  useNewbie.setState({ serverSeen: true })
  // Служба сама видит игровую сессию после награды за друга: отчёта не нужно, карточка перечитает.
  void loadNewbie(true)
}

let watching = false

/** Следит за запуском игры и присутствием друзей, пока карточка в лобби. */
export function startNewbieWatch(): void {
  if (watching || typeof window === 'undefined') return
  watching = true
  window.addEventListener('mc-started', checkServerWithFriend)
  useFriends.subscribe(checkServerWithFriend)
  usePartyStore.subscribe(checkServerWithFriend)
}

export const SHARDS_CHANGED_EVENT = 'm-shards-changed'

/** Забрать награду шага. Возвращает, сколько осколков пришло; показывает их тот, кто звал. */
async function claimNewbie(id: NewbieId): Promise<number> {
  if (useNewbie.getState().busy) return 0
  useNewbie.setState({ busy: id })
  try {
    const r = await api<{ granted: boolean; shards: number }>('/launcher/newbie/claim', { method: 'POST', body: JSON.stringify({ step: id }) })
    if (r?.granted) window.dispatchEvent(new Event(SHARDS_CHANGED_EVENT))
    await loadNewbie(true)
    return r?.granted ? r.shards : 0
  } catch (e) {
    // Награда не пропала: следующий заход в лобби попросит её снова.
    console.warn('[newbie] claim', id, e)
    return 0
  } finally {
    useNewbie.setState({ busy: '' })
  }
}

let claiming = false
/** Всё, что служба готова отдать, по порядку. Кнопки «Забрать» нет: награда приходит за шаг сама. */
export async function claimReady(got: (id: NewbieId, shards: number) => void): Promise<void> {
  if (claiming) return
  claiming = true
  try {
    for (let i = 0; i < NEWBIE_IDS.length; i++) {
      const answer = useNewbie.getState().server
      const next = answer?.eligible ? NEWBIE_IDS.find((id) => answer.steps.some((s) => s.id === id && s.done && !s.claimed)) : undefined
      if (!next) return
      const shards = await claimNewbie(next)
      if (!shards) return
      got(next, shards)
    }
  } finally {
    claiming = false
  }
}
