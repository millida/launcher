import { afterAll, expect, test } from 'bun:test'
import { _resetRenderGate, _setGateForTest, gateAnimationFrames } from './renderGate'

// 24.12.2026: в покое окно само двигает вечные CSS-циклы. Время, записанное в цикл снятого элемента, оживляет анимацию, и
// браузер держит её вместе со всем экраном до закрытия лаунчера: магазин оставлял до 2 600 узлов на заход.
const g = globalThis as unknown as Record<string, unknown>
const had = Object.fromEntries(['window', 'document', 'setTimeout', 'HTMLElement', 'SVGElement', 'Element'].map((k) => [k, g[k]]))
const waits: (() => void)[] = []
const frames: FrameRequestCallback[] = []
const heard = new Map<string, (e: unknown) => void>()
class El {
  isConnected = true
  dataset: Record<string, string> = {}
  own: unknown[] = []
  getAnimations = () => this.own
}
const loop = (target: El) => {
  const a = { effect: { target, pseudoElement: null, getComputedTiming: () => ({ iterations: Infinity }), getKeyframes: () => [{ easing: 'linear' }] }, animationName: 'spin', playState: 'running', playbackRate: 1, time: 0, writes: 0, cancels: 0, updatePlaybackRate: (r: number) => void (a.playbackRate = r), cancel: () => void a.cancels++, get currentTime() { return a.time }, set currentTime(t: number) { a.time = t; a.writes++ } }
  return a
}
let list: ReturnType<typeof loop>[] = []
const win = { requestAnimationFrame: (cb: FrameRequestCallback) => frames.push(cb), cancelAnimationFrame: () => {}, setTimeout: (f: () => void) => waits.push(f), clearTimeout: () => {} }
Object.assign(g, { HTMLElement: El, SVGElement: El, Element: El, window: win, setTimeout: win.setTimeout })
g.document = { getAnimations: () => list, addEventListener: (n: string, f: (e: unknown) => void) => heard.set(n, f), removeEventListener: (n: string) => heard.delete(n), documentElement: { classList: { toggle: () => {} } } }
afterAll(() => {
  Object.assign(g, had)
  _resetRenderGate()
})
let ts = 0
const beat = () => {
  for (const f of waits.splice(0)) f()
  for (const f of frames.splice(0)) f((ts += 33))
}
const calm = (...loops: typeof list) => {
  _resetRenderGate()
  beat()
  heard.clear()
  list = loops
  gateAnimationFrames(win as unknown as Window)
  _setGateForTest({ calm: true })
}

test('a loop whose element left the page is let go before the next beat writes to it', () => {
  const stays = loop(new El())
  const leaves = loop(new El())
  calm(stays, leaves)
  beat()
  beat()
  expect(leaves.writes).toBeGreaterThan(0)
  const was = leaves.writes
  leaves.effect.target.isConnected = false
  beat()
  expect([leaves.writes, leaves.cancels]).toEqual([was, 1])
  expect(stays.cancels).toBe(0)
  expect(stays.writes).toBeGreaterThan(was)
})

test('a loop taken off by a style is let go when the browser says so, its neighbour goes on', () => {
  const hidden = loop(new El())
  const other = loop(new El())
  calm(hidden, other)
  heard.get('animationcancel')!({ target: hidden.effect.target, animationName: 'spin', pseudoElement: '' })
  beat()
  beat()
  expect([hidden.cancels, hidden.writes, other.cancels]).toEqual([1, 0, 0])
  expect(other.writes).toBeGreaterThan(0)
})

test('a screen that left while nobody touched the window is let go when the window wakes', () => {
  const a = loop(new El())
  calm(a)
  _setGateForTest({ idle: true })
  a.effect.target.isConnected = false
  _setGateForTest({ idle: false, calm: false })
  expect(a.cancels).toBe(1)
})

test('nobody at the window: the loops are paused by style, an appearance on the same element plays on', () => {
  const alone = loop(new El())
  const pair = loop(new El())
  const appears = { ...loop(pair.effect.target), playState: 'running' }
  pair.effect.target.own = [pair, appears]
  calm(alone, pair)
  expect(alone.effect.target.dataset.still).toBeUndefined()
  _setGateForTest({ idle: true })
  expect([alone.effect.target.dataset.still ?? '', pair.effect.target.dataset.still ?? '']).toEqual(['e', ''])
  _setGateForTest({ idle: false })
  expect(alone.effect.target.dataset.still).toBeUndefined()
  beat()
  beat()
  expect(alone.writes).toBeGreaterThan(0)
})
