import { describe, expect, test } from 'bun:test'
import { VERDICT_FRESH_MS, askReachability, offlineEntryAllowed, readVerdict, returnStep, verdictFresh, type ReturnInput } from './offlineEntryRules'

const answer = (value: unknown) => () => Promise.resolve(value)
const failure = (message: string) => () => Promise.reject(new Error(message))

const shown: Array<[string, () => Promise<unknown>, boolean]> = [
  ['the core got an answer from the service: the sign-in stays mandatory', answer({ verdict: 'up' }), false],
  ['every probe hit a network error, a timeout or a 5xx: Millida is down', answer({ verdict: 'down' }), true],
  ['no internet at all', answer({ verdict: 'offline' }), true],
  ['an old core without the command must never open the way around the sign-in', failure('command api_reachability not found'), false],
  ['a failed call is not a verdict', failure('ipc timed out'), false],
  ['no bridge (browser preview)', failure('no tauri'), false],
  ['an unknown word from a newer core', answer({ verdict: 'maybe' }), false],
  ['a misspelled verdict is not «down»', answer({ verdict: 'Down' }), false],
  ['an empty answer', answer(null), false],
  ['a bare string instead of the object', answer('down'), false],
  ['an answer without the field', answer({}), false],
]

describe('показывать ли «Играть без входа»', () => {
  for (const [why, ask, want] of shown) {
    test(why, async () => {
      expect(offlineEntryAllowed(await askReachability(ask)), why).toBe(want)
    })
  }

  test('до ответа ядра обхода нет', () => {
    expect(offlineEntryAllowed(null)).toBe(false)
    expect(readVerdict(undefined)).toBe('up')
  })
})

const T = Date.parse('2026-11-28T12:00:00Z')

const freshness: Array<[string, number, number, boolean]> = [
  ['just answered', T, T, true],
  ['within the window', T, T + VERDICT_FRESH_MS, true],
  ['older than the window is asked again before letting anyone in', T, T + VERDICT_FRESH_MS + 1, false],
  ['never asked', 0, T, false],
  ['a clock moved back does not stretch an old verdict', T, T - 1, false],
]

describe('годится ли прошлый ответ ядра для входа без входа', () => {
  for (const [why, at, now, want] of freshness) {
    test(why, () => {
      expect(verdictFresh(at, now), why).toBe(want)
    })
  }
})

const calm: ReturnInput = { verdict: 'up', millidaSession: false, gameRunning: false, launching: false, installing: false }

const steps: Array<[string, Partial<ReturnInput>, ReturnType<typeof returnStep>]> = [
  ['Millida answers, nothing runs: the sign-in is mandatory again', {}, 'login'],
  ['Millida answers during a game: the game is never cut off', { gameRunning: true }, 'wait'],
  ['Millida answers while Play prepares the launch', { launching: true }, 'wait'],
  ['Millida answers during an install', { installing: true }, 'wait'],
  ['still down: keep probing', { verdict: 'down' }, 'probe'],
  ['still no internet: keep probing', { verdict: 'offline' }, 'probe'],
  ['still down during a game: keep probing', { verdict: 'down', gameRunning: true }, 'probe'],
  ['a Millida session appeared: the offline stay is over', { millidaSession: true }, 'done'],
  ['a session and a game: nothing to send back', { millidaSession: true, gameRunning: true }, 'done'],
  ['a session while still down', { millidaSession: true, verdict: 'down' }, 'done'],
]

describe('когда вернуть игрока на обязательный вход', () => {
  for (const [why, patch, want] of steps) {
    test(why, () => {
      expect(returnStep({ ...calm, ...patch }), why).toBe(want)
    })
  }
})
