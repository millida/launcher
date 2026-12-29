import { beforeEach, expect, mock, test } from 'bun:test'

// Служба отвечает на опрос статуса оплаты пакета; тик опроса запускаем руками.
let state: Record<string, unknown> = {}
mock.module('./api', () => ({ api: async () => state, hasMillidaAccount: () => true, openExt: () => {} }))
let refreshed = 0
mock.module('./useMoney', () => ({ refreshMoney: async () => void refreshed++ }))
mock.module('./openPayment', () => ({ openPaymentUrl: () => true }))
mock.module('./telemetry', () => ({ track: () => {} }))
let tickFn: (() => void) | null = null
mock.module('./liveInterval', () => ({
  liveInterval: (fn: () => void) => {
    tickFn = fn
    return () => {
      tickFn = null
    }
  },
}))

const { watchPay } = await import('./nyPay')
const { usePayQr } = await import('./payQr')

const tick = async () => {
  tickFn?.()
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0))
}

beforeEach(() => {
  usePayQr.setState({ spec: null, wallet: null })
  refreshed = 0
  state = {}
})

test('wallet: true closes the QR, shows the wallet note with the sum and refreshes the balance', async () => {
  usePayQr.getState().open({ topupId: 't1', url: 'x', amountKopecks: 14900, checkoutUrl: 'y' })
  let done = 0
  let fail = 0
  watchPay('t1', () => done++, () => fail++)
  state = { topupId: 't1', paid: true, done: false, failed: false, wallet: true }
  await tick()
  expect(usePayQr.getState().spec, 'QR window closed').toBeNull()
  expect(usePayQr.getState().wallet).toEqual({ amountKopecks: 14900 })
  expect(refreshed, 'balance refreshed').toBe(1)
  expect(tickFn, 'waiting stopped').toBeNull()
  expect([done, fail], 'neither «bought» nor «failed»').toEqual([0, 0])
})

test('plain done still ends as a purchase, no wallet note', async () => {
  usePayQr.getState().open({ topupId: 't2', url: 'x', amountKopecks: 9900, checkoutUrl: 'y' })
  let done = 0
  watchPay('t2', () => done++, () => {})
  state = { topupId: 't2', paid: true, done: true, failed: false }
  await tick()
  expect(done).toBe(1)
  expect(usePayQr.getState().wallet).toBeNull()
})
