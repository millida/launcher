import { describe, expect, test } from 'bun:test'
import { newStableViewCache, stableView } from './stableView'

const day = { balance: 10 }

type Shape = { day: typeof day; busy: string; onBuy: () => number; acts: { busy: string; onWear: () => number } }
type Calls = { day: typeof day; onBuy: () => string; acts: { onWear: () => string } }

describe('stableView', () => {
  test('same data with fresh closures keeps identity, so the memoized feed skips the render', () => {
    const cache = newStableViewCache()
    const a = stableView<Shape>(cache, { day, busy: '', onBuy: () => 1, acts: { busy: '', onWear: () => 1 } })
    const b = stableView<Shape>(cache, { day, busy: '', onBuy: () => 2, acts: { busy: '', onWear: () => 2 } })
    expect(b, 'only closures changed: the feed must not re-render').toBe(a)
  })

  test('changed data field gives a new view, so the feed redraws', () => {
    const cache = newStableViewCache()
    const a = stableView(cache, { day, busy: '' })
    const b = stableView(cache, { day, busy: 'x' })
    expect(b, 'busy changed: a skipped render would show stale state').not.toBe(a)
  })

  test('changed data inside a nested action bag gives a new view', () => {
    const cache = newStableViewCache()
    const a = stableView(cache, { acts: { balance: 1, onBuy: () => 0 } })
    const b = stableView(cache, { acts: { balance: 2, onBuy: () => 0 } })
    expect(b, 'nested balance changed: price buttons must redraw').not.toBe(a)
  })

  test('replaced data object without functions is compared by identity', () => {
    const cache = newStableViewCache()
    const a = stableView(cache, { day })
    const b = stableView(cache, { day: { ...day } })
    expect(b, 'a new server answer must reach the feed').not.toBe(a)
  })

  test('kept delegates call the latest closure, never a stale one', () => {
    const cache = newStableViewCache()
    const a = stableView<Calls>(cache, { day, onBuy: () => 'old', acts: { onWear: () => 'old' } })
    stableView<Calls>(cache, { day, onBuy: () => 'new', acts: { onWear: () => 'new' } })
    expect(a.onBuy(), 'a skipped render must still buy with the current state').toBe('new')
    expect(a.acts.onWear(), 'nested actions must also reach the current closure').toBe('new')
  })
})
