// Millida account login by code: the launcher opens a millida.net page in the browser and waits for confirmation (millidaLoginPoll through the core).
// The password is never typed into the launcher, the token stays in the core.
import { create } from 'zustand'
import { hasTauri } from '../ipc/tauri'
import { millidaLoginPoll, openUrl } from '../ipc/commands'
import { MILLIDA_USER_KEY, useAccounts } from './accounts'
import { resetGameNick } from './gameNick'
import { showToast } from './ui'
import { enterApp } from '../lib/session'
import { refreshSessionState } from '../lib/secure'
import { copyText } from '../lib/clipboard'
import { copyLink } from '../lib/links'
import { api } from '../lib/api'
import { claimWelcome } from '../lib/rubies'
import { flushTelemetry, track, trackFailure } from '../lib/telemetry'
import { markMillidaEver, millidaEver } from './onboarding'
import { firstRunState, gameStepDue, hasGameAccount, startGameStep } from './firstRun'
import { apiErrorText, isTransientApiError } from '../lib/apiError'
import { loginPollDelayMs, pokeGate, readLoginChannel } from '../lib/realtimePace'
import { watchLoginChannel, type LoginWatch } from '../lib/loginRealtime'
import { withInviteRef } from '../lib/referrals'
const checkOfflineEntry = () => import('../lib/offlineEntry').then((m) => m.checkOfflineEntry())
import { t, useI18n } from '../i18n'

interface LauncherInit {
  deviceCode: string
  userCode: string
  verifyUrl: string
  expiresInSec: number
  intervalSec: number
}

type LauncherUser = { id: string; email: string; nickname: string | null } | null | undefined

interface LoginState {
  webLabel: string
  webBusy: boolean
  hintShown: boolean
  hintText: string
  userCode: string
  verifyUrl: string
  /** Grows with every finished sign-in: the same account again does not change the list. */
  done: number
  set: (patch: Partial<LoginState>) => void
}

const idleLabel = (): string => t('Войти через аккаунт Millida')

// The browser does not always come up (no default browser, a portable build, a
// second machine). Saying where the code goes turns a dead end into a two-step
// login: millida.net/auth/launcher has a field for exactly this code.
const manualHint = (): string => t('Подтверди код на странице Millida. Не открылась — зайди на millida.net/auth/launcher и введи код там.')

export const useLogin = create<LoginState>((set) => ({
  webLabel: idleLabel(),
  webBusy: false,
  hintShown: false,
  hintText: '',
  userCode: '',
  verifyUrl: '',
  done: 0,
  set: (patch) => set(patch as LoginState),
}))

// The store is created before the dictionary arrives; an idle button follows the language once it does.
useI18n.subscribe(() => {
  if (!useLogin.getState().webBusy) useLogin.getState().set({ webLabel: idleLabel() })
})

const openUrlAnywhere = (url: string) => {
  if (hasTauri()) openUrl(url)
  else window.open(url, '_blank')
}

let pollTimer: ReturnType<typeof setTimeout> | null = null
let loginWatch: LoginWatch | null = null
let loginFlow = 0

/// A code lives 15 minutes on the server, and the server caps how many it hands
/// out to one address. Every press of the button used to spend a fresh one, so a
/// browser that did not come up, a wrong account or a second try burned the
/// budget and the answer turned into 429. While the last code is still alive it
/// is reused instead.
let issued: { init: LauncherInit; deadline: number } | null = null

const REUSE_MARGIN_MS = 30_000

function reusableInit(): LauncherInit | null {
  if (!issued) return null
  if (Date.now() > issued.deadline - REUSE_MARGIN_MS) {
    issued = null
    return null
  }
  return issued.init
}

function resetLogin(hint?: string, dropCode = false) {
  if (dropCode) issued = null
  if (pollTimer) clearTimeout(pollTimer)
  pollTimer = null
  loginFlow += 1
  loginWatch?.stop()
  loginWatch = null
  useLogin.getState().set({
    webBusy: false,
    webLabel: idleLabel(),
    userCode: '',
    verifyUrl: '',
    hintShown: !!hint,
    hintText: hint || '',
  })
}

function nickFromUser(user: LauncherUser): string {
  if (!user) return 'Millida'
  if (user.nickname) return user.nickname
  const local = (user.email || '').split('@')[0]
  return local || 'Millida'
}

/// The launcher holds one Millida session, so a second sign-in takes the place of the
/// first. Everything cached for the previous user has to go with it.
function adoptUser(user: LauncherUser) {
  const id = (user && user.id) || ''
  const prev = localStorage.getItem(MILLIDA_USER_KEY) || ''
  if (prev && prev !== id) resetGameNick()
  if (id) localStorage.setItem(MILLIDA_USER_KEY, id)
  else localStorage.removeItem(MILLIDA_USER_KEY)
}

/// A refusal by the rate limit is not a breakage: the same code still works, so
/// the message says to wait instead of sending the player to reinstall.
function loginStartError(e: unknown): string {
  const text = String(e)
  if (text.includes('429') || text.toLowerCase().includes('too many')) {
    return t('Слишком много попыток входа подряд. Подожди пару минут и нажми «Войти» ещё раз.')
  }
  return apiErrorText(e, t('Не удалось начать вход'))
}

