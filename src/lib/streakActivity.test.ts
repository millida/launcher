import { afterEach, expect, mock, setSystemTime, test } from 'bun:test'

const calls: number[] = []
let answer: () => Promise<unknown> = () => Promise.resolve({})
let gameListener: ((s: { list: unknown[] }) => void) | null = null
let tickHandler: (() => void) | null = null

mock.module('./api', () => ({
  api: () => {
    calls.push(Date.now())
    return answer()
  },
  hasMillidaAccount: () => true,
}))
mock.module('../state/daily', () => ({ useDaily: { getState: () => ({ load: async () => {} }) } }))
let giftAsked = 0
mock.module('../state/welcomeGift', () => ({ useWelcomeGift: { getState: () => ({ load: async () => void giftAsked++ }) } }))
mock.module('../state/game', () => ({
  useGame: {
    getState: () => ({ list: [] }),
    subscribe: (fn: (s: { list: unknown[] }) => void) => {
      gameListener = fn
      return () => {}
    },
  },
}))

Object.defineProperty(globalThis, 'window', {
  value: {
    addEventListener: () => {},
    removeEventListener: () => {},
    setInterval: (fn: () => void) => ((tickHandler = fn), 1),
    clearInterval: () => {},
    setTimeout: () => 2,
    clearTimeout: () => {},
  },
  configurable: true,
})
Object.defineProperty(globalThis, 'document', {
  value: { hidden: true, hasFocus: () => false, addEventListener: () => {}, removeEventListener: () => {} },
  configurable: true,
})

const { STREAK_RETRY_BASE_MS, STREAK_RETRY_CAP_MS, initStreakActivity } = await import('./streakActivity')

const settle = () => new Promise((r) => setTimeout(r, 0))
let games = 0
const startGame = async () => {
  gameListener!({ list: Array.from({ length: ++games }) })
  await settle()
}
const tick = async () => {
  tickHandler!()
  await settle()
}

afterEach(() => setSystemTime())

// moment after a failed send -> does the next attempt reach the API. 30k launchers ticking every 15 s were a storm on 28.11.
test('после сбоя день не шлётся каждый тик: пауза растёт и обрывается первым успехом', async () => {
  const T0 = Date.parse('2026-11-28T09:00:00Z')
  setSystemTime(T0)
  initStreakActivity()
  answer = () => Promise.reject(new Error('http 503'))
  await startGame()
  expect(calls.length, 'the game start asks at once').toBe(1)
  expect(giftAsked, 'a day that was not counted grants nothing').toBe(0)

  const blocked: Array<[number, string]> = [
    [T0 + 5_000, 'a tick right after the failure must not repeat into a failing API'],
    [T0 + STREAK_RETRY_BASE_MS - 1_000, 'never earlier than the base pause: a retry is never sooner than a regular attempt'],
  ]
  for (const [at, why] of blocked) {
    setSystemTime(at)
    await tick()
    expect(calls.length, why).toBe(1)
  }

  const t1 = T0 + 2 * STREAK_RETRY_BASE_MS + 1
  setSystemTime(t1)
  await tick()
  expect(calls.length, 'the first pause is at most twice the base: the game started during it still counts').toBe(2)

  setSystemTime(t1 + STREAK_RETRY_BASE_MS - 1_000)
  await startGame()
  expect(calls.length, 'a new game during the pause waits too').toBe(2)

  answer = () => Promise.resolve({})
  const t2 = t1 + 4 * STREAK_RETRY_BASE_MS + 1
  setSystemTime(t2)
  await tick()
  expect(calls.length, 'the second pause is at most four times the base').toBe(3)
  expect(giftAsked, 'the counted day may have granted the newcomer halo: the slide must learn about it').toBe(1)

  setSystemTime(t2 + 15_000)
  await tick()
  expect(calls.length, 'a counted day is not sent again').toBe(3)
  expect(STREAK_RETRY_CAP_MS).toBeGreaterThan(STREAK_RETRY_BASE_MS)
})
