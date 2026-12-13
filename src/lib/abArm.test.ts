import { describe, expect, test } from 'bun:test'
import { armOf, md5 } from './abArm'

describe('abArm', () => {
  test('md5 known vectors', () => {
    expect(md5('')).toBe('d41d8cd98f00b204e9800998ecf8427e')
    expect(md5('abc')).toBe('900150983cd24fb0d6963f7d28e17f72')
    expect(md5('The quick brown fox jumps over the lazy dog')).toBe('9e107d9d372bb6826bd81d3542a419d6')
  })
  test('deterministic', () => {
    expect(armOf('host_banner', 'u1')).toBe(armOf('host_banner', 'u1'))
  })
  test('about 50/50', () => {
    let b = 0
    for (let i = 0; i < 10000; i++) if (armOf('host_banner', 'id' + i) === 'b') b++
    expect(b).toBeGreaterThan(4700)
    expect(b).toBeLessThan(5300)
  })
})
