import { beforeEach, describe, expect, it, mock } from 'bun:test'
import type { DailyView } from '../components/daily/track'
import type { DailyCellState } from '../lib/rubies'

const view = (...free: DailyCellState[]): DailyView =>
  ({
    claimedToday: false,
    cycleDay: free.length,
    cycle: [],
    plus: false,
    season: { id: 'ny26', day: free.length, endsAt: '2027-01-01T00:00:00Z', nextUnlockAt: '2026-12-25T21:00:00Z', cells: 31 },
    track: free.map((freeState, i) => ({ day: i + 1, free: [{ kind: 'SHARDS', amount: 5 }], plus: [], freeState, plusState: 'locked' })),
  }) as unknown as DailyView

const memory = new Map<string, string>([['uid', 'player-1']])
globalThis.localStorage = {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
} as unknown as Storage

let served: DailyView
let answer: () => Promise<unknown>
const toasts: [string, string | undefined][] = []
const failures: string[] = []

mock.module('../lib/rubies', () => ({
  FRAGMENTS_CHANGED: 'm-fragments-changed',
  loadDaily: async () => served,
  loadShopDay: async () => null,
  loadChests: async () => ({ pending: [], opened: [] }),
  claimDaily: () => answer(),
  claimAllDaily: () => answer(),
  buyPass: async () => ({}),
  restoreFire: async () => ({}),
  openChest: async () => ({}),
  freshClientSeed: () => 'seed',
}))
mock.module('../lib/api', () => ({ api: async () => null, hasMillidaAccount: () => true }))
mock.module('../lib/gameProfile', () => ({ loadPlus: async () => null, startPlusCheckout: async () => ({ url: '' }) }))
mock.module('../lib/useMoney', () => ({ refreshMoney() {}, showMoneyError: () => false }))
mock.module('../lib/session', () => ({ showLogin() {} }))
mock.module('../lib/openPayment', () => ({ openPaymentUrl() {} }))
mock.module('../lib/purchaseTrack', () => ({ purchaseFlow: () => () => {} }))
mock.module('../lib/telemetry', () => ({ trackFailure: (where: string) => void failures.push(where) }))
mock.module('../components/daily/unseenChests', () => ({ forgetUnseen() {} }))
mock.module('./accounts', () => ({ MILLIDA_USER_KEY: 'uid' }))
mock.module('./plusWatch', () => ({ watchPlusPurchase() {} }))
mock.module('./plus', () => ({ usePlus: { getState: () => ({}) } }))
mock.module('./ui', () => ({ useUi: { getState: () => ({}), subscribe() {} }, setScreen() {}, showToast: (text: string, kind?: string) => void toasts.push([text, kind]) }))

const { useDaily } = await import('./daily')
const second = { day: 2, row: 'free' } as const
const refuse = (text: string) => async () => {
  throw new Error(text)
}

describe('the daily reward when the answer was lost', () => {
  beforeEach(() => {
    toasts.length = 0
    failures.length = 0
    memory.set('uid', 'player-1')
    served = view('claimed', 'ready')
    useDaily.setState({ status: view('claimed', 'ready'), busy: '', reveal: null, pending: [] })
  })

  it('«already claimed» with the cell in hand is good news, not an error', async () => {
    served = view('claimed', 'claimed')
    answer = refuse('http 409: Клетка уже забрана')
    await useDaily.getState().claim(second)
    expect(toasts.map(([, kind]) => kind)).toEqual(['ok'])
    expect(useDaily.getState().status?.track?.[1].freeState).toBe('claimed')
    expect(failures, 'the refusal still reaches the statistics').toEqual(['daily_claim'])
  })

  it('a refusal of a cell that is still waiting stays an error', async () => {
    answer = refuse('http 409: Клетка ещё не открыта')
    await useDaily.getState().claim(second)
    expect(toasts).toEqual([['Клетка ещё не открыта', 'error']])
  })

  it('no connection is told once', async () => {
    answer = refuse('нет связи (operation timed out)')
    await useDaily.getState().claim(second)
    expect(toasts.map(([, kind]) => kind)).toEqual(['error'])
  })

  it('a status kept from before the claim does not bring the button back', async () => {
    answer = async () => view('claimed', 'claimed')
    await useDaily.getState().claim(second)
    served = view('claimed', 'ready')
    await useDaily.getState().load()
    expect(useDaily.getState().status?.track?.[1].freeState).toBe('claimed')
    expect(useDaily.getState().loading).toBe(false)
  })

  it('another account on the same computer keeps its own reward', async () => {
    answer = async () => view('claimed', 'claimed')
    await useDaily.getState().claim(second)
    memory.set('uid', 'player-2')
    served = view('claimed', 'ready')
    await useDaily.getState().load()
    expect(useDaily.getState().status?.track?.[1].freeState).toBe('ready')
  })
})
