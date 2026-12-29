import { describe, expect, test } from 'bun:test'
import { lookTotal } from './shopLook'

describe('the sum under the figure in the shop', () => {
  test('an item of the day keeps its own discount when the shop has no sale', () => {
    expect(lookTotal([{ price: 1050, was: 1400, offer: true }], false)).toEqual({ total: 1050, was: 1400 })
  })
  test('a sale of the shop that ended takes its discount away, the offer of the day stays', () => {
    const bill = [{ price: 1050, was: 1400, offer: true }, { price: 500, was: 1000 }, { price: 300 }]
    expect(lookTotal(bill, true)).toEqual({ total: 1850, was: 2700 })
    expect(lookTotal(bill, false)).toEqual({ total: 2350, was: 2700 })
  })
})
