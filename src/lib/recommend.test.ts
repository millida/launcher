import { describe, expect, test } from 'bun:test'
import { recommend } from './recommend'

interface It { id: string; s: number; d: string; r: number }
const it = (id: string, s: number, d: string, r: number): It => ({ id, s, d, r })
const o = { sales: (x: It) => x.s, released: (x: It) => x.d, rank: (x: It) => x.r, epicRank: 3, take: 2 }

describe('recommend', () => {
  const list = [
    it('old-low', 1, '2020', 0),
    it('hit1', 100, '2021', 0),
    it('hit2', 90, '2021', 1),
    it('new1', 0, '2026-12', 0),
    it('new2', 0, '2026-11', 0),
    it('epic1', 5, '2022', 4),
    it('epic2', 3, '2022', 5),
  ]
  test('чередует хит, новинку, эпик+ и не повторяет вещи', () => {
    const ids = recommend(list, o).map((x) => x.id)
    expect(ids.slice(0, 6)).toEqual(['hit1', 'new1', 'epic1', 'hit2', 'new2', 'epic2'])
    expect(new Set(ids).size).toBe(list.length)
  })
  test('вещь, попавшая в две очереди, берётся один раз, очередь идёт дальше', () => {
    const l = [it('a', 50, '2026-12', 4), it('b', 40, '2026-11', 0), it('c', 30, '2026-10', 0)]
    const ids = recommend(l, o).map((x) => x.id)
    expect(ids).toEqual(['a', 'b', 'c'])
  })
  test('остаток по популярности; без продаж порядок входа сохраняется', () => {
    const l = [it('x', 0, '2000', 0), it('y', 0, '2000', 0)]
    expect(recommend(l, { ...o, take: 0 }).map((x) => x.id)).toEqual(['x', 'y'])
    const m = [it('a', 1, '2000', 0), it('b', 9, '2000', 0), it('c', 5, '2000', 0)]
    expect(recommend(m, { ...o, take: 0 }).map((x) => x.id)).toEqual(['b', 'c', 'a'])
  })
  test('вход не меняется', () => {
    const copy = [...list]
    recommend(list, o)
    expect(list).toEqual(copy)
  })
})
