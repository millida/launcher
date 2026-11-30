import { describe, expect, test } from 'bun:test'
import { loadState } from './loadState'

describe('a list that did not arrive is not an empty list', () => {
  const cases: Array<[number, boolean, string, string]> = [
    [0, true, 'failed', 'nothing came and the request failed: retry, not «nothing here»'],
    [0, false, 'empty', 'the request answered with no items: an empty list, no retry screen'],
    [12, true, 'items', 'a later refresh failed but the items are on screen: keep showing them'],
    [3, false, 'items', 'items arrived'],
  ]
  for (const [count, failed, want, why] of cases)
    test(why, () => {
      expect(loadState(count, failed), why).toBe(want as ReturnType<typeof loadState>)
    })
})
