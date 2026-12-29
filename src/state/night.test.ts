import { afterEach, describe, expect, mock, test } from 'bun:test'

let loads = 0
let poke: (() => void) | null = null
let offs = 0
mock.module('./daily', () => ({ useDaily: Object.assign(() => null, { getState: () => ({ load: async () => void loads++ }) }), chestList: () => [] }))
mock.module('../components/daily/ChestOpen', () => ({ nightChestOf: () => null }))
mock.module('../lib/realtime', () => ({ onRealtime: (_: string, f: () => void) => ((poke = f), () => void offs++) }))
;(globalThis as { window?: unknown }).window ??= globalThis

const { awaitNight } = await import('./night')

describe('the chest of the New Year night', () => {
  afterEach(() => void ((loads = 0), (offs = 0)))
  test('waiting asks once at once, listens to the service and stops when the window closes', () => {
    const stop = awaitNight(() => {})
    expect(loads, 'thousands press the button at midnight: one question, not a burst').toBe(1)
    poke?.()
    expect(loads).toBe(2)
    stop()
    expect(offs).toBe(1)
  })
})
