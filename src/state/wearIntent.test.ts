import { expect, test } from 'bun:test'
import { pickOwned } from './wearIntent'

const HELMET = ['blue', 'purple', 'red'].map((v) => ({ id: 'THUNDERBOLT_HELMET~' + v, baseId: 'THUNDERBOLT_HELMET' }))

test('a thing without a named colour is worn in the colour the player owns', () => {
  expect(pickOwned({ code: 'THUNDERBOLT_HELMET' }, HELMET, new Set(['THUNDERBOLT_HELMET~red']))?.id).toBe('THUNDERBOLT_HELMET~red')
})
test('the named colour wins, a colour of somebody else is not worn', () => {
  const own = new Set(['THUNDERBOLT_HELMET~red'])
  expect(pickOwned({ code: 'THUNDERBOLT_HELMET', variant: 'red' }, HELMET, own)?.id).toBe('THUNDERBOLT_HELMET~red')
  expect(pickOwned({ code: 'THUNDERBOLT_HELMET', variant: 'blue' }, HELMET, own)).toBeNull()
  expect(pickOwned({ code: 'THUNDERBOLT_HELMET~red' }, HELMET, own)?.id).toBe('THUNDERBOLT_HELMET~red')
})
test('no list of own things: the press is still sent', () => {
  expect(pickOwned({ code: 'THUNDERBOLT_HELMET', variant: 'blue' }, HELMET, null)?.id).toBe('THUNDERBOLT_HELMET~blue')
  expect(pickOwned({ code: 'NO_SUCH' }, HELMET, null)).toBeNull()
})
