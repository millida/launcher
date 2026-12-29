// List of launcher accounts (nickname, type, uuid) and the chosen active one. The core owns it (accounts.json, so the game's
// account menu can read and change it while this window is unloaded); localStorage (m-accounts, m-active) is this window's
// copy for its synchronous readers, and every change here goes to the core. No tokens here:
// they are in the core store. On logout the core deletes the session (msSessionForget).
import { playAsNick, type PlayProfile } from './playAs'
import { create } from 'zustand'
import { hasTauri } from '../ipc/tauri'
import { accountsLoad, accountsSync, msSessionForget } from '../ipc/commands'
import { hasAccountSession, refreshSessionState } from '../lib/secure'
import { writePref } from '../lib/prefs'

export interface Account {
  id: string
  nick: string
  kind: string
  uuid?: string
  xuid?: string
  avatar?: string
  /// Из какого скина нарисовано лицо: по нему видно, что оно устарело.
  avatarFrom?: string
  balance?: number
  exp?: number
}

type AccountInput = Partial<Account> & { nick: string; kind: string }

/// Faces drawn before 05.10.2026 came off a GPU canvas, which after a GPU crash
/// returns white pixels; only faces carrying this mark were drawn on the CPU.
export const HEAD_FROM_CPU = 'cpu:'

const isHeadAvatar = (v?: string, from?: string): boolean =>
  !!v && v.startsWith('data:image/') && !!from && from.startsWith(HEAD_FROM_CPU)

export const isMillidaKind = (kind: string) => kind === 'millida' || kind === 'tg'

/// A licence or an offline nick is what the first-run screen offers to play with,
/// so such an account opens the launcher without a Millida sign-in.
export const isGameAccountKind = (kind: string) => kind === 'microsoft' || kind === 'offline'

function readAccounts(): Account[] {
  try {
    const list = JSON.parse(localStorage.getItem('m-accounts') || 'null') || []
    return Array.isArray(list)
      ? list.map((a: Account & { token?: string }) => {
          const { token: _drop, avatar, avatarFrom, ...rest } = a
          return (isHeadAvatar(avatar, avatarFrom) ? { ...rest, avatar, avatarFrom } : rest) as Account
        })
      : []
  } catch {
    return []
  }
}

function persist(list: Account[]) {
  const clean = list.map((a) => (isHeadAvatar(a.avatar, a.avatarFrom) ? a : { ...a, avatar: undefined, avatarFrom: undefined }))
  const json = JSON.stringify(clean)
  localStorage.setItem('m-accounts', json)
  // И на диск ядра (lib/prefs): хранилище вебвью и хранилище токенов живут в разных папках, и
  // чистильщики стирали первое — лаунчер «забывал» аккаунт при живой сессии (04.11.2026).
  // Лица в копии нет: это самая длинная часть строки, и лаунчер рисует его заново.
  writePref('m-accounts-backup', JSON.stringify(clean.map(({ avatar: _avatar, avatarFrom: _from, ...row }) => row)))
}

function readActive(): string {
  return localStorage.getItem('m-active') || ''
}

/// A row as the core keeps it: no face (the longest part, drawn again here), the core cuts the rest down to its whitelist.
export const coreRows = (list: Account[]): Omit<Account, 'avatar' | 'avatarFrom'>[] =>
  list.map(({ avatar: _avatar, avatarFrom: _from, ...row }) => row)

// Writes reach the core one after another: two quick changes must not land in reverse.
let coreQueue: Promise<void> = Promise.resolve()

function syncCore(list: Account[], active: string) {
  if (!hasTauri()) return
  const rows = coreRows(list)
  coreQueue = coreQueue
    .then(() => accountsSync(rows, active))
    .catch((e: unknown) => console.warn('[accounts] the core did not take the list', e))
}

export interface CoreBook {
  accounts: Account[]
  active: string
}

