import { afterAll, beforeEach, expect, test } from 'bun:test'

interface Move {
  timeline: unknown
  effect: { target: { isConnected: boolean } | null; getComputedTiming: () => { endTime: number; fill: string } } | null
  playState: string
  playbackRate: number
  animationName?: string
  transitionProperty?: string
  tell: Record<string, () => void>
  addEventListener: (name: string, f: () => void) => void
}
const g = globalThis as unknown as Record<string, unknown>
const had = { Element: g.Element, Document: g.Document, setTimeout: g.setTimeout, now: performance.now }
let clock = 1000
let timers: { at: number; f: () => void }[] = []
let onPage: Move[] = []
const move = (el: { isConnected: boolean }, more: Partial<Move> = {}, fill = 'backwards', endTime = 200): Move => {
  const a: Move = {
    timeline: 'линия',
    effect: { target: el, getComputedTiming: () => ({ endTime, fill }) },
    playState: 'running',
    playbackRate: 1,
    tell: {},
    addEventListener: (name, f) => void (a.tell[name] = f),
    ...more,
  }
  return a
}
class El {
  isConnected = true
  animate(_: unknown, o: { fill?: string; endTime?: number } = {}) {
    return move(this, {}, o.fill, o.endTime)
  }
  getAnimations() {
    return onPage.filter((a) => a.effect?.target === (this as unknown))
  }
}
class Doc {
  getAnimations() {
    return onPage
  }
}
g.Element = El
g.Document = Doc
performance.now = () => clock
g.setTimeout = (f: () => void, ms = 0) => timers.push({ at: clock + ms, f })
const { keepAnimations, releaseAnimations, _given } = await import('./animGate')
releaseAnimations(true)
afterAll(() => {
  Object.assign(g, { Element: had.Element, Document: had.Document, setTimeout: had.setTimeout })
  performance.now = had.now
})
const pass = (ms: number) => {
  for (const until = clock + ms; clock < until; ) {
    clock = Math.min(until, clock + 500)
    for (const t of timers.filter((x) => x.at <= clock)) {
      timers.splice(timers.indexOf(t), 1)
      t.f()
    }
  }
}
beforeEach(() => {
  keepAnimations(true)
  keepAnimations(false)
  onPage = []
  pass(3000)
})

test('a move is let go once its end was told, and nobody has to come for it', () => {
  const a = new El().animate(null)
  a.playState = 'finished'
  pass(4000)
  // «Доиграло» видно раньше события: снять линию сейчас — и конец не придёт никогда.
  expect(a.timeline).toBe('линия')
  a.tell.finish!()
  pass(2000)
  expect(a.timeline).toBe(null)
  expect(timers.length).toBe(0)
})

test('a cancelled move is let go after its event too', () => {
  const a = new El().animate(null)
  a.playState = 'idle'
  pass(2000)
  expect(a.timeline).toBe('линия')
  a.tell.cancel!()
  pass(2000)
  expect(a.timeline).toBe(null)
})

test('a move whose element is gone waits for its end, and not for ever', () => {
  const el = new El()
  const a = el.animate(null)
  el.isConnected = false
  pass(4000)
  expect(a.timeline).toBe('линия')
  pass(4000)
  expect(a.timeline).toBe(null)
})

test('a move paused on the page is not touched', () => {
  const a = new El().animate(null)
  a.playState = 'paused'
  pass(60_000)
  expect(a.timeline).toBe('линия')
})

test('a pose held by the fill stays as long as its element', () => {
  const el = new El()
  const a = el.animate(null, { fill: 'forwards' })
  a.playState = 'finished'
  a.tell.finish!()
  pass(60_000)
  expect(a.timeline).toBe('линия')
  el.isConnected = false
  new El().animate(null)
  pass(2000)
  expect(a.timeline).toBe(null)
})

test('loops handed out by getAnimations are let go with their screen', () => {
  const el = new El()
  const loop = move(el, { animationName: 'shine' }, 'none', Number.POSITIVE_INFINITY)
  const shown = move(el, { animationName: 'in', playState: 'finished' })
  onPage = [loop, shown]
  new Doc().getAnimations()
  pass(2000)
  expect([loop.timeline, shown.timeline]).toEqual(['линия', 'линия'])
  el.isConnected = false
  new El().animate(null)
  pass(2000)
  expect([loop.timeline, shown.timeline]).toEqual([null, null])
})

test('a transition is let go by its time, without asking it', () => {
  const t = move(new El(), { transitionProperty: 'opacity' })
  Object.defineProperty(t, 'playState', {
    get() {
      throw new Error('пересчёт стилей')
    },
  })
  onPage = [t]
  new Doc().getAnimations()
  pass(2000)
  expect(t.timeline).toBe('линия')
  pass(5000)
  new El().animate(null)
  pass(2000)
  expect(t.timeline).toBe(null)
})

test('an engine that cannot take the timeline off drops the element instead', () => {
  const a = new El().animate(null) as Move
  Object.defineProperty(a, 'timeline', { get: () => 'линия' })
  a.tell.finish!()
  pass(2000)
  expect(a.effect).toBe(null)
  expect(_given()).toBe(0)
})

test('the switch gives the engine its animations back', () => {
  const a = new El().animate(null)
  a.tell.finish!()
  keepAnimations(true)
  const b = new El().animate(null)
  b.tell.finish?.()
  pass(10_000)
  expect([a.timeline, b.timeline, _given()]).toEqual(['линия', 'линия', 0])
  keepAnimations(false)
})
