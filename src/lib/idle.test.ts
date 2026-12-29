import { expect, test } from 'bun:test'
import { keepWaiting, whenIdle } from './idle'
import { takeStage } from './renderGate'

const cases: Array<[string, boolean, number, number, number, boolean]> = [
  ['a frame with time to spare is taken at once', false, 12, 100, 5000, false],
  ['a busy frame before the deadline waits for a freer one', false, 4.6, 1000, 5000, true],
  ['30.10: a 144 Hz frame never has 8 ms free, past the deadline it loads anyway', false, 4.6, 6000, 5000, false],
  ['the browser ran out of patience: run now', true, 0, 100, 5000, false],
]

for (const [why, didTimeout, remaining, waited, maxWait, wait] of cases)
  test(why, () => expect(keepWaiting(didTimeout, remaining, waited, maxWait), why).toBe(wait))

// 27.12.2026: a chest opened, and three seconds after the last hit the other screens loaded under its prize — a jerk of 0.1–0.2 s.
test('nothing loads under a scene that takes the whole window, it runs once the scene is over', async () => {
  const g = globalThis as Record<string, unknown>, was = { window: g.window, document: g.document }
  const none = () => {}
  Object.assign(g, { window: Object.assign({ setTimeout, clearTimeout, addEventListener: none, removeEventListener: none }), document: { hidden: false } })
  try {
    const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
    const free = takeStage({ contains: () => false } as unknown as Element)
    let ran = false
    const stop = whenIdle(() => void (ran = true), 20, 60)
    await wait(200)
    expect(ran).toBe(false)
    free()
    await wait(700)
    expect(ran).toBe(true)
    stop()
  } finally {
    Object.assign(g, was)
  }
})
