import { describe, expect, test } from 'bun:test'
import { snowShown, type SnowChoice } from './festiveSnow'

describe('snow switch in settings', () => {
  const cases: Array<{ choice: SnowChoice; auto: boolean; want: boolean; why: string }> = [
    { choice: null, auto: true, want: true, why: 'untouched switch follows the device: a full PC gets snow' },
    { choice: null, auto: false, want: false, why: 'untouched switch follows the device: a weak PC stays without snow' },
    { choice: false, auto: true, want: false, why: 'a player who turned snow off never sees it again' },
    { choice: true, auto: false, want: true, why: 'a player who turned snow on gets it even in the light mode' },
    { choice: true, auto: true, want: true, why: 'turned on and allowed: snow' },
    { choice: false, auto: false, want: false, why: 'turned off and not allowed: no snow' },
  ]
  for (const c of cases) test(c.why, () => expect(snowShown(c.choice, c.auto), c.why).toBe(c.want))
})
