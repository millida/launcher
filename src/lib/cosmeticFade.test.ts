import { describe, expect, it } from 'bun:test'
import { Object3D } from 'three'
import { FADE_IN, FADE_OUT, Fade, leaverOf, setLeaver } from './cosmeticFade'

/** Seconds since the effect was put on, when it was taken off (null: still worn) -> how much of it is seen. */
const CASES: { at: number; off: number | null; low: number; high: number; why: string }[] = [
  { at: 0, off: null, low: 0, high: 0, why: 'a ring of fire must not pop in at full strength' },
  { at: FADE_IN / 2, off: null, low: 0.4, high: 0.6, why: 'half way in, half seen' },
  { at: FADE_IN, off: null, low: 1, high: 1, why: 'after the way in it is whole' },
  { at: 60, off: null, low: 1, high: 1, why: 'and stays whole while it is worn' },
  { at: 10 + FADE_OUT / 2, off: 10, low: 0.4, high: 0.6, why: 'half way out, half seen' },
  { at: 10 + FADE_OUT, off: 10, low: 0, high: 0, why: 'gone at the end' },
  { at: 0.1, off: 0.1, low: 0, high: 0.2, why: 'taken off at once, it must not flash up to full first' },
]

describe('an effect comes and goes softly', () => {
  for (const c of CASES) {
    it(`${c.at.toFixed(2)} s, off ${c.off ?? 'never'}: ${c.why}`, () => {
      let now = 0
      const fade = new Fade(() => now * 1000)
      if (c.off !== null) {
        now = c.off
        fade.leave(() => {})
      }
      now = c.at
      const level = fade.level()
      expect(level, c.why).toBeGreaterThanOrEqual(c.low)
      expect(level, c.why).toBeLessThanOrEqual(c.high)
    })
  }

  it('lets the object go exactly once, at the end of the way out', () => {
    let now = 0
    let gone = 0
    const fade = new Fade(() => now * 1000)
    now = 5
    fade.leave(() => (gone += 1))
    fade.leave(() => (gone += 10))
    now = 5 + FADE_OUT / 2
    fade.level()
    expect(gone, 'still fading: the engine must keep it').toBe(0)
    now = 5 + FADE_OUT + 0.01
    fade.level()
    fade.level()
    expect(gone, 'one removal, whoever asked twice').toBe(1)
  })

  it('an ordinary item has no way out: it is taken off at once', () => {
    const hat = new Object3D()
    expect(leaverOf(hat)).toBeNull()
    setLeaver(hat, () => {})
    expect(leaverOf(hat), 'an effect says how it leaves').not.toBeNull()
  })
})