/// Which list this window runs on after it starts. The core's list is the source: a row the game removed must not come back from an
/// old copy here. Only when the core has no list yet (the first start after the update) or an empty one while this copy
/// has accounts (a hand-over that never landed) does this copy go to the core, so nobody loses an account.
export function adoptCoreBook(
  core: CoreBook | null | undefined,
  local: { list: Account[]; active: string },
): { list: Account[]; active: string; push: boolean } {
  const rows = core && Array.isArray(core.accounts) ? core.accounts.filter((a) => a && a.id && a.nick && a.kind) : null
  if (!rows || (!rows.length && local.list.length)) return { list: local.list, active: local.active, push: local.list.length > 0 }
  const mine = new Map(local.list.map((a) => [a.id, a]))
  const list = rows.map((row) => {
    const had = mine.get(row.id)
    // The face is drawn here and never stored in the core: keep it while it is still the same player.
    return had && had.nick === row.nick && isHeadAvatar(had.avatar, had.avatarFrom) ? { ...row, avatar: had.avatar, avatarFrom: had.avatarFrom } : row
  })
  const active = list.some((a) => a.id === core!.active) ? core!.active : (list[0]?.id ?? '')
  return { list, active, push: false }
}

/// The Millida session lives in one vault slot for the whole launcher, so a second
/// sign-in replaces the first one instead of adding to it. Rows written before that
/// was enforced still sit in storage: they all point at the current session and show
/// its nick, so the list reads as the same account twice.
function collapseMillida(list: Account[], active: string): { list: Account[]; active: string } {
  const millida = list.filter((a) => isMillidaKind(a.kind))
  if (millida.length < 2) return { list, active }
  const keep = millida.find((a) => a.id === active) || millida[millida.length - 1]
  const next = list.filter((a) => !isMillidaKind(a.kind) || a.id === keep.id)
  return { list: next, active: list.some((a) => a.id === active) && !next.some((a) => a.id === active) ? keep.id : active }
}

const RETIRED_ELYBY = 'elyby'

/// Ely.by sign-in is gone from the launcher. Its rows become offline nicks instead
/// of vanishing: the player keeps the name they played under and Play keeps working,
/// while the core has no way left to use the stored Ely.by session.
export function retireElyby(list: Account[], active: string): { list: Account[]; active: string; retired: string[] } {
  const retired: string[] = []
  const next: Account[] = []
  let current = active
  for (const a of list) {
    if (a.kind !== RETIRED_ELYBY) {
      next.push(a)
      continue
    }
    retired.push(a.id)
    const twin = list.find((x) => x.kind === 'offline' && x.nick === a.nick)
    if (twin) {
      if (current === a.id) current = twin.id
      continue
    }
    next.push({ id: a.id, nick: a.nick, kind: 'offline', avatar: a.avatar, avatarFrom: a.avatarFrom })
  }
  return { list: next, active: current, retired }
}

/// Guest mode is gone (owner 27.10.2026): the launcher needs a Millida sign-in. "Play as
/// guest" rows from earlier versions are dropped, or they would linger in the account list.
export const dropGuests = (list: Account[]): Account[] => list.filter((a) => a.kind !== 'guest')

export function loadState(): { list: Account[]; active: string } {
  const stored = readAccounts()
  const migrated = retireElyby(dropGuests(stored), readActive())
  const state = collapseMillida(migrated.list, migrated.active)
  if (migrated.retired.length || state.list.length !== stored.length) {
    persist(state.list)
    localStorage.setItem('m-active', state.active)
  }
  if (migrated.retired.length && hasTauri())
    for (const id of migrated.retired)
      void msSessionForget(id).catch((e: unknown) => console.warn('[accounts] stale Ely.by session was not removed', e))
  return state
}

interface AccountsState {
  list: Account[]
  active: string
  setActive: (id: string) => void
  add: (a: AccountInput) => Account
  remove: (id: string) => void
  save: (list: Account[]) => void
}

const initial = loadState()

export const useAccounts = create<AccountsState>((set, get) => ({
  list: initial.list,
  active: initial.active,
  setActive: (id) => {
    localStorage.setItem('m-active', id)
    set({ active: id })
    syncCore(get().list, id)
  },
  add: (input) => {
    const l = get().list.slice()
    const acc: Account = { ...(input as Account) }
    acc.id = acc.id || 'acc' + Date.now() + Math.floor(Math.random() * 1000)
    const i = isMillidaKind(acc.kind)
      ? l.findIndex((x) => isMillidaKind(x.kind))
      : l.findIndex((x) => x.nick === acc.nick && x.kind === acc.kind)
    if (i >= 0) {
      // A Millida row is replaced, not merged: keeping the previous balance, avatar
      // or uuid would show one user's facts under another user's login.
      l[i] = isMillidaKind(acc.kind) ? { ...acc, id: l[i].id } : Object.assign(l[i], acc)
      acc.id = l[i].id
    } else {
      l.push(acc)
    }
    // Вход в Millida не меняет того, кто играет.
    const player = isMillidaKind(acc.kind) ? l.find((x) => x.id === get().active && isGameAccountKind(x.kind)) : undefined
    const active = player?.id ?? acc.id
    persist(l)
    localStorage.setItem('m-active', active)
    set({ list: l, active })
    syncCore(l, active)
    return acc
  },
  remove: (id) => {
    const l = get().list.filter((a) => a.id !== id)
    if (hasTauri())
      void msSessionForget(id)
        .catch(() => {})
        .then(() => refreshSessionState())
    persist(l)
    let active = get().active
    if (active === id) {
      active = (l[0] && l[0].id) || ''
      localStorage.setItem('m-active', active)
    }
    set({ list: l, active })
    syncCore(l, active)
  },
  save: (list) => {
    persist(list)
    set({ list: list.slice() })
    syncCore(list, get().active)
  },
}))

