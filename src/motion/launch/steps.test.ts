import { describe, expect, test } from 'bun:test'
import { BLOCKS, GONE, framed, hop, inside, lay, over, start, step, type Scene } from './steps'

const run = (s: Scene, seconds: number, dt = 1 / 60) => {
  for (let t = 0; t < seconds; t += dt) step(s, dt)
}

describe('launch steps', () => {
  test('the frame grows with the launch and never ahead of it', () => {
    const s = start()
    s.built = 0.5
    run(s, 2)
    expect(s.laid.filter((a) => a >= 0).length).toBe(7)
    expect(s.way).toBe(0)
  })
  test('a ready game takes the hero into the portal within a second and a half', () => {
    const s = start()
    s.built = 1
    run(s, 1)
    s.goal = 'in'
    run(s, 1.4)
    expect(framed(s)).toBe(true)
    expect(inside(s)).toBe(true)
  })
  test('he comes back to where he stood and nothing is left behind', () => {
    const s = start()
    s.goal = 'in'
    run(s, 3)
    s.goal = 'out'
    run(s, 2)
    expect(over(s)).toBe(true)
    expect(s.way).toBe(0)
    expect(s.turn).toBe(0)
    expect(s.sword).toBe(0)
    expect(s.lit).toBe(0)
    for (let i = 0; i < BLOCKS; i++) expect(lay(s, i).size).toBe(0)
  })
  test('a cancel on the run turns him round without a jump in place', () => {
    const s = start()
    s.goal = 'in'
    while (s.way < GONE / 2) step(s, 1 / 60)
    const at = s.way
    s.goal = 'out'
    step(s, 1 / 60)
    expect(Math.abs(s.way - at)).toBeLessThan(2)
    run(s, 2)
    expect(over(s)).toBe(true)
  })
  test('the hop starts and ends on its feet', () => {
    expect(hop(0)).toBe(0)
    expect(hop(GONE)).toBeCloseTo(11, 5)
  })
})
