import { expect, test } from 'bun:test'
import { shouldOfferReturn } from './betaReturn'

const cases: { current: string; turningOff: boolean; want: boolean; why: string }[] = [
  { current: '2.7.9', turningOff: true, want: true, why: 'a tester leaving the beta is offered the stable of the same line' },
  { current: '2.8.0', turningOff: true, want: false, why: 'a stable build has nothing to return to' },
  { current: '2.7.9', turningOff: false, want: false, why: 'turning testing on never asks about the stable' },
  { current: '', turningOff: true, want: false, why: 'an unknown version is not treated as a beta' },
]

test.each(cases)('shouldOfferReturn($current, $turningOff): $why', ({ current, turningOff, want }) => {
  expect(shouldOfferReturn(current, turningOff), 'a wrong answer either nags a stable player or strands a tester on the beta').toBe(want)
})
