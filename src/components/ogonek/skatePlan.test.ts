import { describe, expect, it } from 'bun:test'
import { SKATE_PX_PER_S, SKATE_TRICK_AT, skatePlan } from './skatePlan'

describe('скейт Огонька', () => {
  it('въезжает слева, делает трюк у левого края и уезжает за правый край', () => {
    const p = skatePlan(1000, 82, 900)
    expect(p(0)).toEqual({ x: -82, trick: false })
    const mid = Math.round(1000 * SKATE_TRICK_AT)
    const inMs = ((mid + 82) / SKATE_PX_PER_S) * 1000
    expect(p(inMs + 10)).toEqual({ x: mid, trick: true })
    expect(p(inMs + 899)!.trick).toBe(true)
    expect(p(inMs + 1000)!.trick).toBe(false)
    expect(p(1e6)).toBeNull()
  })
})
