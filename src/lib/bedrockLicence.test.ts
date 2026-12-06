import { describe, expect, test } from 'bun:test'
import { bedrockAccessOf, licenceAccount, type BedrockAccess } from './bedrockLicence'

describe('Bedrock opens only for a Microsoft account that owns it', () => {
  const cases: Array<[string | null, boolean, BedrockAccess, string]> = [
    ['owned', true, 'owned', 'Mojang lists the right: play'],
    ['not_owned', true, 'not_owned', 'signed in, no right: lock and buy'],
    [null, false, 'no_microsoft', 'offline nick only: lock and sign in'],
    ['owned', false, 'no_microsoft', 'a stale answer for a removed account opens nothing'],
    ['signed_out', true, 'no_microsoft', 'the stored session is gone: sign in again'],
    ['unavailable', true, 'unavailable', 'Mojang did not answer: retry, not a lock'],
    ['teapot', true, 'unavailable', 'an unknown answer is a failed check, never a pass'],
    [null, true, 'load', 'the check is still running'],
  ]
  for (const [ownership, microsoft, want, why] of cases)
    test(why, () => {
      expect(bedrockAccessOf(ownership, microsoft), why).toBe(want)
    })
})

describe('which account the licence is checked on', () => {
  const ms = { id: 'ms', kind: 'microsoft' }
  const ms2 = { id: 'ms2', kind: 'microsoft' }
  const off = { id: 'off', kind: 'offline' }
  const cases: Array<[Array<{ id: string; kind: string }>, string, string | null, string]> = [
    [[off, ms2, ms], 'ms', 'ms', 'the active Microsoft account itself'],
    [[off, ms], 'off', 'ms', 'an offline nick in play still has the signed-in licence next to it'],
    [[off], 'off', null, 'no Microsoft account at all'],
    [[], '', null, 'no accounts'],
  ]
  for (const [list, active, want, why] of cases)
    test(why, () => {
      const got = licenceAccount(list, active)
      expect(got ? got.id : null, why).toBe(want)
    })
})
