import { afterAll, beforeEach, expect, test } from 'bun:test'
import { _resetRenderGate, gateAnimationFrames, keepSmooth, requestBeat } from './renderGate'
import { _setStrainForTest, strained } from './strain'

const g = globalThis as unknown as Record<string, unknown>
const had = { window: g.window, setTimeout: g.setTimeout, now: performance.now }
let clock = 1000
let frames: FrameRequestCallback[] = []
let timers: { at: number; f: () => void }[] = []
const win = { requestAnimationFrame: (cb: FrameRequestCallback) => frames.push(cb), cancelAnimationFrame: () => {}, setTimeout: (f: () => void, ms = 0) => timers.push({ at: clock + ms, f }), clearTimeout: () => {} }
g.window = win
g.setTimeout = win.setTimeout
performance.now = () => clock
afterAll(() => {
  Object.assign(g, { window: had.window, setTimeout: had.setTimeout })
  performance.now = had.now
  _resetRenderGate()
})
/** Экран показывает кадр раз в `dt` миллисекунд. */
const show = (dt: number, seconds: number) => {
  for (const until = clock + seconds * 1000; clock < until; ) {
    const next = clock + dt
    while (timers.some((t) => t.at <= next)) {
      timers.sort((a, b) => a.at - b.at)
      const t = timers.shift()!
      clock = Math.max(clock, t.at)
      t.f()
    }
    clock = next
    for (const f of frames.splice(0)) f(clock)
  }
}
beforeEach(() => {
  frames = []
  timers = []
  _setStrainForTest(false)
  _resetRenderGate()
  gateAnimationFrames(win as unknown as Window)
})
const raf = (cb: FrameRequestCallback) => (win.requestAnimationFrame as unknown as (cb: FrameRequestCallback) => number)(cb)

test('a loop that gets ten frames a second takes the load off the window', () => {
  let on = true
  const loop = () => void (on && raf(loop))
  raf(loop)
  show(1000 / 60, 10)
  expect(strained()).toBe(false)
  show(100, 7)
  expect(strained()).toBe(true)
  on = false
})

test('the slow beat of the backdrop counts too, its own pace does not', () => {
  let on = true
  const loop = () => void (on && requestBeat(loop))
  requestBeat(loop)
  show(1000 / 60, 10)
  expect(strained()).toBe(false)
  show(100, 7)
  expect(strained()).toBe(true)
  on = false
})

test('a frame asked now and then is not a slow loop', () => {
  for (let i = 0; i < 60; i++) {
    raf(() => {})
    show(1000 / 60, 0.3)
  }
  expect(strained()).toBe(false)
})

test('the hero and the backdrop share the frames: they are not counted twice', () => {
  let on = true
  const loop = () => void (on && raf(loop))
  const back = () => void (on && requestBeat(back))
  raf(loop)
  requestBeat(back)
  show(100, 2.6)
  expect(strained()).toBe(false)
  show(100, 1)
  expect(strained()).toBe(true)
  on = false
})

test('a chest plays to the end as it began: the switch waits for the scene to close', () => {
  let on = true
  const loop = () => void (on && raf(loop))
  raf(loop)
  const done = keepSmooth()
  show(100, 12)
  expect(strained()).toBe(false)
  done()
  show(100, 7)
  expect(strained()).toBe(true)
  const again = keepSmooth()
  show(1000 / 60, 90)
  expect(strained()).toBe(true)
  again()
  show(1000 / 60, 6)
  expect(strained()).toBe(false)
  on = false
})
