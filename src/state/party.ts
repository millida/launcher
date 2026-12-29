import { create } from 'zustand'
import { api, hasMillidaAccount } from '../lib/api'
import { setDemoPartyPoke } from '../lib/demo'
import { apiErrorText } from '../lib/apiError'
import { copyText } from '../lib/clipboard'
import { warmHeads } from '../lib/heads'
import { isRealtimeLive, onRealtime } from '../lib/realtime'
import { partyPollEveryMs, staleParty } from '../lib/realtimePace'
import {
  normalizePartyCode,
  seatFor,
  voiceOnlyRefusal,
  type AgeBracket,
  type Party,
  type PartyHave,
  type PartyInvite,
  type PartyRoom,
  type PartyTarget,
} from '../lib/party'
import { showToast, type ToastAction } from './ui'
import { t } from '../i18n'
import { awakeInterval } from '../lib/renderGate'

export interface PartySafety {
  ageBracket: AgeBracket | null
  newAccount: boolean
}

export interface PartyHere {
  key: string
  rooms: number
  people: number
  roomId: string | null
  members: { userId: string; nickname: string; avatarUrl: string | null }[]
}

interface PartyReply {
  party: Party | null
}

interface PartyLoad extends PartyReply {
  me: string
  invites: PartyInvite[]
  safety: PartySafety
}

/** Yes or no, and the sha512 of every own jar of the author the player approved. */
export interface PackConfirmAnswer {
  ok: boolean
  jars: string[]
}

export interface PackConfirmAsk {
  code: string
  title: string
  resolve: (answer: PackConfirmAnswer) => void
}

export interface ReportAsk {
  userId: string
  nick: string
  context: ReportContext
  refId?: string
}

interface PartyState {
  me: string
  party: Party | null
  invites: PartyInvite[]
  safety: PartySafety
  loaded: boolean
  inviteOpen: boolean
  /** Открыт список комнат («Найти пати»). */
  roomsOpen: boolean
  /** Сколько человек сейчас ждут в открытых комнатах (общий счётчик, без фильтров). */
  seeking: number
  /** Открытые комнаты на выбранную цель, видимые мне: строка над «Играть». */
  here: PartyHere | null
  lfgOpen: boolean
  ageOpen: boolean
  packAsk: PackConfirmAsk | null
  reportAsk: ReportAsk | null
  set: (patch: Partial<PartyState>) => void
}

export const usePartyStore = create<PartyState>((set) => ({
  me: '',
  party: null,
  invites: [],
  safety: { ageBracket: null, newAccount: false },
  loaded: false,
  inviteOpen: false,
  roomsOpen: false,
  seeking: 0,
  here: null,
  lfgOpen: false,
  ageOpen: false,
  packAsk: null,
  reportAsk: null,
  set: (patch) => set(patch as PartyState),
}))

const st = () => usePartyStore.getState()

/** Only the newest answer may land: a slow reply to an old request must not roll the party back. */
let loadSeq = 0

const isPlain = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype

/**
 * The previous value wherever the reply carries the same data, down to each member and chat line.
 * Polls and realtime pokes mostly bring nothing new: a fresh object every time re-rendered the
 * whole lobby and rebuilt the party's 3D seats on each of them.
 */
function keepEqual<T>(prev: T, next: T): T {
  if (Object.is(prev, next)) return prev
  if (Array.isArray(prev) && Array.isArray(next)) {
    let same = prev.length === next.length
    const out = next.map((v: unknown, i) => {
      const kept = keepEqual(prev[i], v)
      if (kept !== prev[i]) same = false
      return kept
    })
    return (same ? prev : out) as T
  }
  if (isPlain(prev) && isPlain(next)) {
    const keys = Object.keys(next)
    let same = keys.length === Object.keys(prev).length
    const out: Record<string, unknown> = {}
    for (const k of keys) {
      const kept = keepEqual(prev[k], next[k])
      out[k] = kept
      if (kept !== prev[k] || !(k in prev)) same = false
    }
    return (same ? prev : out) as T
  }
  return next
}

function applyParty(party: Party | null) {
  if (party) warmHeads(party.members.map((m) => m.nickname))
  st().set({ party: keepEqual(st().party, party) })
}

