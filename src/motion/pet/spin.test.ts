import { describe, expect, test } from 'bun:test'
import { Spin } from './spin'

const HOME = 0.4
const K = 0.012
/** Кадры с углом и скоростью после того, как руку убрали. */
const after = (s: Spin, seconds: number, dt = 1 / 60) => {
  const out: { yaw: number; v: number }[] = []
  let was = s.yaw
  for (let t = 0; t < seconds; t += dt) {
    const yaw = s.step(dt, HOME)
    out.push({ yaw, v: (yaw - was) / dt })
    was = yaw
  }
  return out
}
const fling = (pxPerFrame: number, frames = 12) => {
  const s = new Spin(HOME, K)
  let at = 1000
  let x = 0
  s.grab(x, at)
  for (let i = 0; i < frames; i++) s.drag((x += pxPerFrame), (at += 16))
  s.release(at + 8)
  return s
}
const faces = (yaw: number) => Math.abs(Math.atan2(Math.sin(yaw - HOME), Math.cos(yaw - HOME)))

describe('turning the figure by hand', () => {
  test('goes with the hand one to one', () => {
    const s = new Spin(HOME, K)
    s.grab(50, 0)
    s.drag(150, 16)
    expect(s.yaw).toBeCloseTo(HOME + 100 * K, 6)
    s.drag(50, 32)
    expect(s.yaw).toBeCloseTo(HOME, 6)
  })
  for (const speed of [3, 10, 30, 60])
    test(`let go at ${speed} px a frame: no jerk, ends face to the player`, () => {
      const s = fling(speed)
      const v0 = s.vel
      const run = after(s, 8)
      expect(Math.abs(run[0]!.v - v0)).toBeLessThan(Math.abs(v0) * 0.12 + 0.4)
      for (let i = 1; i < run.length; i++) expect(Math.abs(run[i]!.v - run[i - 1]!.v)).toBeLessThan(1.1)
      expect(faces(run[run.length - 1]!.yaw)).toBeLessThan(0.002)
      expect(s.calm).toBe(true)
    })
  test('held still and let go: comes back the short way without passing the back', () => {
    const s = new Spin(HOME, K)
    s.grab(0, 0)
    s.drag(150, 100)
    s.release(600)
    const run = after(s, 3)
    expect(Math.max(...run.map((r) => r.yaw))).toBeLessThanOrEqual(HOME + 150 * K + 1e-6)
    expect(Math.min(...run.map((r) => r.yaw))).toBeGreaterThan(HOME - 0.12)
    expect(run.findIndex((r) => faces(r.yaw) < 0.05) / 60).toBeLessThan(1.1)
  })
  test('a hard fling counts the turns', () => {
    const s = fling(60)
    after(s, 8)
    expect(s.turns).toBeGreaterThan(2.5)
    const calm = fling(4)
    after(calm, 8)
    expect(calm.turns).toBeLessThan(1)
  })
  test('the same at 30 and 144 frames a second', () => {
    const at = (fps: number) => {
      const s = fling(25)
      after(s, 0.8, 1 / fps)
      return s.yaw
    }
    expect(Math.abs(at(30) - at(144))).toBeLessThan(0.25)
  })
})
