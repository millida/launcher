// Microsoft login by device code: the launcher shows a code, you type it at microsoft.com/link. The launcher never sees the password.
// The core keeps the Microsoft token (msDevice*/msSession* commands). The UI gets only the nickname and uuid.
import { create } from 'zustand'
import { hasTauri } from '../ipc/tauri'
import { msDevicePoll, msDeviceStart, msSessionCommit, msSessionRefresh, msSessionValidate, openUrl } from '../ipc/commands'
import { getAccount, hasLicenseSession, msTokenFresh, useAccounts } from './accounts'
import type { Account } from './accounts'
import { showToast } from './ui'
import { enterApp } from '../lib/session'
import { refreshSessionState } from '../lib/secure'
import { copyText } from '../lib/clipboard'
import { copyLink } from '../lib/links'
import { apiErrorText } from '../lib/apiError'
import { track, trackFailure } from '../lib/telemetry'
import { t } from '../i18n'
import { CORE_NO_CONNECTION } from '../lib/coreErrors'

interface MsLoginState {
  busy: boolean
  userCode: string
  verifyUrl: string
  hint: string
  /** Page that fixes the failure shown in `hint` (profile, family, age check), if there is one. */
  fixUrl: string
  fixLabel: string
  /** Grows with every finished sign-in: the same licence again does not change the list. */
  done: number
  set: (patch: Partial<MsLoginState>) => void
}

const MS_VERIFY_URL = 'https://www.microsoft.com/link'
const MAX_POLL_NET_FAILS = 6

export const useMsLogin = create<MsLoginState>((set) => ({
  busy: false,
  userCode: '',
  verifyUrl: '',
  hint: '',
  fixUrl: '',
  fixLabel: '',
  done: 0,
  set: (patch) => set(patch as MsLoginState),
}))

let pollTimer: ReturnType<typeof setTimeout> | null = null
let flowSeq = 0

/** The page that fixes a refusal, keyed by the opening of the core's text (microsoft.rs). */
export function msFixFor(text: string): { url: string; label: string } | null {
  if (text.startsWith('На аккаунте нет профиля Java')) return { url: 'https://www.minecraft.net/msaprofile/mygames/editprofile', label: t('Создать профиль') }
  if (text.startsWith('На этом аккаунте Microsoft нет Minecraft')) return { url: 'https://www.minecraft.net/store/minecraft-java-bedrock-edition-pc', label: t('Где взять игру') }
  if (text.startsWith('У этого аккаунта Microsoft нет профиля Xbox')) return { url: 'https://www.minecraft.net/msaprofile/mygames/editprofile', label: t('Создать профиль') }
  if (text.startsWith('Детский аккаунт Microsoft')) return { url: 'https://account.microsoft.com/family', label: t('Открыть семью') }
  if (text.startsWith('Аккаунту нужна проверка возраста')) return { url: 'https://www.xbox.com/', label: t('Открыть Xbox') }
  return null
}

function reset(hint?: string) {
  flowSeq++
  if (pollTimer) clearTimeout(pollTimer)
  pollTimer = null
  const fix = hint ? msFixFor(hint) : null
  useMsLogin.getState().set({ busy: false, userCode: '', verifyUrl: '', hint: hint || '', fixUrl: fix?.url || '', fixLabel: fix?.label || '' })
}

export function openMsFixPage() {
  const url = useMsLogin.getState().fixUrl
  if (!url) return
  if (hasTauri()) openUrl(url)
  else window.open(url, '_blank')
}

export function cancelMsLogin() {
  reset()
}

export function openMsVerifyPage() {
  const url = useMsLogin.getState().verifyUrl || MS_VERIFY_URL
  if (hasTauri()) openUrl(url)
  else window.open(url, '_blank')
}

export function copyMsVerifyLink() {
  void copyLink(useMsLogin.getState().verifyUrl || MS_VERIFY_URL)
}