export async function loadParty(): Promise<void> {
  if (!hasMillidaAccount()) return
  const seq = ++loadSeq
  const r = await api<PartyLoad>('/party')
  if (seq !== loadSeq || staleParty(st().party, r.party || null)) return
  const cur = st()
  cur.set({
    me: r.me || '',
    invites: keepEqual(cur.invites, Array.isArray(r.invites) ? r.invites : []),
    safety: keepEqual(cur.safety, r.safety || { ageBracket: null, newAccount: false }),
    loaded: true,
  })
  applyParty(r.party || null)
}

async function partyCall(path: string, body?: unknown): Promise<Party | null> {
  const seq = ++loadSeq
  const r = await api<PartyReply>('/party' + path, {
    method: 'POST',
    body: JSON.stringify(body ?? {}),
  })
  if (seq === loadSeq && !staleParty(st().party, r.party ?? null)) applyParty(r.party ?? null)
  return r.party ?? null
}

/** Each action reports its own failure in words and returns null; success is returned, never assumed. */
async function attempt<T>(run: () => Promise<T>, fallback: string, fix?: (e: unknown) => ToastAction | undefined): Promise<T | null> {
  try {
    return await run()
  } catch (e) {
    showToast(apiErrorText(e, fallback), 'error', undefined, fix?.(e))
    return null
  }
}

const OTHER_AGE_GROUP = /другой возрастной группы/i

function ageFix(e: unknown): ToastAction | undefined {
  if (!OTHER_AGE_GROUP.test(String((e as { message?: string } | null)?.message ?? e ?? ''))) return undefined
  return {
    label: st().safety.ageBracket ? t('Сменить возраст') : t('Указать возраст'),
    run: () => st().set({ ageOpen: true }),
  }
}

/**
 * Отказ службы, который касается только голоса пати («голосовой чат работает только
 * в публичной игре»). Это примечание, а не запрет: 17.11.2026 он обрывал запуск сборки
 * в пати. Игроку говорим как есть, а игра запускается.
 */
export const VOICE_ONLY = Symbol('party-voice-only')

/** Как `attempt`, но отказ про голос не останавливает запуск: вместо null приходит VOICE_ONLY. */
async function attemptGo<T>(run: () => Promise<T>, fallback: string): Promise<T | typeof VOICE_ONLY | null> {
  try {
    return await run()
  } catch (e) {
    if (voiceOnlyRefusal(e)) {
      showToast(apiErrorText(e, fallback))
      return VOICE_ONLY
    }
    showToast(apiErrorText(e, fallback), 'error')
    return null
  }
}

export const isLeader = (p: Party | null, me: string): boolean => !!p && !!me && p.leaderId === me

export const partyWithOthers = (p: Party | null): boolean => !!p && p.members.length > 1

export const createParty = () => attempt(() => partyCall(''), t('Не удалось собрать пати'))

/** Игрок сам вышел из пати: исчезнувшая пати после этого — не исключение. */
let ownLeave = false

export function takeOwnLeave(): boolean {
  const was = ownLeave
  ownLeave = false
  return was
}

export async function leaveParty(): Promise<void> {
  ownLeave = true
  try {
    await partyCall('/leave')
  } catch (e) {
    // The server may have already taken us out — a kick or a disband the lobby
    // had not caught up to. Resync, and when we really are still in a party a
    // genuine failure keeps us there and explains itself.
    await loadParty().catch(() => {})
    if (st().party) {
      ownLeave = false
      showToast(apiErrorText(e, t('Не удалось выйти из пати')), 'error')
      return
    }
  }
  // We asked to leave and the server removed us. `partyCall` drops its own
  // update when a 15s poll or a realtime refresh races its seq guard, which left
  // the figures standing and made the button look dead. Bump the guard so no
  // in-flight refresh can put the pre-leave party back, and clear it for certain.
  loadSeq++
  st().set({ party: null })
}

export const kickFromParty = (userId: string) => attempt(() => partyCall('/kick', { userId }), t('Не удалось исключить'))

export const promoteInParty = (userId: string) =>
  attempt(() => partyCall('/promote', { userId }), t('Не удалось передать лидерство'))

export const setPartyCapacity = (capacity: number) =>
  attempt(() => partyCall('/capacity', { capacity }), t('Не удалось изменить размер пати'))