/**
 * The core's list becomes this window's (see adoptCoreBook). Called at start before anything reads the accounts, and by the
 * core's `accounts:changed` when the game adds, removes or switches an account. Never fails: without a core nothing changes.
 * `book` is given by the event; without it the core is asked.
 */
export async function hydrateAccountsFromCore(book?: CoreBook | null): Promise<boolean> {
  if (!hasTauri()) return false
  let core = book
  if (core === undefined) {
    try {
      core = (await accountsLoad()) as CoreBook | null
    } catch (e) {
      console.warn('[accounts] the core list was not read', e)
      return false
    }
  }
  const { list, active } = useAccounts.getState()
  const next = adoptCoreBook(core, { list, active })
  if (next.push) {
    syncCore(next.list, next.active)
    return false
  }
  if (JSON.stringify(coreRows(next.list)) === JSON.stringify(coreRows(list)) && next.active === active) return false
  // The copy follows the core; the core already has this list, so nothing is sent back.
  persist(next.list)
  localStorage.setItem('m-active', next.active)
  useAccounts.setState({ list: next.list, active: next.active })
  return true
}

/**
 * Список аккаунтов пропал из вебвью, а копия на диске есть — вернуть её (зови после hydratePrefs).
 * Копия повторяет каждое сохранение, удаления тоже, поэтому убранный аккаунт не воскресает.
 */
export function restoreAccounts(): boolean {
  if (useAccounts.getState().list.length) return false
  try {
    const saved = JSON.parse(localStorage.getItem('m-accounts-backup') || 'null')
    if (!Array.isArray(saved) || !saved.length) return false
    localStorage.setItem('m-accounts', JSON.stringify(saved))
    const state = loadState()
    if (!state.list.length) return false
    localStorage.setItem('m-active', state.active || state.list[0].id)
    useAccounts.setState({ list: state.list, active: state.active || state.list[0].id })
    return true
  } catch {
    return false
  }
}

/**
 * Профиль Millida известен: кто играл под аккаунтом Millida, дальше играет офлайн-ником с тем же именем и UUID (playAs).
 * Зовёт gameNick после ответа службы; новичку ник даёт его первый экран, поэтому в сеансе первого входа не переносим.
 */
let newcomer = false
export const holdPlayer = () => void (newcomer = true)
export function settlePlayer(p: PlayProfile): void {
  const { list, active } = useAccounts.getState()
  if (newcomer && !list.some((a) => isGameAccountKind(a.kind))) return
  const next = playAsNick(list, active, p, () => 'acc' + Date.now() + Math.floor(Math.random() * 1000))
  if (!next) return
  persist(next.list)
  localStorage.setItem('m-active', next.active)
  useAccounts.setState(next)
  syncCore(next.list, next.active)
}

export function getAccount(): Account | null {
  const { list, active } = useAccounts.getState()
  if (!list.length) return null
  return list.find((a) => a.id === active) || list[0]
}

/**
 * Чей образ на экране. Строка Millida сохраняет id при входе другим пользователем (add), поэтому
 * одного id мало: кэши образа показали бы новому игроку вещи и uuid прежнего.
 */
export function lookOwner(account: Account | null = getAccount()): string {
  return account ? account.id + ':' + account.nick : ''
}

export function needsMillidaExit(list: Account[], signedIn: boolean): boolean {
  return signedIn && !list.some((a) => isMillidaKind(a.kind))
}

export function getMillidaAccount(): Account | null {
  const { list } = useAccounts.getState()
  return list.find((a) => isMillidaKind(a.kind)) || null
}

