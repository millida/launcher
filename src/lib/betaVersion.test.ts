import { expect, test } from 'bun:test'
import { isBetaVersion } from './betaVersion'

const cases: { version: string; want: boolean; why: string }[] = [
  { version: '2.7.9', want: true, why: 'a nonzero patch is a beta' },
  { version: 'v2.7.1', want: true, why: 'the tag prefix does not hide a beta' },
  { version: '2.8.0', want: false, why: 'a zero patch is the stable release of its line' },
  { version: '', want: false, why: 'no version known yet' },
  { version: 'abc', want: false, why: 'garbage is never a beta' },
]

test.each(cases)('isBetaVersion($version): $why', ({ version, want }) => {
  expect(isBetaVersion(version), 'the beta badge and the return offer follow this answer').toBe(want)
})
