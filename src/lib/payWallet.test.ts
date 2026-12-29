import { beforeEach, expect, mock, test } from 'bun:test'
import type { PayState } from './nyPay'

// Служба отвечает на опрос статуса оплаты пакета; тик опроса запускаем руками.
const responses = new Map<string, PayState | Promise<PayState>>()
const api = mock(async (path: string) => responses.get(path))
mock.module('./api', () => ({ api, hasMillidaAccount: () => true, openExt: () => {} }))
let refreshed = 0
mock.module('./useMoney', () => ({ refreshMoney: async () => void refreshed++ }))
mock.module('./openPayment', () => ({ openPaymentUrl: () => true }))
mock.module('./telemetry', () => ({ track: () => {} }))
let tickFn: (() => void) | null = null
mock.module('./liveInterval', () => ({
  liveInterval: (fn: () => void) => {
    tickFn = fn
    return () => {
      if (tickFn === fn) tickFn = null
    }
  },
}))

const { watchPay } = await import('./nyPay')
const { usePayQr } = await import('./payQr')

const flush = () => new Promise((r) => setTimeout(r, 0))
const tick = () => {
  tickFn?.()
  return flush()
}

beforeEach(() => {
  usePayQr.setState({ spec: null, wallet: null })
  refreshed = 0
  responses.clear()
  api.mockClear()
})

test('wallet: true closes the QR, shows the wallet note with the sum and refreshes the balance', async () => {
  usePayQr.getState().open({ topupId: 't1', url: 'x', amountKopecks: 14900, checkoutUrl: 'y' })
  let done = 0
  let fail = 0
  watchPay('t1', 14900, () => done++, () => fail++)
  responses.set('/launcher/pay/t1', { topupId: 't1', paid: true, done: false, failed: false, wallet: true })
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
  watchPay('t2', 9900, () => done++, () => {})
  responses.set('/launcher/pay/t2', { topupId: 't2', paid: true, done: true, failed: false })
  await tick()
  expect(done).toBe(1)
  expect(usePayQr.getState().wallet).toBeNull()
})

test('polling continues after the QR is dismissed and wallet: true uses the original amount', async () => {
  const topupId = 'dismissed'
  const amountKopecks = 17900
  const path = `/launcher/pay/${topupId}`
  const onDone = mock(() => {})
  const onFail = mock(() => {})
  usePayQr.getState().open({ topupId, url: 'x', amountKopecks, checkoutUrl: 'y' })
  responses.set(path, { topupId, paid: false, done: false, failed: false })
  watchPay(topupId, amountKopecks, onDone, onFail)
  usePayQr.getState().close()
  expect(usePayQr.getState().spec).toBeNull()

  await tick()
  expect(api).toHaveBeenCalledWith(path)
  expect(tickFn).not.toBeNull()
  expect(usePayQr.getState().wallet).toBeNull()
  expect(refreshed).toBe(0)

  responses.set(path, { topupId, paid: true, done: false, failed: false, wallet: true })
  await tick()
  expect(usePayQr.getState().spec).toBeNull()
  expect(usePayQr.getState().wallet).toEqual({ amountKopecks })
  expect(refreshed).toBe(1)
  expect(tickFn).toBeNull()
  expect(onDone).not.toHaveBeenCalled()
  expect(onFail).not.toHaveBeenCalled()
})

test('a late wallet response from a replaced attempt does not stop the new attempt', async () => {
  const oldOnDone = mock(() => {})
  const oldOnFail = mock(() => {})
  let resolveOld!: (state: PayState) => void
  const oldResponse = new Promise<PayState>((resolve) => { resolveOld = resolve })
  responses.set('/launcher/pay/old', oldResponse)
  usePayQr.getState().open({ topupId: 'old', url: 'x', amountKopecks: 14900, checkoutUrl: 'y' })
  watchPay('old', 14900, oldOnDone, oldOnFail)
  await tick()
  expect(api).toHaveBeenCalledWith('/launcher/pay/old')

  const newQr = { topupId: 'new', url: 'x', amountKopecks: 19900, checkoutUrl: 'y' }
  const newOnDone = mock(() => {})
  const newOnFail = mock(() => {})
  usePayQr.getState().open(newQr)
  watchPay(newQr.topupId, newQr.amountKopecks, newOnDone, newOnFail)

  resolveOld({ topupId: 'old', paid: true, done: false, failed: false, wallet: true })
  await flush()
  expect(tickFn, 'new attempt is still polling').not.toBeNull()
  expect(usePayQr.getState().spec).toEqual(newQr)
  expect(usePayQr.getState().wallet).toBeNull()
  expect(refreshed).toBe(0)
  expect(oldOnDone).not.toHaveBeenCalled()
  expect(oldOnFail).not.toHaveBeenCalled()
  expect(newOnDone).not.toHaveBeenCalled()
  expect(newOnFail).not.toHaveBeenCalled()

  responses.set('/launcher/pay/new', { topupId: 'new', paid: true, done: true, failed: false })
  await tick()
  expect(api).toHaveBeenCalledWith('/launcher/pay/new')
  expect(newOnDone).toHaveBeenCalledTimes(1)
  expect(newOnFail).not.toHaveBeenCalled()
  expect(usePayQr.getState().spec).toBeNull()
  expect(usePayQr.getState().wallet).toBeNull()
  expect(tickFn, 'new attempt stopped after its own result').toBeNull()
})

test('a new QR replaces an earlier wallet notice even if it arrived during payment-init', () => {
  usePayQr.getState().showWallet(14900)
  const spec = { topupId: 'new', url: 'x', amountKopecks: 19900, checkoutUrl: 'y' }
  usePayQr.getState().open(spec)
  expect(usePayQr.getState().wallet).toBeNull()
  expect(usePayQr.getState().spec).toEqual(spec)
})
