import { describe, expect, test } from 'bun:test'
import { FALL_S, FRAMED_S, GONE, framed, hop, inside, over, start, step, type Scene } from './steps'

const run = (s: Scene, seconds: number, dt = 1 / 60) => {
  for (let t = 0; t < seconds; t += dt) step(s, dt)
}

describe('launch steps', () => {
  test('the whole frame stands whatever the progress, the film shows the progress', () => {
    const s = start()
    s.built = 0.27
    run(s, FRAMED_S + 1.5)
    expect(framed(s)).toBe(true)
    expect(s.film).toBeCloseTo(0.27, 2)
    expect(s.way).toBe(0)
    expect(s.turn).toBe(0)
    expect(s.side).toBe(1)
  })
  test('the film waits for the frame and never runs back', () => {
    const s = start()
    s.built = 0.9
    run(s, FRAMED_S - 0.1)
    expect(s.film).toBe(0)
    run(s, 2)
    s.built = 0.5
    const at = s.film
    run(s, 1)
    expect(s.film).toBeGreaterThanOrEqual(at)
  })
  test('a ready game takes the hero into the portal within two seconds', () => {
    const s = start()
    s.built = 1
    run(s, FRAMED_S)
    s.goal = 'in'
    run(s, 1.6)
    expect(inside(s)).toBe(true)
  })
  test('he comes back to where he stood and nothing is left behind', () => {
    const s = start()
    s.goal = 'in'
    run(s, 4)
    s.goal = 'out'
    run(s, FALL_S + 2)
    expect(over(s)).toBe(true)
    for (const v of [s.way, s.turn, s.sword, s.lit, s.film, s.side]) expect(v).toBe(0)
  })
  test('a cancel on the run turns him round without a jump in place', () => {
    const s = start()
    s.goal = 'in'
    while (s.way < GONE / 2) step(s, 1 / 60)
    const at = s.way
    s.goal = 'out'
    step(s, 1 / 60)
    expect(Math.abs(s.way - at)).toBeLessThan(2)
    run(s, FALL_S + 2)
    expect(over(s)).toBe(true)
  })
  test('the hop starts on the floor and ends on the sill', () => {
    expect(hop(0, 6)).toBe(0)
    expect(hop(GONE, 6)).toBeCloseTo(6, 5)
  })
})
