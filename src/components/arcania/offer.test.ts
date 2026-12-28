import { expect, test } from 'bun:test'
import { arcaniaOffer, onlyLeads, type ArcaniaOffer, type ArcaniaOfferState } from './offer'

const base: ArcaniaOfferState = { installed: false, signedIn: true, access: false, detail: 'ready', sells: true }

const cases: Array<[Partial<ArcaniaOfferState>, ArcaniaOffer, boolean, string]> = [
  [{ installed: true }, 'play', false, 'an installed pack plays from the head and from the hero tile'],
  [{ installed: true, signedIn: false }, 'play', false, 'a guest who already has the pack on disk is not sent to sign in'],
  [{ installed: true, detail: 'failed' }, 'play', false, 'a failed price request must not hide Play for an installed pack'],
  [{ access: true }, 'install', false, 'access without the pack on disk installs'],
  [{ access: true, detail: 'loading' }, 'install', false, 'access already known from the lobby card does not wait for the detail'],
  [{ signedIn: false }, 'signin', false, 'buying and keys need a Millida account: a guest gets the sign-in prompt, not an empty head'],
  [{ signedIn: false, detail: 'failed' }, 'signin', false, 'a guest is not shown a network error for prices they cannot use yet'],
  [{ detail: 'loading' }, 'loading', false, 'while the plans load the head holds a placeholder, not empty space'],
  [{ detail: 'failed' }, 'error', false, 'a failed load says so and offers Retry: this was the empty head players kept asking about'],
  [{}, 'buy', true, 'no access: plans and the key block; the hero tile scrolls to them and never clicks a payment'],
  [{ sells: false, detail: 'failed' }, 'key', true, 'a market without paid packs still redeems a key bought on the partner site'],
]

test.each(cases)('%p -> %p', (patch, offer, leads, why) => {
  const got = arcaniaOffer({ ...base, ...patch })
  expect(got, why).toBe(offer)
  expect(onlyLeads(got), 'a hero tile never clicks a payment').toBe(leads)
})