export const setPartyTarget = (target: PartyTarget) =>
  attemptGo(() => partyCall('/target', { target }), t('Не удалось выбрать режим для пати'))

export const setPartyReady = (ready: boolean, have: PartyHave | null) =>
  attempt(() => partyCall('/ready', have ? { ready, have } : { ready }), t('Не удалось отметить готовность'))

export const sendPartyChat = (text: string) => attempt(() => partyCall('/chat', { text }), t('Сообщение не ушло'))

export const proposeToParty = (target: PartyTarget) =>
  attempt(() => partyCall('/propose', { target }), t('Не удалось предложить'))

export const answerPartyProposal = (id: string, yes: boolean) =>
  attempt(() => partyCall('/propose/answer', { id, yes }), t('Не удалось ответить'))

/** Открытые комнаты моей возрастной группы; своя в список не входит. */
export async function loadRooms(): Promise<PartyRoom[]> {
  const r = await api<{ rooms: PartyRoom[]; seeking?: { rooms?: number; people?: number } }>('/party/rooms')
  const people = Number(r?.seeking?.people)
  usePartyStore.setState({ seeking: Number.isFinite(people) && people > 0 ? Math.floor(people) : 0 })
  return Array.isArray(r?.rooms) ? r.rooms : []
}

/** Собрать комнату: объявить, куда идём, и открыть её для всех или только для своих. */
export const openRoom = (target: PartyTarget, open: boolean) =>
  attempt(() => partyCall('/room', { target, open }), t('Не удалось собрать комнату'))

export const closeRoom = () => attempt(() => partyCall('/room/close'), t('Не удалось закрыть комнату'))

export const joinRoom = (id: string) =>
  attempt(() => partyCall('/rooms/' + encodeURIComponent(id) + '/join'), t('Не удалось войти в комнату'))

export const startPartyLaunch = (addr: string | null) =>
  attemptGo(() => partyCall('/launch', addr ? { addr } : {}), t('Не удалось запустить пати'))

/** Полная пати у лидера раздвигается на одно место перед приглашением. */
async function makeSeat(): Promise<boolean> {
  const { party, me } = st()
  const seat = seatFor(party, me)
  if (seat === 'free') return true
  if (seat === 'full' || !party) {
    showToast(t('Пати заполнена'), 'error')
    return false
  }
  return (await setPartyCapacity(party.capacity + 1)) !== null
}

export async function inviteToParty(userId: string): Promise<boolean> {
  if (!st().party && !(await createParty())) return false
  if (!(await makeSeat())) return false
  const ok = await attempt(
    () => api('/party/invite', { method: 'POST', body: JSON.stringify({ userId }) }),
    t('Приглашение не ушло'),
  )
  return ok !== null
}

export async function partyInviteCode(): Promise<{ code: string; url: string; expiresAt: number } | null> {
  if (!st().party && !(await createParty())) return null
  if (!(await makeSeat())) return null
  return attempt(
    () => api<{ code: string; url: string; expiresAt: number }>('/party/code', { method: 'POST', body: '{}' }),
    t('Не удалось получить код'),
  )
}

export const joinPartyByCode = (raw: string) =>
  attempt(() => partyCall('/join', { code: normalizePartyCode(raw) }), t('Не удалось войти в пати'), ageFix)

export async function acceptPartyInvite(id: string): Promise<Party | null> {
  const party = await attempt(() => partyCall('/invites/' + encodeURIComponent(id) + '/accept'), t('Не удалось войти в пати'))
  st().set({ invites: st().invites.filter((i) => i.id !== id) })
  return party
}

export async function declinePartyInvite(id: string): Promise<void> {
  const ok = await attempt(
    () => api('/party/invites/' + encodeURIComponent(id) + '/decline', { method: 'POST', body: '{}' }),
    t('Не удалось отклонить'),
  )
  if (ok !== null) st().set({ invites: st().invites.filter((i) => i.id !== id) })
}

export async function setAgeBracket(ageBracket: AgeBracket): Promise<boolean> {
  const r = await attempt(
    () => api<{ ageBracket: AgeBracket }>('/party/safety', { method: 'POST', body: JSON.stringify({ ageBracket }) }),
    t('Не удалось сохранить возраст'),
  )
  if (!r) return false
  st().set({ safety: { ...st().safety, ageBracket: r.ageBracket } })
  return true
}

