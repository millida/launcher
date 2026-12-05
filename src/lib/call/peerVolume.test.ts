import { describe, expect, test } from 'bun:test'
import { peerVolumeOf, readPeerVolumes, relayPeers, withPeerVolume } from './peerVolume'

describe('громкость людей в голосе пати', () => {
  test('битое хранилище не ломает голос: громкость как прислано', () => {
    for (const raw of [null, '', 'oops', '[1,2]', '"x"', '{"a":"loud"}']) {
      expect(readPeerVolumes(raw), String(raw)).toEqual({})
    }
    expect(peerVolumeOf({}, 'u1')).toBe(100)
  })

  test('значения за краями слайдера прижимаются к краю', () => {
    expect(readPeerVolumes('{"a":500,"b":-20,"c":55.6}')).toEqual({ a: 200, b: 0, c: 56 })
    expect(withPeerVolume({}, 'u1', 999)).toEqual({ u1: 200 })
  })

  test('100 % не хранится: вернул слайдер — человек снова как прислал', () => {
    const quiet = withPeerVolume({}, 'u1', 40)
    expect(peerVolumeOf(quiet, 'u1')).toBe(40)
    expect(withPeerVolume(quiet, 'u1', 100)).toEqual({})
  })

  test('помним ограниченно: давние забываются первыми', () => {
    let map = {}
    for (let i = 0; i < 70; i += 1) map = withPeerVolume(map, 'u' + i, 50)
    expect(Object.keys(map).length).toBe(60)
    expect(peerVolumeOf(map, 'u0')).toBe(100)
    expect(peerVolumeOf(map, 'u69')).toBe(50)
  })

  test('ядру уходят только люди этой пати', () => {
    const map = { a: 0, b: 150, stranger: 30 }
    expect(relayPeers(map, ['a', 'b', 'c'])).toEqual({ a: 0, b: 150 })
  })
})
