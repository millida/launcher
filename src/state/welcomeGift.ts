import { useEffect } from 'react'
import { create } from 'zustand'
import { hasMillidaAccount } from '../lib/api'
import { claimWelcome, loadWelcome, type ItemRef, type WelcomeGift } from '../lib/rubies'
import { onRealtime, onRealtimeCatchUp } from '../lib/realtime'
import { backoffDelayMs } from '../lib/net/backoff'
import { trackFailure } from '../lib/telemetry'
import { MILLIDA_USER_KEY, getMillidaAccount, lookOwner, useAccounts } from './accounts'
import { useAuth, useHasMillida } from './auth'
import { millidaEver } from './onboarding'

/**
 * Подарок новичку — «Ангельский нимб», первая вещь в лаунчере. Игрок забирает его сам в магазине и так
 * узнаёт, где магазин (владелец 23.12.2026). Забран или нет, решает служба (`claimed`): другой компьютер
 * и перезапуск видят то же. Не забрал в первый день — служба выдаёт сама со второго.
 */
export const WELCOME_CODE = 'ANGEL_HALO'
/** Рендер лежит в лаунчере: слайд и плашка целы без сети и без входа. */
export const WELCOME_ART = '/lobby/halo@2x.webp'

const RETRY_BASE_MS = 15_000
const RETRY_MAX = 4

/** asking — ответа ещё нет; ready — ждёт игрока; gone — забран, уже был или вещи нет в каталоге; failed — служба не ответила. */
export type GiftStatus = 'asking' | 'ready' | 'gone' | 'failed'
/** Что показывать: claim — «Забрать», login — «Забрать» через вход, wait — ещё не знаем, none — ничего. */
export type GiftPhase = 'claim' | 'login' | 'wait' | 'none'

export function giftPhase(s: { signedIn: boolean; everHad: boolean; status: GiftStatus }): GiftPhase {
  // Вышедший из аккаунта игрок не новичок: подарок у него либо забран, либо вернётся вместе со входом.
  if (!s.signedIn) return s.everHad ? 'none' : 'login'
  if (s.status === 'ready') return 'claim'
  return s.status === 'asking' ? 'wait' : 'none'
}

export const statusOf = (r: WelcomeGift | null | undefined): GiftStatus => (r?.item && !r.claimed ? 'ready' : 'gone')

export type ClaimResult =
  /** Вещь выдана этим нажатием. */
  | { kind: 'granted'; item: ItemRef; equipped: boolean }
  /** Вещь уже была: забрали на другом компьютере или выдала служба. */
  | { kind: 'owned' }
  /** Вещи нет в каталоге: выдавать нечего. */
  | { kind: 'missing' }
  | { kind: 'failed'; error: unknown }

interface WelcomeState {
  /** Игрок, к которому относится ответ: '' — без аккаунта Millida. */
  owner: string
  status: GiftStatus
  busy: boolean
  load: () => Promise<void>
  /** null — нажатие лишнее: предыдущее ещё в пути, забирать нечего или сменился аккаунт. */
  claim: () => Promise<ClaimResult | null>
}

function userId(): string {
  try {
    return localStorage.getItem(MILLIDA_USER_KEY) || ''
  } catch {
    return ''
  }
}

const memKey = (owner: string) => 'm-welcome-gift:' + owner

/**
 * Забранное не возвращается, поэтому помнится на этом компьютере: старожил не спрашивает службу каждый запуск.
 * Только под номером игрока со службы: по записи аккаунта лаунчера чужой подарок сошёл бы за свой.
 */
function remembered(owner: string): boolean {
  try {
    return owner === userId() && localStorage.getItem(memKey(owner)) === '1'
  } catch {
    return false
  }
}
function remember(owner: string) {
  try {
    if (owner === userId()) localStorage.setItem(memKey(owner), '1')
  } catch {}
}

const currentOwner = (): string => (hasMillidaAccount() ? userId() || getMillidaAccount()?.id || 'signed' : '')

