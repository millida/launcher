import { expect, test } from 'bun:test'
import { isTap } from './heroTap'

test('a tap is short and still, a drag is not', () => {
  const from = { x: 100, y: 100, at: 1000 }
  expect(isTap(from, { x: 102, y: 101, at: 1120 })).toBe(true)
  expect(isTap(from, { x: 104, y: 100, at: 1120 })).toBe(false)
  expect(isTap(from, { x: 100, y: 100, at: 1300 })).toBe(false)
})
