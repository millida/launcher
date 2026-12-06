import { isBetaVersion } from './betaVersion'

export function shouldOfferReturn(current: string, turningOff: boolean): boolean {
  return turningOff && isBetaVersion(current)
}