/** Нимб уже надет службой: лобби, магазин и «Мои вещи» перечитывают образ. */
function wornByServer() {
  void Promise.all([import('../lib/lookHint'), import('../lib/gameProfile')])
    .then(([{ forgetWorn }, { bumpLook }]) => {
      forgetWorn(lookOwner())
      bumpLook()
      window.dispatchEvent(new CustomEvent('m-worn-changed'))
    })
    .catch(() => {})
}

const fresh = (owner: string): Pick<WelcomeState, 'owner' | 'status' | 'busy'> => ({
  owner,
  status: owner && remembered(owner) ? 'gone' : 'asking',
  busy: false,
})

let asking: Promise<void> | null = null
let failures = 0
let retry: ReturnType<typeof setTimeout> | undefined

export const useWelcomeGift = create<WelcomeState>((set, get) => ({
  ...fresh(currentOwner()),
  load: () => {
    const { owner, status, busy } = get()
    if (!owner || status === 'gone' || busy) return Promise.resolve()
    if (asking) return asking
    clearTimeout(retry)
    const run = loadWelcome()
      .then((r) => {
        if (get().owner !== owner || get().busy) return
        failures = 0
        const next = statusOf(r)
        if (r?.claimed) remember(owner)
        const was = get().status
        if (was === next) return
        set({ status: next })
        if (was === 'ready' && r?.claimed) wornByServer()
      })
      .catch((e) => {
        if (get().owner !== owner) return
        trackFailure('welcome_claim', e, { provider: 'millida', step: 'load' })
        // Подарок, который уже на экране, от сбоя не прячем; неизвестный — не показываем и спрашиваем ещё.
        if (get().status === 'asking') set({ status: 'failed' })
        if (++failures <= RETRY_MAX) retry = setTimeout(() => void get().load(), backoffDelayMs(failures, { baseMs: RETRY_BASE_MS }))
      })
      .finally(() => {
        if (asking === run) asking = null
      })
    asking = run
    return run
  },
  claim: async () => {
    const { owner, status, busy } = get()
    if (!owner || busy || status !== 'ready') return null
    set({ busy: true })
    const same = () => get().owner === owner
    const done = (r: WelcomeGift, granted: boolean): ClaimResult => {
      if (r.claimed) remember(owner)
      set({ status: 'gone', busy: false })
      if (r.claimed) wornByServer()
      if (!r.item || !r.claimed) return { kind: 'missing' }
      return granted ? { kind: 'granted', item: r.item, equipped: !!r.equipped } : { kind: 'owned' }
    }
    try {
      const r = await claimWelcome()
      return same() ? done(r, !!r.granted) : null
    } catch (error) {
      if (!same()) return null
      trackFailure('welcome_claim', error, { provider: 'millida', step: 'claim' })
      // Ответ мог потеряться по дороге назад: вещь выдана, а лаунчер видит ошибку. Спрашиваем службу один раз.
      const after = await loadWelcome().catch(() => null)
      if (!same()) return null
      if (after?.item && after.claimed) return done(after, true)
      set({ busy: false })
      return { kind: 'failed', error }
    }
  },
}))

let watching = false

/** Следит за сменой аккаунта, чужой выдачей (другой ПК, служба со второго дня) и возвратом сети. */
export function watchWelcomeGift(): void {
  if (watching) return
  watching = true
  const sync = () => {
    const owner = currentOwner()
    if (owner === useWelcomeGift.getState().owner) return
    clearTimeout(retry)
    asking = null
    failures = 0
    useWelcomeGift.setState(fresh(owner))
    void useWelcomeGift.getState().load()
  }
  useAuth.subscribe(sync)
  useAccounts.subscribe(sync)
  sync()
  const ask = () => void useWelcomeGift.getState().load()
  onRealtime('account', ask)
  onRealtimeCatchUp(ask)
  ask()
}

export function useGiftPhase(): GiftPhase {
  useEffect(watchWelcomeGift, [])
  const signedIn = useHasMillida()
  const status = useWelcomeGift((s) => (s.owner ? s.status : 'asking'))
  return giftPhase({ signedIn, everHad: millidaEver(), status })
}
