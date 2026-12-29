import { expect, test } from 'bun:test'
import { paceOf } from './linuxWindow'

test('a steady window reports its rate and an ordinary frame as the longest', () => {
  const stamps = Array.from({ length: 301 }, (_, i) => (i * 1000) / 60)
  expect(paceOf(stamps)).toEqual({ fps: 60, worstMs: 17 })
})

test('two frames a second are reported as two, with the half-second frame', () => {
  expect(paceOf([0, 500, 1000, 1500, 2000])).toEqual({ fps: 2, worstMs: 500 })
})

test('one long stall shows in the longest frame even when the rate looks fine', () => {
  const stamps = [...Array.from({ length: 200 }, (_, i) => i * 16), 199 * 16 + 700]
  expect(paceOf(stamps)?.worstMs).toBe(700)
})

test('nothing is claimed from less than two frames', () => {
  expect(paceOf([])).toBeNull()
  expect(paceOf([10])).toBeNull()
  expect(paceOf([10, 10])).toBeNull()
})
