import { beforeEach, describe, expect, jest, mock, test } from 'bun:test'

const store = new Map<string, string>()
// Stands in for the core vault: the webview only ever learns that a session exists.
const vault = new Set<string>()

const localStorageStub = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
}

Object.defineProperty(globalThis, 'localStorage', { value: localStorageStub, configurable: true })
Object.defineProperty(globalThis, 'window', {
  value: { addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, open() {} },
  configurable: true,
})

const calls = { refresh: 0, validate: 0 }
let refreshImpl: () => Promise<unknown> = async () => ({ status: 'none' })
let validateImpl: () => Promise<unknown> = async () => ({ status: 'expired' })
let starts = 0
let pollImpl: (code: string) => Promise<unknown> = async () => ({ status: 'pending' })

mock.module('../ipc/tauri', () => ({ hasTauri: () => true, tauri: () => null }))
mock.module('../lib/session', () => ({ enterApp() {} }))
mock.module('../lib/clipboard', () => ({ copyText: async () => true }))
mock.module('./ui', () => ({ showToast() {} }))
const failures: Record<string, unknown>[] = []
mock.module('../lib/telemetry', () => ({ track() {}, trackFailure: (_: string, __: unknown, extra?: Record<string, unknown>) => {
    failures.push(extra ?? {})
    return null
  },
}))
mock.module('../ipc/commands', () => ({
  msDeviceStart: async () => {
    starts += 1
    return { device_code: 'dc' + starts, user_code: 'U' + starts, interval: 0 }
  },
  msDevicePoll: (code: string) => pollImpl(code),
  msSessionCommit: async () => {},
  msSessionForget: async () => void vault.delete('a1'),
  accountsLoad: async () => null,
  accountsSync: async () => {},
  openUrl() {},
  msSessionRefresh: async () => {
    calls.refresh += 1
    const r = (await refreshImpl()) as { status: string }
    if (r.status === 'relogin') vault.delete('a1')
    return r
  },
  msSessionValidate: async () => {
    calls.validate += 1
    const r = (await validateImpl()) as { status: string }
    if (r.status === 'expired') vault.delete('a1')
    return r
  },
}))
mock.module('../lib/secure', () => ({
  hasAccountSession: (id: string) => vault.has(id),
  refreshSessionState: async () => {},
}))

const { cancelMsLogin, ensureMsAuth, startMsLogin, useMsLogin } = await import('./msLogin')
const { useAccounts } = await import('./accounts')

const HOUR = 3600_000

function seed(exp: number | undefined, opts: { token?: boolean } = {}) {
  vault.clear()
  if (opts.token !== false) vault.add('a1')
  const acc = { id: 'a1', nick: 'Notch', kind: 'microsoft', uuid: 'u1', xuid: 'x1', exp }
  store.set('m-accounts', JSON.stringify([acc]))
  store.set('m-active', 'a1')
  useAccounts.getState().save([acc])
  calls.refresh = 0
  calls.validate = 0
  return acc
}

const accNow = () => useAccounts.getState().list[0]