export async function copyMsCode() {
  const code = useMsLogin.getState().userCode
  if (!code) {
    showToast(t('Код ещё не пришёл — подожди пару секунд'))
    return
  }
  showToast((await copyText(code)) ? t('Код скопирован: {code}', { code }) : t('Скопируй код вручную: {code}', { code }))
}

const maskNick = (e: unknown, nick: string) => (nick ? String(e).split(nick).join('<nick>') : String(e))

// Microsoft refuses a device code it already redeemed or dropped; only a fresh code can finish the sign-in.
const SPENT_DEVICE_CODE = /AADSTS70000\b/

export async function startMsLogin(afterSpentCode = false) {
  const s = useMsLogin.getState()
  if (s.busy) {
    openMsVerifyPage()
    return
  }
  if (!hasTauri()) {
    showToast(t('Вход по лицензии доступен только в приложении лаунчера'), 'error')
    return
  }
  s.set({ busy: true, hint: t('Запрашиваем код у Microsoft…') })
  const flow = ++flowSeq
  let init
  try {
    try {
      init = await msDeviceStart()
    } catch (e) {
      if (!String(e).startsWith(CORE_NO_CONNECTION)) throw e
      await new Promise((r) => setTimeout(r, 1500))
      init = await msDeviceStart()
    }
  } catch (e) {
    if (flow !== flowSeq) return
    trackFailure('login', e, { provider: 'microsoft', step: 'start' })
    reset(apiErrorText(e, t('Microsoft не ответила — повтори попытку')))
    showToast('Microsoft: ' + apiErrorText(e, t('нет ответа')), 'error')
    return
  }
  if (flow !== flowSeq) return
  const url = init.verification_uri || MS_VERIFY_URL
  useMsLogin.getState().set({
    userCode: init.user_code,
    verifyUrl: url,
    hint: afterSpentCode
      ? t('Microsoft не приняла прошлый код — введи новый код на странице Microsoft.')
      : t('Введи код на странице Microsoft и подтверди вход.'),
  })
  openMsVerifyPage()
  void copyText(init.user_code).then((copied) => {
    if (!copied || useMsLogin.getState().userCode !== init.user_code) return
    useMsLogin.getState().set({ hint: t('Код скопирован — вставь его на странице Microsoft и подтверди вход.') })
  })

  const intervalMs = Math.max(2, init.interval || 5) * 1000
  const deadline = Date.now() + 15 * 60 * 1000
  let netFails = 0

  const poll = async () => {
    if (flow !== flowSeq) return
    if (Date.now() > deadline) {
      reset(t('Время вышло — начни вход заново.'))
      return
    }
    let r
    try {
      r = await msDevicePoll(init.device_code)
      netFails = 0
    } catch (e) {
      if (flow !== flowSeq) return
      // Обрыв соединения посреди ожидания не должен убивать вход: код устройства жив 15 минут.
      if (String(e).startsWith(CORE_NO_CONNECTION) && ++netFails <= MAX_POLL_NET_FAILS) {
        trackFailure('login', e, { provider: 'microsoft', step: 'poll_retry', attempt: netFails })
        pollTimer = setTimeout(() => void poll(), intervalMs)
        return
      }
      trackFailure('login', e, { provider: 'microsoft', step: 'poll', after_spent: afterSpentCode })
      if (SPENT_DEVICE_CODE.test(String(e)) && !afterSpentCode) {
        reset()
        void startMsLogin(true)
        return
      }
      reset(String(e))
      showToast('Microsoft: ' + e, 'error')
      return
    }
    if (flow !== flowSeq) return
    if (r.status === 'pending') {
      pollTimer = setTimeout(() => void poll(), intervalMs)
      return
    }
    const acc = useAccounts.getState().add({
      nick: r.nick,
      kind: 'microsoft',
      uuid: r.uuid,
      xuid: r.xuid,
      exp: expiresAt(r.expires_in),
    })
    try {
      await msSessionCommit(init.device_code, acc.id)
    } catch (e) {
      useAccounts.getState().remove(acc.id)
      trackFailure('login', maskNick(e, r.nick), { provider: 'microsoft', step: 'commit' })
      reset(String(e))
      showToast('Microsoft: ' + e, 'error')
      return
    }
    await refreshSessionState()
    reset()
    useMsLogin.getState().set({ done: useMsLogin.getState().done + 1 })
    enterApp()
    track('account_link', { kind: 'microsoft' })
    showToast(t('Лицензия подключена: {nick}', { nick: r.nick }))
  }
  pollTimer = setTimeout(() => void poll(), intervalMs)
}

