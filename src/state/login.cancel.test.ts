import { beforeEach, describe, expect, mock, test } from 'bun:test'

const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  configurable: true,
})

let answer: (v: unknown) => void = () => {}
let refuse: (e: unknown) => void = () => {}
let asked = 0
const opened: string[] = []
const toasts: string[] = []

mock.module('../ipc/tauri', () => ({ hasTauri: () => true, tauri: () => null }))
mock.module('../ipc/commands', () => ({ millidaLoginPoll: async () => ({ status: 'pending' }), openUrl: (u: string) => void opened.push(u) }))
mock.module('./accounts', () => ({ MILLIDA_USER_KEY: 'u', useAccounts: { getState: () => ({ add() {} }) } }))
mock.module('./gameNick', () => ({ resetGameNick() {} }))
mock.module('./ui', () => ({ showToast: (m: string) => void toasts.push(m) }))
mock.module('../lib/session', () => ({ enterApp() {} }))
mock.module('../lib/secure', () => ({ refreshSessionState: async () => {} }))
mock.module('../lib/clipboard', () => ({ copyText: async () => false }))
mock.module('../lib/links', () => ({ copyLink: async () => {} }))
mock.module('../lib/api', () => ({
  api: () =>
    new Promise((ok, no) => {
      asked += 1
      answer = ok
      refuse = no
    }),
}))
mock.module('../lib/rubies', () => ({ claimWelcome: async () => {} }))
mock.module('../lib/telemetry', () => ({ track() {}, trackFailure() {}, flushTelemetry: async () => {} }))
mock.module('./onboarding', () => ({ markMillidaEver() {}, millidaEver: () => true }))
mock.module('./firstRun', () => ({ firstRunState: () => null, gameStepDue: () => false, hasGameAccount: () => true, startGameStep() {} }))
mock.module('../lib/loginRealtime', () => ({ watchLoginChannel: () => null }))
mock.module('../lib/referrals', () => ({ withInviteRef: (u: string) => u }))
mock.module('../lib/offlineEntry', () => ({ checkOfflineEntry: async () => 'up' }))

const { cancelWebLogin, startWebLogin, useLogin } = await import('./login')
const INIT = { deviceCode: 'd', userCode: 'ABCD', verifyUrl: 'https://millida.net/auth/launcher', expiresInSec: 900, intervalSec: 3 }
const settle = () => new Promise((r) => setTimeout(r, 5))

beforeEach(() => {
  cancelWebLogin()
  opened.length = 0
  toasts.length = 0
})

describe('a cancelled Millida sign-in stays cancelled', () => {
  test('a late refusal says nothing and leaves the new attempt alone', async () => {
    void startWebLogin()
    const refuseFirst = refuse
    cancelWebLogin()
    void startWebLogin()
    refuseFirst(new Error('429'))
    await settle()
    expect(toasts, 'the cancelled attempt reported its failure').toEqual([])
    expect(useLogin.getState().webBusy, 'the failure of the old attempt ended the new one').toBe(true)
  })

  test('a late code does not open the browser, and the next try uses it', async () => {
    void startWebLogin()
    cancelWebLogin()
    answer(INIT)
    await settle()
    expect(opened, 'the browser opened after «Отмена»').toEqual([])
    expect(useLogin.getState().userCode).toBe('')

    const before = asked
    await startWebLogin()
    expect(asked, 'the code that came late is still good: no second one is spent').toBe(before)
    expect(opened).toEqual([INIT.verifyUrl])
    expect(useLogin.getState().userCode).toBe('ABCD')
    cancelWebLogin()
  })
})
