import { describe, expect, test } from 'bun:test'
import { diamondRowOf } from './plusPass'


describe('рубины DIAMOND — только из службы', () => {
  test('поле пришло — берём его', () => {
    expect(diamondRowOf({ cells: 30, free: { rubies: 0, chests: {} }, plus: { rubies: 2100, chests: {} }, diamond: { rubies: 4000, chests: { EPIC: 5 } } })?.rubies).toBe(4000)
  })
  test('старая служба или битое поле — числа нет', () => {
    expect(diamondRowOf({ cells: 30, free: { rubies: 0, chests: {} }, plus: { rubies: 2100, chests: {} } })).toBeNull()
    expect(diamondRowOf({ cells: 30, free: { rubies: 0, chests: {} }, plus: { rubies: 2100, chests: {} }, diamond: { rubies: '4000' } as never })).toBeNull()
    expect(diamondRowOf(undefined)).toBeNull()
  })
})
