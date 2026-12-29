import { describe, expect, test } from 'bun:test'
import { lavaMap, skyMap } from './grounds'

const share = (m: Uint8Array, from: number) => {
  let n = 0
  for (let i = 1; i < m.length; i += 2) if (m[i]! >= from) n++
  return n / (m.length / 2)
}

describe('земля темы', () => {
  test('трещины — тонкие: камня вокруг в разы больше, чем огня', () => {
    for (const m of [lavaMap(), skyMap()]) {
      expect(share(m, 200)).toBeGreaterThan(0.02)
      expect(share(m, 200)).toBeLessThan(0.2)
    }
  })
  test('небо трескается сверху: подножие стены проступает последним', () => {
    const m = skyMap()
    const first = (row: number) => {
      let best = 255
      for (let x = 0; x < 128; x++) if (m[(row * 128 + x) * 2 + 1]) best = Math.min(best, m[(row * 128 + x) * 2]!)
      return best
    }
    expect(first(32)).toBeLessThan(40)
    expect(first(8)).toBeGreaterThan(first(32))
  })
})