export type ReportReason = 'spam' | 'abuse' | 'cheating' | 'inappropriate' | 'scam' | 'other'
export type ReportContext = 'lfg' | 'party' | 'voice' | 'invite'

export async function reportPlayer(
  userId: string,
  reason: ReportReason,
  context: ReportContext,
  opts: { refId?: string; block?: boolean } = {},
): Promise<boolean> {
  const r = await attempt(
    () =>
      api('/party/report', {
        method: 'POST',
        body: JSON.stringify({ userId, reason, context, refId: opts.refId, block: !!opts.block }),
      }),
    t('Жалоба не отправилась'),
  )
  if (r === null) return false
  showToast(opts.block ? t('Жалоба отправлена, игрок заблокирован') : t('Жалоба отправлена'))
  if (opts.block) void loadParty().catch((e) => console.error('[party] reload', e))
  return true
}

let started = false

/** Server-side party survives restarts: the launcher restores it on start and follows pushes after. */
export function initParty(onChange: () => void): () => void {
  if (started) return () => {}
  started = true
  let last = Date.now()
  const refresh = () => {
    last = Date.now()
    void loadParty()
      .then(onChange)
      .catch((e) => console.error('[party] load', e))
  }
  refresh()
  if (import.meta.env.DEV) setDemoPartyPoke(refresh)
  const off = onRealtime('party', refresh)
  const timer = awakeInterval(() => {
    const busy = !!st().party || st().invites.length > 0
    const every = partyPollEveryMs(isRealtimeLive(), busy, document.hidden)
    if (every === null || Date.now() - last < every) return
    refresh()
  }, 5000, 60_000)
  return () => {
    started = false
    off()
    clearInterval(timer)
  }
}

/** Только счётчик «ищут» для бейджа в лобби: лёгкая ручка с кэшем на сервере, без списка комнат. */
export async function loadSeeking(): Promise<number> {
  const r = await api<{ people?: number }>('/party/seeking')
  const people = Number(r?.people)
  const n = Number.isFinite(people) && people > 0 ? Math.floor(people) : 0
  usePartyStore.setState({ seeking: n })
  return n
}

/** Размер пати для телеметрии: 0, если играем не в пати. */
export const partySizeNow = (): number => {
  const p = usePartyStore.getState().party
  return p && p.members.length > 1 ? p.members.length : 0
}

/** Счётчик «ищут» и комнаты на цель («Сегодня играем») одним лёгким запросом. */
export async function loadHere(key: string): Promise<void> {
  const r = await api<{
    people?: number
    here?: { rooms?: number; people?: number; roomId?: string; members?: PartyHere['members'] }
  }>('/party/seeking?target=' + encodeURIComponent(key))
  const people = Number(r?.people)
  const h = r?.here
  const rooms = Number(h?.rooms)
  usePartyStore.setState({
    seeking: Number.isFinite(people) && people > 0 ? Math.floor(people) : 0,
    here:
      h && Number.isFinite(rooms) && rooms > 0
        ? {
            key,
            rooms: Math.floor(rooms),
            people: Math.max(1, Math.floor(Number(h.people) || 1)),
            roomId: h.roomId || null,
            members: Array.isArray(h.members) ? h.members.slice(0, 4) : [],
          }
        : null,
  })
}

/** «Найти компанию»: сесть в открытую комнату на цель или открыть свою и ждать. */
export async function quickParty(target: PartyTarget): Promise<{ party: Party | null; joined: boolean } | null> {
  const seq = ++loadSeq
  return attempt(async () => {
    const r = await api<PartyReply & { joined?: boolean }>('/party/quick', { method: 'POST', body: JSON.stringify({ target }) })
    if (seq === loadSeq && !staleParty(st().party, r.party ?? null)) applyParty(r.party ?? null)
    usePartyStore.setState({ here: null })
    return { party: r.party ?? null, joined: !!r.joined }
  }, t('Не удалось найти компанию'))
}

/** Ссылка-приглашение в пати: копируется в буфер. */
export async function copyPartyLink(): Promise<boolean> {
  const r = await partyInviteCode()
  if (!r) return false
  if (await copyText(r.url)) {
    showToast(t('Ссылка скопирована'))
    return true
  }
  showToast(t('Не удалось скопировать'), 'error')
  return false
}
