import { describe, expect, test } from 'bun:test'
import { byScreen, Pace, sharp } from './film'

/** `ms` — the gap before each frame of the window, `shown` — whether the film had a new picture for it. */
const run = (gaps: (i: number) => number, seconds: number, { shown = () => true, fed = true }: { shown?: (i: number) => boolean; fed?: boolean } = {}) => {
  const pace = new Pace()
  let t = 1000, told = 0
  for (let i = 0; t < 1000 + seconds * 1000; i++) (t += gaps(i)), pace.see(t, shown(i), 60, fed) && told++
  return { heavy: pace.heavy, told }
}

describe('does the machine keep up with the film', () => {
  test('60 and 144 Hz screens keep the full film', () => {
    expect(run(() => 16.7, 5).heavy).toBe(false)
    expect(run(() => 7, 5, { shown: (i) => i % 12 < 5 }).heavy).toBe(false)
  })
  test('jerks for longer than a second: the lighter film, asked for once', () => {
    expect(run((i) => (i % 3 ? 17 : 50), 5)).toEqual({ heavy: true, told: 1 })
    expect(run(() => 60, 5).heavy).toBe(true)
  })
  test('the decoder is late while the window draws at full speed', () => {
    expect(run(() => 16.7, 5, { shown: (i) => i % 2 === 0 }).heavy).toBe(true)
  })
  test('an even 30 frames is the saving mode of a laptop', () => {
    expect(run((i) => 33 + (i % 2), 5).heavy).toBe(false)
  })
  test('one stop, a hidden window and a slow line are not weakness', () => {
    expect(run((i) => (i === 40 ? 400 : 16.7), 5).heavy).toBe(false)
    expect(run((i) => (i % 40 ? 16.7 : 3000), 20).heavy).toBe(false)
    expect(run(() => 60, 5, { fed: false }).heavy).toBe(false)
  })
})

test('the first film is the smallest one that fills the window', () => {
  const cuts = [{ w: 2560 }, { w: 1856 }, { w: 1280 }, { w: 848 }], order = (px: number) => byScreen(cuts, px).map((c) => c.w)
  expect(order(2700)).toEqual([2560, 1856, 1280, 848])
  expect(order(1940)).toEqual([2560, 1856, 1280, 848])
  expect(order(1382)).toEqual([1856, 2560, 1280, 848])
  // The smallest film has half the frames: a small window does not get it.
  expect(order(700)[0]).toBe(1280)
})

test('a large screen never gets the smallest film, however slow the line: stretched, it is mud', () => {
  const cuts = [{ w: 2560 }, { w: 1856 }, { w: 1280 }, { w: 848 }], of = (px: number) => sharp(cuts, px).map((c) => c.w)
  expect(of(2200)).toEqual([2560, 1856, 1280])
  expect(of(1100)).toEqual([2560, 1856, 1280, 848])
  expect(sharp([{ w: 1280 }, { w: 848 }], 3800)).toEqual([{ w: 1280 }])
})