// Identifies a live licensed session. The token behind it stays in the core.
export interface MsAuth {
  id: string
  uuid: string
  xuid: string
}

const expiresAt = (seconds?: number) => Date.now() + Math.max(60, seconds || 86400) * 1000

function patchAccount(id: string, patch: Partial<Account>) {
  const st = useAccounts.getState()
  st.save(st.list.map((x) => (x.id === id ? { ...x, ...patch } : x)))
}

function authOf(a: Account): MsAuth {
  return { id: a.id, uuid: a.uuid || '', xuid: a.xuid || '' }
}

async function refreshMsAccount(a: Account): Promise<MsAuth | null> {
  let r
  try {
    r = await msSessionRefresh(a.id)
  } catch {
    // Microsoft unreachable: the stored session stays as it is.
    return null
  }
  if (r.status === 'relogin') {
    patchAccount(a.id, { exp: 0 })
    await refreshSessionState()
    return null
  }
  if (r.status !== 'ok') return null
  const patch: Partial<Account> = { exp: expiresAt(r.expires_in) }
  if (r.nick) patch.nick = r.nick
  if (r.uuid) patch.uuid = r.uuid
  if (r.xuid) patch.xuid = r.xuid
  patchAccount(a.id, patch)
  await refreshSessionState()
  return { id: a.id, uuid: r.uuid || a.uuid || '', xuid: r.xuid || a.xuid || '' }
}

// Past this the launch goes on with the stored token. Without a network the
// renewal hangs on connect timeouts for a minute and more, and the game itself
// says so if the session is refused.
const RENEW_WAIT_MS = 6000

function withinRenewWait<T>(work: Promise<T>): Promise<T | 'late'> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), RENEW_WAIT_MS)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

// A present token is not enough: MC tokens last a day while the launcher can sit
// in the tray for longer, and the game would then fail joinServer with 401.
//
// `ahead`: renew a token that ends within this many ms, not only within the usual five minutes. The lobby asks for ten:
// asked with the usual margin, a token with seven minutes left counted as fresh and the renewal did nothing (Н3).
export async function ensureMsAuth(acc?: Account | null, ahead = 0): Promise<MsAuth | null> {
  const a = acc || getAccount()
  if (!a || a.kind !== 'microsoft' || !hasTauri()) return null
  if (msTokenFresh(a, ahead)) return authOf(a)
  // The renewal is not cancelled: it keeps going and saves the new token for
  // the next launch.
  const renewed = await withinRenewWait(renewMsAuth(a))
  if (renewed !== 'late') return renewed
  return hasLicenseSession(a) ? authOf(a) : null
}

async function renewMsAuth(a: Account): Promise<MsAuth | null> {
  const fresh = await refreshMsAccount(a)
  if (fresh) return fresh
  if (!hasLicenseSession(a)) return null
  try {
    const v = await msSessionValidate(a.id)
    if (v.status === 'ok') {
      // Real expiry is unknown, so trust the validated token for a short window only.
      patchAccount(a.id, { exp: Date.now() + 15 * 60 * 1000 })
      return authOf(a)
    }
    if (v.status === 'expired') {
      patchAccount(a.id, { exp: 0 })
      await refreshSessionState()
    }
    return null
  } catch {
    // Offline: let the game report the session problem instead of blocking launch.
    return authOf(a)
  }
}

export async function refreshMsAccounts(force = false) {
  if (!hasTauri()) return
  const ms = useAccounts.getState().list.filter((a) => a.kind === 'microsoft')
  for (const a of ms) {
    if (!force && msTokenFresh(a)) continue
    await refreshMsAccount(a)
  }
}
