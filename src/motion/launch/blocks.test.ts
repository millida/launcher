import { describe, expect, test } from 'bun:test'
import { BLOCKS, Frame } from './blocks'
import { BLOCK, FALL_S, FRAMED_S } from './steps'

const run = (f: Frame, s: number, dt = 1 / 60) => {
  let hits = 0
  for (let t = 0; t < s; t += dt) {
    f.step(dt)
    hits += f.hits.length
  }
  return hits
}

describe('the frame of the portal', () => {
  test('every block comes to its place with one hit and the frame stands in time', () => {
    const f = new Frame()
    f.raise()
    expect(run(f, FRAMED_S)).toBe(BLOCKS)
    expect(f.standing).toBe(true)
    run(f, 0.8)
    for (const b of f.bodies) {
      expect(b.at.distanceTo(b.home)).toBeLessThan(0.05)
      expect(b.size).toBe(1)
    }
  })
  test('blocks shake but never leave the frame', () => {
    const f = new Frame()
    f.raise()
    let worst = 0
    for (let t = 0; t < 2; t += 1 / 60) {
      f.step(1 / 60)
      for (const b of f.bodies) if (b.mode === 'set') worst = Math.max(worst, b.at.distanceTo(b.home))
    }
    expect(worst).toBeGreaterThan(0.3)
    expect(worst).toBeLessThan(BLOCK * 0.25)
  })
  test('a dropped frame falls on the floor, not through it, and is gone', () => {
    const f = new Frame()
    f.raise()
    run(f, 2)
    f.drop()
    let low = Infinity
    for (let t = 0; t < 1; t += 1 / 60) {
      f.step(1 / 60)
      for (const b of f.bodies) low = Math.min(low, b.at.y)
    }
    expect(low).toBeGreaterThan(BLOCK * 0.4)
    expect(Math.max(...f.bodies.map((b) => b.at.y))).toBeLessThan(BLOCK * 3.2)
    run(f, FALL_S - 1)
    expect(f.empty).toBe(true)
  })
  test('a cancel in the middle and a new start pick the blocks up from the floor', () => {
    const f = new Frame()
    f.raise()
    run(f, 0.6)
    f.drop()
    run(f, 0.4)
    const from = f.bodies.map((b) => b.at.clone())
    f.raise()
    f.step(1 / 60)
    f.bodies.forEach((b, i) => {
      if (b.size > 0.5) expect(b.at.distanceTo(from[i]!)).toBeLessThan(BLOCK)
    })
    run(f, 2)
    expect(f.standing).toBe(true)
  })
})