describe('ensureMsAuth', () => {
  beforeEach(() => {
    refreshImpl = async () => ({ status: 'none' })
    validateImpl = async () => ({ status: 'expired' })
  })

  test('живой токен отдаётся как есть, Microsoft не дёргаем', async () => {
    seed(Date.now() + 6 * HOUR)
    const r = await ensureMsAuth()
    expect(r?.id).toBe('a1')
    expect(calls.refresh).toBe(0)
    expect(calls.validate).toBe(0)
  })

  test('просроченный токен обновляется по refresh, срок и xuid сохраняются', async () => {
    seed(Date.now() - HOUR)
    refreshImpl = async () => ({ status: 'ok', nick: 'Notch', uuid: 'u2', xuid: 'x2', expires_in: 86400 })
    const r = await ensureMsAuth()
    expect(r?.xuid).toBe('x2')
    expect(vault.has('a1')).toBe(true)
    expect(accNow().exp! - Date.now()).toBeGreaterThan(23 * HOUR)
  })

  test('токен, которому осталось меньше пяти минут, считается мёртвым', async () => {
    seed(Date.now() + 60_000)
    refreshImpl = async () => ({ status: 'ok', nick: 'Notch', expires_in: 86400 })
    const r = await ensureMsAuth()
    expect(calls.refresh).toBe(1)
    expect(r?.id).toBe('a1')
  })

  // Н3 второго ревью: лобби обновляет токен за 10 минут до конца, а «свежим» он считался за 5.
  test('просьба обновить заранее: токен с семью минутами до конца обновляется, без просьбы — нет', async () => {
    seed(Date.now() + 7 * 60_000)
    refreshImpl = async () => ({ status: 'ok', nick: 'Notch', expires_in: 86400 })
    await ensureMsAuth()
    expect(calls.refresh, 'с обычным запасом в пять минут он ещё свежий').toBe(0)
    const r = await ensureMsAuth(undefined, 10 * 60_000)
    expect(calls.refresh, 'лобби просит за десять минут — обновление идёт').toBe(1)
    expect(r?.id).toBe('a1')
    expect(accNow().exp! - Date.now()).toBeGreaterThan(23 * HOUR)
  })

  test('отозванный refresh — сессии нет, секреты стёрты (в меню «Вход слетел»)', async () => {
    seed(Date.now() - HOUR)
    refreshImpl = async () => ({ status: 'relogin' })
    const r = await ensureMsAuth()
    expect(r).toBeNull()
    expect(vault.has('a1')).toBe(false)
    expect(accNow().exp).toBe(0)
  })

  test('срок неизвестен (вход до учёта срока): токен живой по ответу Minecraft', async () => {
    seed(undefined)
    validateImpl = async () => ({ status: 'ok', nick: 'Notch', uuid: 'u1' })
    const r = await ensureMsAuth()
    expect(r?.id).toBe('a1')
    expect(calls.validate).toBe(1)
    expect(accNow().exp!).toBeGreaterThan(Date.now())
  })

  test('срок неизвестен, Minecraft отвечает 401 — запуска онлайн не будет', async () => {
    seed(undefined)
    validateImpl = async () => ({ status: 'expired' })
    const r = await ensureMsAuth()
    expect(r).toBeNull()
    expect(vault.has('a1')).toBe(false)
  })

  test('сети нет — токен не стираем и не блокируем запуск', async () => {
    seed(Date.now() - HOUR)
    refreshImpl = async () => {
      throw new Error('нет соединения с сервером')
    }
    validateImpl = async () => {
      throw new Error('нет соединения с сервером')
    }
    const r = await ensureMsAuth()
    expect(r?.id).toBe('a1')
    expect(vault.has('a1')).toBe(true)
  })

  test('Microsoft молчит — запуск не ждёт продления дольше 15 с и идёт с сохранённым токеном', async () => {
    seed(Date.now() - HOUR)
    let answer: (v: unknown) => void = () => {}
    refreshImpl = () =>
      new Promise((resolve) => {
        answer = resolve
      })
    jest.useFakeTimers()
    try {
      const pending = ensureMsAuth()
      jest.advanceTimersByTime(15000)
      const r = await pending
      expect(r?.id).toBe('a1')
      expect(vault.has('a1')).toBe(true)
    } finally {
      jest.useRealTimers()
      answer({ status: 'none' })
    }
  })

  test('без сохранённой сессии Minecraft не опрашивается', async () => {
    seed(undefined, { token: false })
    const r = await ensureMsAuth()
    expect(r).toBeNull()
    expect(calls.validate).toBe(0)
  })
})

const SPENT = "AADSTS70000: The provided value for the input parameter 'device_code' has already been used."
const settle = (pred: () => boolean) =>
  new Promise<void>((done, fail) => {
    const until = Date.now() + 12_000
    const check = () => (pred() ? done() : Date.now() > until ? fail(new Error('timed out')) : setTimeout(check, 20))
    check()
  })

describe('вход по коду устройства', () => {
  beforeEach(() => {
    cancelMsLogin()
    starts = 0
    failures.length = 0
  })

  test('код, который Microsoft уже погасила, сменяется новым один раз, без петли', async () => {
    const polled: string[] = []
    pollImpl = async (code) => {
      polled.push(code)
      throw new Error(SPENT)
    }
    await startMsLogin()
    await settle(() => polled.length === 2 && !useMsLogin.getState().busy)
    expect(starts, 'после AADSTS70000 вход обязан выдать новый код, повтор старого Microsoft не примет').toBe(2)
    expect(polled, 'второй опрос идёт уже по новому коду').toEqual(['dc1', 'dc2'])
    expect(useMsLogin.getState().hint, 'второй отказ подряд показывается игроку, а не крутится вечно').toContain('AADSTS70000')
  }, 15_000)

  test('обрыв связи перед повтором опроса уходит в телеметрию — иначе причину видно только как AADSTS70000', async () => {
    let n = 0
    pollImpl = async () => {
      n += 1
      if (n === 1) return Promise.reject('нет связи (connection reset) — https://user.auth.xboxlive.com/user/authenticate')
      return { status: 'pending' }
    }
    await startMsLogin()
    await settle(() => n >= 2)
    cancelMsLogin()
    expect(failures.map((f) => f.step), 'сетевой сбой посреди входа должен быть виден в телеметрии').toContain('poll_retry')
  }, 15_000)
})