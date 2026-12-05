import { describe, expect, test } from 'bun:test'
import { sortFeed } from './feedSort'

const item = (id: string, o: Partial<{ access: string; priceRubies: number; releasedAt: string; sales30d: number }> = {}) => ({
  id,
  access: 'PURCHASE',
  ...o,
})
const ids = (l: { id: string }[]) => l.map((x) => x.id).join(',')

describe('sortFeed', () => {
  const list = [
    item('a', { priceRubies: 300, releasedAt: '2026-09-14T00:00:00Z' }),
    item('b', { priceRubies: 100, releasedAt: '2026-11-20T00:00:00Z' }),
    item('c', { access: 'FREE', releasedAt: '2026-10-14T00:00:00Z' }),
    item('d', { access: 'PLUS', releasedAt: '2026-11-20T00:00:00Z' }),
  ]
  test('popular keeps the service order while there are no sales', () => {
    expect(ids(sortFeed(list, 'popular'))).toBe('a,b,c,d')
  })
  test('popular follows sales once the service sends them', () => {
    const sold = [item('a', { sales30d: 5 }), item('b', { sales30d: 50 }), item('c')]
    expect(ids(sortFeed(sold, 'popular'))).toBe('b,a,c')
  })
  test('new puts the latest release first and keeps the service order inside a day', () => {
    expect(ids(sortFeed(list, 'new'))).toBe('b,d,c,a')
  })
  test('cheap starts with free, dear with the priciest, unsellable last in both', () => {
    expect(ids(sortFeed(list, 'cheap'))).toBe('c,b,a,d')
    expect(ids(sortFeed(list, 'dear'))).toBe('a,b,c,d')
  })
  test('the input list is not touched', () => {
    const copy = [...list]
    sortFeed(list, 'cheap')
    expect(list).toEqual(copy)
  })
})
