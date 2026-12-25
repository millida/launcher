import { expect, test } from 'bun:test'
import { readGap } from './gapPay'

const offer = { pack: 'gap-1100', rubies: 1110, left: 10, currency: 'RUB', amountMinor: 15800, fromWallet: false }

test('the sum on the button comes from the service', () => {
  const q = readGap({ name: 'x', price: 1400, balance: 300, short: 1100, arm: 'on', offer })
  expect(q?.short).toBe(1100)
  expect(q?.offer?.left).toBe(10)
  expect(q?.offer?.sum).toContain('158')
})

test('another answer or another group leaves the pack payment', () => {
  expect(readGap({ topupId: 'gap', paid: false, done: false })).toBeNull()
  expect(readGap(null)).toBeNull()
  expect(readGap({ price: 150, short: 40, arm: 'off', offer: null })).toEqual({ price: 150, short: 40, offer: null })
  expect(readGap({ price: 150, short: 40, offer: { ...offer, amountMinor: 0 } })?.offer).toBeNull()
})
