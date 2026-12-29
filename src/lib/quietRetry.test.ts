import { describe, expect, test } from 'bun:test'
import { QUIET_ATTEMPTS, passing, quietRetry, type QuietDeps } from './quietRetry'

const DNS = new Error('нет связи (Этот хост неизвестен. (os error 11001))')

function rig() {
  const timers: { run: () => void; ms: number }[] = []
  const online = new Set<() => void>()
  let asked = 0
  const deps: QuietDeps = {
    setTimer: (run, ms) => {
      const t = { run, ms }
      timers.push(t)
      return t
    },
    clearTimer: (id) => void timers.splice(timers.indexOf(id as (typeof timers)[number]), 1),
    onOnline: (run) => {
      online.add(run)
      return () => void online.delete(run)
    },
  }
  return { timers, online, asked: () => asked, retry: quietRetry(() => void asked++, deps) }
}

describe('what is worth asking again', () => {
  const cases: [string, boolean, string][] = [
    ['нет связи (Этот хост неизвестен. (os error 11001) — адрес сервера не определился)', true, 'the computer has just started, the network is not up'],
    ['нет связи (operation timed out — сервер не ответил вовремя: проверь интернет и VPN)', true, 'no answer in time'],
    ['http 502', true, 'the service restarts'],
    ['http 503: Сервис сейчас перегружен. Повторите запрос через пару секунд.; Retry-After: 12', true, 'the service named the pause itself'],
    ['backoff: retry in 7s', true, 'our own gate asks to wait'],
    ['http 403: Forbidden', false, 'a refusal stays a refusal'],
    ['http 404: Игрок Millida не найден', false, 'an answer, not a failure'],
  ]
  for (const [text, want, why] of cases) test(why, () => expect(passing(new Error(text))).toBe(want))
})

describe('quietRetry', () => {
  test('the first failures stay quiet, then the player is told while the attempts go on', () => {
    const r = rig()
    const quiet = Array.from({ length: QUIET_ATTEMPTS + 1 }, () => r.retry.fail(DNS))
    expect(quiet).toEqual([true, true, false, false])
    expect(r.timers).toHaveLength(1)
  })

  test('the network coming back asks at once and only once', () => {
    const r = rig()
    r.retry.fail(DNS)
    for (const run of [...r.online]) run()
    expect(r.asked()).toBe(1)
    expect([r.timers.length, r.online.size]).toEqual([0, 0])
  })

  test('the pause grows and never exceeds five minutes', () => {
    const r = rig()
    for (let i = 0; i < 9; i++) r.retry.fail(DNS)
    expect(r.timers[0]!.ms).toBeLessThanOrEqual(300_000)
    expect(r.timers[0]!.ms).toBeGreaterThanOrEqual(3_000)
  })

  test('the timers give up after ten attempts, the network event still wakes it', () => {
    const r = rig()
    for (let i = 0; i < 11; i++) r.retry.fail(DNS)
    expect([r.timers.length, r.online.size]).toEqual([0, 1])
  })

  test('a refusal is told at once and not repeated', () => {
    const r = rig()
    expect(r.retry.fail(new Error('http 403: Forbidden'))).toBe(false)
    expect([r.timers.length, r.online.size]).toEqual([0, 0])
  })

  test('a pause of our own gate is not a failed attempt: it is asked again when the pause ends', () => {
    const r = rig()
    for (let i = 0; i < 6; i++) expect(r.retry.fail(new Error('backoff: retry in 21s'))).toBe(true)
    expect(r.timers.map((t) => t.ms)).toEqual([21_000])
    r.timers[0]!.run()
    expect(r.asked()).toBe(1)
    const quiet = Array.from({ length: QUIET_ATTEMPTS }, () => r.retry.fail(DNS))
    expect(quiet).toEqual([true, true, false])
    expect(r.retry.fail(new Error('backoff: retry in 5s'))).toBe(false)
  })

  test('success forgets the failures', () => {
    const r = rig()
    r.retry.fail(DNS)
    r.retry.fail(DNS)
    r.retry.stop()
    expect([r.timers.length, r.online.size]).toEqual([0, 0])
    expect(r.retry.fail(DNS)).toBe(true)
  })
})
