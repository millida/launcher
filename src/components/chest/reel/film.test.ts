import { describe, expect, test } from 'bun:test'
import { byScreen, frameAt, Pace, sharp } from './film'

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
  test('for the statistics: pictures shown and the time they had', () => {
    const pace = new Pace()
    for (let i = 0; i <= 120; i++) pace.see(1000 + i * 16.7, i % 2 === 0, 60)
    expect(pace.total.n).toBe(60)
    expect(Math.round((pace.total.n * 1000) / pace.total.ms)).toBe(30)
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

describe('every frame of the film is seen once', () => {
  /** `hz` — the screen, `shake` — how far the clock of the window trembles, ms; whole milliseconds, as in WebKit. */
  const seen = (hz: number, shake: number, seconds = 10) => {
    let t0 = 5000, shown = -1, twice = 0, lost = 0
    const start = t0, wave = [0, 1, -1, 0.6, -0.8, 0.3, -0.4, 0.9]
    for (let i = 0; i < seconds * hz; i++) {
      const now = Math.round(start + (i * 1000) / hz + (i ? wave[(i * 5) % 8]! * shake : 0)), r = frameAt(now, t0, 60)
      t0 = r.t0
      // The first tenth of a second is for finding the place.
      if (i > hz / 10) (twice += hz <= 61 && r.want === shown ? 1 : 0), (lost += Math.max(0, r.want - shown - 1))
      shown = Math.max(shown, r.want)
    }
    return { twice, lost, moved: Math.abs(t0 - start) }
  }
  test('the trembling clock of WebKit', () => {
    expect(seen(60, 3)).toMatchObject({ twice: 0, lost: 0 })
    expect(seen(120, 3).lost).toBe(0)
  })
  test('a screen a little faster or slower than the film', () => {
    // 59.94 Hz over ten seconds: more than half a frame of difference, and the film follows the screen.
    for (const hz of [59.94, 60.06]) expect(seen(hz, 1)).toMatchObject({ twice: 0, lost: 0 })
    expect(seen(59.94, 1).moved).toBeLessThan(25)
  })
  test('75 and 144 Hz lose nothing', () => {
    expect(seen(75, 1).lost).toBe(0)
    expect(seen(144, 1).lost).toBe(0)
  })
})
