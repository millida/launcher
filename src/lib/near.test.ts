import { afterAll, expect, test } from 'bun:test'

const g = globalThis as unknown as Record<string, unknown>
const had = Object.fromEntries(['IntersectionObserver', 'document', 'getComputedStyle', 'requestAnimationFrame', 'setTimeout'].map((k) => [k, g[k]]))
let tasks: (() => void)[] = []
let asked = 0
const made: Eye[] = []
class Eye {
  seen = new Set<unknown>()
  constructor(public cb: (es: unknown[]) => void, public opts: { root: unknown; rootMargin: string }) {
    made.push(this)
  }
  observe = (el: unknown) => void this.seen.add(el)
  unobserve = (el: unknown) => void this.seen.delete(el)
  disconnect = () => this.seen.clear()
}
const feed = { parentElement: null, isConnected: true, contains: () => true, css: 'auto' }
const card = () => ({ parentElement: feed, isConnected: true }) as unknown as Element
Object.assign(g, {
  IntersectionObserver: Eye,
  document: { body: {} },
  getComputedStyle: (el: { css: string }) => (asked++, { overflowY: el.css }),
  requestAnimationFrame: (f: () => void) => tasks.push(f),
  setTimeout: (f: () => void) => tasks.push(f),
})
afterAll(() => void Object.assign(g, had))
const run = () => {
  while (tasks.length) for (const f of tasks.splice(0)) f()
}
const { whenNear } = await import('./near')

test('a row of cards asks for its feed after the frame, and one observer serves them all', () => {
  const cards = [card(), card(), card()]
  const came: number[] = []
  const offs = cards.map((el, i) => whenNear(el, '500px 0px', () => came.push(i)))
  expect([asked, made.length]).toEqual([0, 0])
  run()
  expect([made.length, made[0]!.seen.size, made[0]!.opts.root]).toEqual([1, 3, feed as unknown])
  offs[2]!()
  made[0]!.cb([{ target: cards[0], isIntersecting: true }, { target: cards[1], isIntersecting: false }])
  made[0]!.cb([{ target: cards[0], isIntersecting: true }])
  expect([came, made[0]!.seen.size]).toEqual([[0], 1])
})

test('a card that left before the frame is never watched', () => {
  tasks = []
  const before = made[0]!.seen.size
  whenNear(card(), '500px 0px', () => {})()
  run()
  expect(made[0]!.seen.size).toBe(before)
})
