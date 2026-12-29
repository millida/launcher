import { describe, expect, test } from 'bun:test'
import { AUTO_S, autoOf, blowsFor, climb, FALSE_STOP_S, GAP_S, holdOf, jumpsOf, kick, OPEN_S, PAUSE_S, Taps, TOP_LEVEL, turned, WAIT_S } from './taps'

/** Frames of 60 Hz; `press` — seconds at which the hand presses. Returns the moments of the blows. */
function play(of: number, press: number[] = [], free: (t: number) => boolean = () => true) {
  const taps = new Taps(of, 0), at: number[] = [], hands = [...press].sort((a, b) => a - b)
  for (let i = 0; i < 1200 && !taps.over; i++) {
    const t = i / 60
    while (hands.length && hands[0]! <= t) hands.shift(), taps.press(t)
    if (taps.due(t, free(t))) at.push(t)
  }
  return at
}

describe('blows of the chest', () => {
  test('nobody presses: the chest waits for the hand, then opens by itself, and not sooner than in six seconds', () => {
    for (const of of [8, 5, 4]) {
      const at = play(of)
      expect(at.length).toBe(of)
      expect(at[0]!).toBeCloseTo(WAIT_S, 1)
      expect(at[of - 1]!).toBeGreaterThanOrEqual(OPEN_S - 0.02)
      expect(at[of - 1]!).toBeLessThan(OPEN_S + 0.3)
    }
  })
  test('the hand has the say: not a blow of its own between two presses, and only a pause brings them back', () => {
    const at = play(8, [0.3, 1.2, 2.1])
    expect(at.slice(0, 3).map((t) => Math.round(t * 10) / 10)).toEqual([0.3, 1.2, 2.1])
    expect(at[3]!).toBeCloseTo(2.1 + PAUSE_S, 1)
    expect(at[4]! - at[3]!).toBeCloseTo(AUTO_S, 1)
  })
  test('a chest of a row beats by itself from the start', () => {
    const taps = new Taps(2, 0, 0.2), at: number[] = []
    for (let i = 0; i < 120 && !taps.over; i++) if (taps.due(i / 60, true)) at.push(i / 60)
    expect(at.map((t) => Math.round(t * 10) / 10)).toEqual([0.2, 0.4])
  })
  test('a press is a blow in the same frame', () => {
    expect(play(8, [0.2])[0]!).toBeCloseTo(0.2, 1)
  })
  test('eight presses in one frame: none is lost, each is seen, ten a second', () => {
    const at = play(8, Array(8).fill(0.15))
    expect(at.length).toBe(8)
    at.slice(1).forEach((t, i) => expect(t - at[i]!).toBeGreaterThanOrEqual(GAP_S - 0.001))
    expect(at[7]!).toBeLessThan(1.2)
  })
  test('the last blow waits for the answer, the others do not', () => {
    const at = play(8, [], (t) => t > 6)
    expect(at.filter((t) => t < 6).length).toBe(7)
    expect(at[7]!).toBeGreaterThan(6)
  })
  test('how many: bought, of every day, one after another', () => {
    expect([blowsFor(false, 0), blowsFor(true, 0), blowsFor(false, 1), blowsFor(true, 1), blowsFor(false, 2), blowsFor(false, 9)]).toEqual([8, 5, 4, 4, 2, 2])
  })
})

describe('light of the seams', () => {
  test('chances stand on the third, fifth and seventh blow, and never on the last', () => {
    expect(jumpsOf(8)).toEqual([3, 5, 7])
    for (const of of [2, 4, 5, 8]) for (const at of jumpsOf(of)) expect(at > 0 && at < of).toBe(true)
  })
  test('it always ends on the level of the prize, whatever the chance says', () => {
    for (const of of [2, 4, 5, 8])
      for (let target = 0; target <= TOP_LEVEL; target++)
        for (const luck of [() => 0, () => 0.999, Math.random]) {
          const chances = jumpsOf(of)
          let level = 0
          chances.forEach((_, i) => (level += climb(level, target, chances.length - i, luck)))
          expect(level).toBe(target)
        }
  })
  test('a cheap thing may jump late: the first chances do not tell', () => {
    expect(climb(0, 1, 3, () => 0.9)).toBe(0)
    expect(climb(0, 1, 3, () => 0.1)).toBe(1)
  })
})

describe('shadow of the thing', () => {
  test('the dearer, the longer', () => {
    for (let i = 1; i <= TOP_LEVEL; i++) expect(holdOf(i)).toBeGreaterThanOrEqual(holdOf(i - 1))
  })
  test('a dear one stands still in the middle and still makes the whole turn', () => {
    const half = (holdOf(5) - FALSE_STOP_S) / 2
    expect(turned(half + 0.01, 5)).toBeCloseTo(turned(half + FALSE_STOP_S - 0.01, 5), 5)
    expect(turned(holdOf(5), 5)).toBe(1)
    expect(turned(0, 5)).toBe(0)
  })
})

test('a blow squeezes at once and is over before the next one by itself', () => {
  expect(kick(0, 1).sy).toBeLessThan(0.95)
  expect(kick(0.11, 1).up).toBeGreaterThan(0.01)
  expect(kick(Math.min(AUTO_S, autoOf(8)), 1)).toEqual({ sx: 1, sy: 1, up: 0, push: 0, roll: 0 })
})
