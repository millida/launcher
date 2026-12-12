import { beforeEach, expect, mock, test } from 'bun:test'

// Служба: список серверов, пополнение, его статус, установка на сервер. Каждый вызов записываем.
let servers: { id: string; name?: string; planCode?: string }[] = []
let topupStatus = 'PENDING'
const calls: { path: string; method: string; body: unknown }[] = []
mock.module('./api', () => ({
  hasMillidaAccount: () => true,
  api: async (path: string, opts?: { method?: string; body?: string }) => {
    const method = opts?.method || 'GET'
    calls.push({ path, method, body: opts?.body ? JSON.parse(opts.body) : undefined })
    if (path === '/hosting/servers/me') return servers
    if (path === '/core/wallet/topup' && method === 'POST') return { topupId: 'tp1' }
    if (path === '/core/wallet/topups/tp1/status') return { status: topupStatus }
    return { ok: true }
  },
}))
const opened: unknown[] = []
mock.module('./nyPay', () => ({
  startPay: async (start: unknown) => {
    opened.push(start)
    return 'qr'
  },
}))
const pages: string[] = []
mock.module('./openPayment', () => ({ openPaymentUrl: (u: string) => (pages.push(u), true) }))
mock.module('./payQr', () => ({ closePayQr: () => {} }))
mock.module('./telemetry', () => ({ track: () => {} }))
const toasts: string[] = []
mock.module('../state/ui', () => ({ showToast: (m: string) => toasts.push(m) }))
mock.module('../i18n', () => ({ t: (s: string) => s, getLocale: () => 'ru' }))
// Опрос ведём руками: тик — когда тест скажет.
let tickFn: (() => void) | null = null
mock.module('./liveInterval', () => ({
  liveInterval: (fn: () => void) => {
    tickFn = fn
    return () => {
      tickFn = null
    }
  },
}))

const { beginHostPay, cancelHostPay, holdHostPay, useHostPay } = await import('./hostingPayWatch')
const { hostingNewIntent, hostingPlanIntent } = await import('./hostingPay')

const settle = () => new Promise((r) => setTimeout(r, 0))
const tick = async () => {
  tickFn?.()
  await settle()
  await settle()
}
const bought = () => calls.filter((c) => c.method === 'POST' && (c.path === '/hosting/servers' || /\/plan$/.test(c.path)))

beforeEach(() => {
  cancelHostPay()
  servers = [{ id: 'old', name: 'Старый' }]
  topupStatus = 'PENDING'
  calls.length = 0
  opened.length = 0
  pages.length = 0
  toasts.length = 0
})

test('нехватка на комнату: пополнение с намерением, сразу оплата, после оплаты — готовый сервер без выбора заново', async () => {
  const release = holdHostPay('rooms')
  const intent = hostingNewIntent({ planCode: 'std-4', months: 12, playKind: 'vanilla', room: { name: 'Друзья', lang: 'ru' } })
  const how = await beginHostPay({
    intent,
    pay: { currency: 'RUB', amountMinor: 240_000 },
    from: 'rooms',
    after: { name: 'Друзья', version: '1.21.4', install: { path: '/install-catalog', body: { section: 'maps', slug: 'skyblock' } } },
  })
  expect(how, 'оплата открылась страницей Millida в браузере, способ выбирают там').toBe('browser')
  expect(pages, 'страница оплаты сайта, без зашитого СБП').toEqual(['https://millida.net/checkout/topup/tp1'])
  expect(opened, 'QR-экрана в этом пути нет').toHaveLength(0)

  const topup = calls.find((c) => c.path === '/core/wallet/topup')
  expect(topup?.body, 'то же пополнение с намерением, что у сайта').toEqual({ amountKopecks: 240_000, currency: 'RUB', intent })
  expect(useHostPay.getState().phase).toBe('pay')

  await tick()
  expect(useHostPay.getState().phase, 'пока не оплачено — ждём').toBe('pay')

  topupStatus = 'PAID'
  await tick()
  expect(useHostPay.getState().phase, 'оплачено, служба создаёт сервер').toBe('making')

  servers = [{ id: 'new', name: 'Сервер' }, ...servers]
  await tick()
  const s = useHostPay.getState()
  expect(s.phase).toBe('ready')
  expect(s.server?.id, 'новый сервер — не тот, что был до оплаты').toBe('new')
  expect(calls.some((c) => c.method === 'PATCH' && c.path === '/hosting/servers/new/name'), 'название ставим сами').toBe(true)
  expect(calls.some((c) => c.method === 'PATCH' && c.path === '/hosting/servers/new/core'), 'версию ставим сами').toBe(true)
  expect(calls.some((c) => c.method === 'POST' && c.path === '/hosting/servers/new/install-catalog'), 'карту ставим сами').toBe(true)
  expect(bought(), 'второй покупки лаунчер не делает: сервер создала служба по намерению').toEqual([])
  release()
})

test('оплата не прошла — ожидание закрывается, выбор цел', async () => {
  const release = holdHostPay('hosting-new')
  await beginHostPay({ intent: hostingNewIntent({ planCode: 'std-4', months: 1, playKind: 'vanilla' }), pay: { currency: 'RUB', amountMinor: 30_000 }, from: 'hosting-new' })
  topupStatus = 'FAILED'
  await tick()
  expect(useHostPay.getState().phase).toBe('failed')
  expect(bought()).toEqual([])
  release()
})

test('смена тарифа: готово, когда сервер на новом тарифе', async () => {
  const release = holdHostPay('hosting-plan')
  servers = [{ id: 'srv', planCode: 'std-4' }]
  await beginHostPay({ intent: hostingPlanIntent('srv', 'pro-8'), pay: { currency: 'RUB', amountMinor: 50_000 }, from: 'hosting-plan' })
  topupStatus = 'PAID'
  await tick()
  expect(useHostPay.getState().phase).toBe('making')
  servers = [{ id: 'srv', planCode: 'pro-8' }]
  await tick()
  expect(useHostPay.getState().phase).toBe('ready')
  expect(bought()).toEqual([])
  release()
})

test('окно оплаты закрыли — итог приходит строкой', async () => {
  await beginHostPay({ intent: hostingNewIntent({ planCode: 'std-4', months: 1, playKind: 'vanilla' }), pay: { currency: 'RUB', amountMinor: 30_000 }, from: 'hosting-new' })
  topupStatus = 'PAID'
  servers = [{ id: 'fresh' }, ...servers]
  await tick()
  expect(toasts).toEqual(['Сервер создан'])
  expect(useHostPay.getState().pay, 'ожидание сброшено').toBeNull()
})

test('доллары — страница оплаты в браузере, QR СБП только для рублей', async () => {
  const how = await beginHostPay({ intent: hostingNewIntent({ planCode: 'std-4', months: 1, playKind: 'vanilla' }), pay: { currency: 'USD', amountMinor: 500 }, from: 'hosting-new' })
  expect(how).toBe('browser')
  expect(opened).toEqual([])
})
