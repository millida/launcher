import { expect, test } from 'bun:test'
import { keepWaiting, screenFrame, whenIdle } from './idle'
import { takeStage } from './renderGate'

const cases: Array<[string, boolean, number, number, number, boolean, number?]> = [
  ['a frame with time to spare is taken at once', false, 12, 100, 5000, false],
  ['a busy frame before the deadline waits for a freer one', false, 4.6, 1000, 5000, true],
  ['30.10: a 144 Hz frame never has 8 ms free, past the deadline it loads anyway', false, 4.6, 6000, 5000, false],
  ['29.12: on a 144 Hz screen half a free frame is enough', false, 4.6, 100, 5000, false, 6.9],
  ['a 144 Hz frame that is mostly busy still waits', false, 1.5, 100, 5000, true, 6.9],
  ['a slow 30 Hz screen asks for no more than before', false, 9, 100, 5000, false, 33.3],
  ['the browser ran out of patience: run now', true, 0, 100, 5000, false],
]

for (const [why, didTimeout, remaining, waited, maxWait, wait, frame] of cases)
  test(why, () => expect(keepWaiting(didTimeout, remaining, waited, maxWait, frame), why).toBe(wait))

test('the screen frame is told by the short gaps, dropped frames do not count', () => {
  expect(screenFrame([6.9, 6.9, 13.8, 6.9, 27.6, 6.9, 6.9, 48, 6.9, 13.8, 6.9, 6.9])).toBeCloseTo(6.9)
  expect(screenFrame([16.7, 16.6, 33.4, 16.7, 16.7, 50, 16.7, 33.4, 16.7, 16.6, 16.7, 16.7])).toBeCloseTo(16.7, 0)
  expect(screenFrame(Array(12).fill(120)), 'a window that barely draws').toBeCloseTo(33.3, 0)
})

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