export function cancelWebLogin() {
  resetLogin()
}

export function copyVerifyLink() {
  void copyLink(useLogin.getState().verifyUrl)
}

export async function copyUserCode() {
  const code = useLogin.getState().userCode
  if (!code) {
    showToast(t('Код ещё не пришёл — подожди пару секунд'))
    return
  }
  showToast((await copyText(code)) ? t('Код скопирован: {code}', { code }) : t('Скопируй код вручную: {code}', { code }), code ? undefined : 'error')
}

export async function startWebLogin(reopen = false) {
  const s = useLogin.getState()
  if (s.webBusy) {
    if (reopen && s.verifyUrl) openUrlAnywhere(s.verifyUrl)
    return
  }
  if (!hasTauri()) {
    showToast(t('Вход через аккаунт Millida доступен только в приложении лаунчера'), 'error')
    return
  }
  s.set({ webBusy: true, webLabel: t('Ждём подтверждения…') })
  const flow = loginFlow
  let init: LauncherInit
  const reused = reusableInit()
  if (reused) {
    init = reused
  } else {
    try {
      init = await api<LauncherInit>('/auth/launcher/init', {
        method: 'POST',
        body: JSON.stringify({ clientName: 'Millida Launcher' }),
      })
    } catch (e) {
      if (flow !== loginFlow) return
      resetLogin()
      trackFailure('login', e, { provider: 'millida', step: 'init' })
      showToast(loginStartError(e), 'error')
      if (isTransientApiError(e)) void checkOfflineEntry()
      return
    }
    issued = { init, deadline: Date.now() + Math.max(60, init.expiresInSec) * 1000 }
    // Cancelled while the code was on its way: it is kept for the next try, the browser stays closed.
    if (flow !== loginFlow) return
  }

  // Show the code before touching the clipboard: the webview clipboard can hang.
  useLogin.getState().set({
    userCode: init.userCode,
    verifyUrl: init.verifyUrl,
    hintShown: true,
    hintText: manualHint(),
  })
  openUrlAnywhere(withInviteRef(init.verifyUrl))
  void copyText(init.userCode).then((copied) => {
    if (!copied || useLogin.getState().userCode !== init.userCode) return
    useLogin.getState().set({ hintText: t('Код скопирован. {hint}', { hint: manualHint() }) })
  })

  const deadline = issued ? issued.deadline : Date.now() + Math.max(60, init.expiresInSec) * 1000
  const intervalMs = Math.max(2, init.intervalSec || 3) * 1000
  let polling = false
  const schedule = () => {
    if (pollTimer) clearTimeout(pollTimer)
    pollTimer = setTimeout(() => void poll(), loginPollDelayMs(!!loginWatch?.subscribed(), intervalMs))
  }
  // The approval push only says "ask now"; the tokens still come from the poll itself.
  const gate = pokeGate(
    () => polling,
    () => {
      if (flow !== loginFlow) return
      if (pollTimer) clearTimeout(pollTimer)
      void poll()
    },
  )

  const poll = async () => {
    if (Date.now() > deadline) {
      resetLogin(t('Время вышло — нажми «Войти» ещё раз.'), true)
      return
    }
    let r
    polling = true
    try {
      r = await millidaLoginPoll(init.deviceCode)
    } catch (e) {
      polling = false
      if (flow !== loginFlow) return
      if (isTransientApiError(e)) {
        pollTimer = setTimeout(() => void poll(), intervalMs)
        return
      }
      const reason = apiErrorText(e, t('Не удалось сохранить вход'))
      trackFailure('login', e, { provider: 'millida', step: 'poll' })
      resetLogin(reason, true)
      showToast(reason, 'error')
      return
    }
    if (r.status === 'ok') {
      const nick = nickFromUser(r.user)
      adoptUser(r.user)
      // Сбой проверки сразу после входа оставлял «входа нет» до перезапуска — повторяем.
      await refreshSessionState(3)
      const returning = millidaEver()
      markMillidaEver()
      useAccounts.getState().add({ nick, kind: 'millida' })
      resetLogin(undefined, true)
      useLogin.getState().set({ done: useLogin.getState().done + 1 })
      if (gameStepDue({ returning, state: firstRunState(), hasGame: hasGameAccount() })) startGameStep()
      else enterApp()
      track('account_link', { kind: 'millida' })
      void flushTelemetry()
      void claimWelcome().catch((e) => trackFailure('welcome_claim', e, { provider: 'millida' }))
      showToast(t('Вход выполнен: {nick}', { nick }))
      return
    }
    if (flow !== loginFlow) return
    if (r.status === 'denied') {
      resetLogin(t('Вход отклонён на сайте.'), true)
      showToast(t('Вход отклонён'))
      return
    }
    if (r.status === 'expired') {
      resetLogin(t('Код устарел — нажми «Войти» ещё раз.'), true)
      return
    }
    polling = false
    const channel = readLoginChannel(r.channel)
    if (channel && !loginWatch)
      loginWatch = watchLoginChannel(channel, gate.poke, () => {
        if (flow === loginFlow && !polling) schedule()
      })
    if (gate.take()) {
      void poll()
      return
    }
    schedule()
  }

  pollTimer = setTimeout(() => void poll(), intervalMs)
}
