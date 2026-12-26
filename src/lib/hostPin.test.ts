import { describe, expect, test } from 'bun:test'
import { nextHostPin, parseHostPin, type HostPin } from './hostPin'

const pin = (name: string, addr: string, was: HostPin['was'] = []): HostPin => ({ name, addr, was })

describe('the hosting server remembers the routes it was pinned under', () => {
  const cases: Array<[string, HostPin | null, string, string, HostPin]> = [
    ['the first pin has nothing to replace', null, 'Host', 'pl.example', pin('Host', 'pl.example')],
    ['the same route again keeps the history as it is', pin('Host', 'pl.example', [{ name: 'Host', ip: 'msk.example' }]), 'Host', 'pl.example', pin('Host', 'pl.example', [{ name: 'Host', ip: 'msk.example' }])],
    ['a new route remembers the previous entry so the core can replace it', pin('Host', 'pl.example'), 'Host', 'msk.example', pin('Host', 'msk.example', [{ name: 'Host', ip: 'pl.example' }])],
    ['coming back to an old route never lists the current address as one to replace', pin('Host', 'msk.example', [{ name: 'Host', ip: 'pl.example' }]), 'Host', 'pl.example', pin('Host', 'pl.example', [{ name: 'Host', ip: 'msk.example' }])],
    ['a renamed server keeps the old name with the old route, that is how the entry was pinned', pin('Old', 'pl.example'), 'New', 'msk.example', pin('New', 'msk.example', [{ name: 'Old', ip: 'pl.example' }])],
    [
      'the history stays short',
      pin('Host', 'a.example', [
        { name: 'Host', ip: 'b.example' },
        { name: 'Host', ip: 'c.example' },
        { name: 'Host', ip: 'd.example' },
        { name: 'Host', ip: 'e.example' },
      ]),
      'Host',
      'f.example',
      pin('Host', 'f.example', [
        { name: 'Host', ip: 'a.example' },
        { name: 'Host', ip: 'b.example' },
        { name: 'Host', ip: 'c.example' },
        { name: 'Host', ip: 'd.example' },
      ]),
    ],
  ]
  for (const [why, prev, name, addr, expected] of cases) {
    test(why, () => {
      expect(nextHostPin(prev, name, addr)).toEqual(expected)
    })
  }
})

describe('the stored pin is read defensively', () => {
  const cases: Array<[string, string | null, HostPin | null]> = [
    ['nothing stored', null, null],
    ['broken JSON', '{', null],
    ['no address', JSON.stringify({ name: 'Host' }), null],
    ['a pin written before the routes were remembered', JSON.stringify({ name: 'Host', addr: 'pl.example' }), pin('Host', 'pl.example')],
    ['broken route entries are dropped', JSON.stringify({ name: 'Host', addr: 'pl.example', was: [null, { name: 'Host' }, { name: 'Host', ip: 'msk.example' }] }), pin('Host', 'pl.example', [{ name: 'Host', ip: 'msk.example' }])],
  ]
  for (const [why, raw, expected] of cases) {
    test(why, () => {
      expect(parseHostPin(raw)).toEqual(expected)
    })
  }
})