/**
 * Кто я на Millida: ник вошедшего аккаунта, а не строка, под которой сейчас играют. С офлайн-ником «sixseven67» активным
 * профиль chief01 подписывался чужим именем (владелец 26.12.2026). Без входа — активная строка.
 */
export function ownNick(signedIn: boolean, accountNick = ''): string {
  return (signedIn && (accountNick || getMillidaAccount()?.nick)) || getAccount()?.nick || ''
}

/// The Millida game profile carries its own name, and the game uses that one — the site
/// login is not the in-game nick. Read from cache so callers stay synchronous.
export const GAME_NICK_KEY = 'm-game-nick'

/// The public profile lives at /u/<publicSlug>, and that slug is not the nick:
/// it can be taken, renamed or missing entirely when the profile is hidden.
export const PROFILE_SLUG_KEY = 'm-profile-slug'

/// Which user the cached game nick and profile slug belong to, so a sign-in with a
/// different Millida account is told apart from a renamed one.
export const MILLIDA_USER_KEY = 'm-millida-uid'

export function profileSlug(): string {
  const a = getAccount()
  if (!a || !(isMillidaKind(a.kind) || (!!getMillidaAccount() && a.kind === 'offline' && a.nick === millidaGameNick()))) return ''
  return localStorage.getItem(PROFILE_SLUG_KEY) || ''
}

export function effectiveNick(): string {
  const a = getAccount()
  if (a && isMillidaKind(a.kind)) {
    const game = localStorage.getItem(GAME_NICK_KEY) || ''
    if (game) return game
  }
  return (a && a.nick) || 'Player' + Math.floor(Math.random() * 9999)
}

export type LaunchAuthKind = 'offline' | 'microsoft' | 'millida'

const OFFLINE_NICK = /^[A-Za-z0-9_]{3,16}$/

export const isOfflineNick = (nick: string): boolean => OFFLINE_NICK.test(nick)

export const millidaGameNick = (): string => localStorage.getItem(GAME_NICK_KEY) || ''

/// While a Millida login is present an offline account is created under the
/// Millida profile name: that name is held by the account on the server, and a
/// launch under it can carry the Millida session into servers with Millida sign-in.
export function pinnedOfflineNick(millidaSession: boolean, profileNick: string): string {
  return millidaSession && isOfflineNick(profileNick) ? profileNick : ''
}

/// A Millida session names the player after the Millida profile, so an offline
/// account takes it only when its nick is exactly that name: the offline UUID is
/// derived from the exact spelling, and a new profile's UUID is that same one.
/// Any other offline nick starts plain offline and keeps its own name.
/// A server that checks sessions only against our Yggdrasil turns away a licence
/// and an offline nick alike, so its build always starts on the Millida session.
export function launchAuthKind(acc: Account | null, millidaSession: boolean, millidaOnly = false, profileNick = ''): LaunchAuthKind {
  if (millidaOnly) return millidaSession ? 'millida' : 'offline'
  if (acc && acc.kind === 'microsoft') return 'microsoft'
  if (acc && acc.kind === 'offline') return millidaSession && !!profileNick && acc.nick === profileNick ? 'millida' : 'offline'
  if (acc && !isMillidaKind(acc.kind)) return 'offline'
  return millidaSession ? 'millida' : 'offline'
}

export function hasLicenseSession(a: Account): boolean {
  return hasAccountSession(a.id)
}

// Refresh ahead of real expiry: a token this close to the edge dies mid-launch.
const MS_TOKEN_SKEW_MS = 5 * 60 * 1000

/// `ahead` — renew earlier than the usual margin (the lobby renews a token that ends within ten minutes, so a
/// token with seven left must not count as fresh there).
export function msTokenFresh(a: Account, ahead = 0): boolean {
  return hasAccountSession(a.id) && !!a.exp && a.exp - Date.now() > Math.max(MS_TOKEN_SKEW_MS, ahead)
}

export function msTokenExpired(a: Account): boolean {
  return hasAccountSession(a.id) && !!a.exp && a.exp - Date.now() <= MS_TOKEN_SKEW_MS
}

localStorage.removeItem('m-nick-override')

if (!useAccounts.getState().list.length) {
  try {
    const old = JSON.parse(localStorage.getItem('m-account') || 'null')
    if (old && old.nick) useAccounts.getState().add(old)
  } catch {}
}
