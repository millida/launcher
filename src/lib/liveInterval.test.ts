import { afterEach, beforeEach, expect, test } from 'bun:test'
import { _resetRenderGate, _setQuietForTest } from './renderGate'
import { liveInterval } from './liveInterval'

const g = globalThis as unknown as { window?: unknown }
const had = g.window
let timers = new Map<number, () => void>()

beforeEach(() => {
  let next = 0
  timers = new Map()
  g.window = {
    setInterval: (f: () => void) => (timers.set(++next, f), next),
    clearInterval: (id: number) => void timers.delete(id),
  }
  _resetRenderGate()
})
afterEach(() => {
  _resetRenderGate()
  g.window = had
})

test('в тишине не тикает, проснулось — один тик сразу и дальше по расписанию', () => {
  let n = 0
  const stop = liveInterval(() => n++, 40)
  expect(timers.size).toBe(1)
  _setQuietForTest(true)
  expect(timers.size).toBe(0)
  _setQuietForTest(false)
  expect([n, timers.size]).toEqual([1, 1])
  stop()
  expect(timers.size).toBe(0)
})

// 24.12.2026: огонёк «выезжал», пока окно спало; первый же тик после возврата отменял проезд, а таймер
// заводился снова — 25 раз в секунду он ставил новое ожидание, и окно падало с нехваткой памяти.
test('тик, который сам отменил таймер, не заводит его снова', () => {
  _setQuietForTest(true)
  let n = 0
  const stop: () => void = liveInterval(() => {
    n++
    stop()
  }, 40)
  _setQuietForTest(false)
  expect([n, timers.size]).toEqual([1, 0])
  _setQuietForTest(true)
  _setQuietForTest(false)
  expect([n, timers.size]).toEqual([1, 0])
})
