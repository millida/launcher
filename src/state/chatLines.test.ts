import { expect, test } from 'bun:test'

Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, configurable: true })
const { lineOf } = await import('./chatLines')

test('the line is the last message that can be read: not deleted, not failed', () => {
  expect(lineOf([{ text: 'привет', ts: 1 }, { text: 'x', deleted: true, ts: 2 }, { text: 'y', me: true, state: 'failed', ts: 3 }], 5)).toEqual({ at: 5, text: 'привет', me: false, read: false, from: '' })
})

test('two blue ticks only when the friend has read up to it', () => {
  expect(lineOf([{ text: 'иду', me: true, ts: 10 }], 10, 9)?.read).toBe(false)
  expect(lineOf([{ text: 'иду', me: true, ts: 10 }], 10, 10)?.read).toBe(true)
})
