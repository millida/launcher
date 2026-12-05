import { describe, expect, test } from 'bun:test'
import { eventConflict, topUpConflictText } from './eventErrors'

describe('New Year refusals are named by their code, not by the generic 409 text', () => {
  test('a known code inside the core text is found', () => {
    expect(eventConflict(new Error('http 409: SEASON_OVER'))?.code).toBe('SEASON_OVER')
    expect(eventConflict('Error: http 409: FINAL_ITEM')?.code).toBe('FINAL_ITEM')
  })
  test('a code is matched as a whole word only', () => {
    expect(eventConflict('http 409: NOT_NO_FRAGMENTS_YET')?.code).toBeNull()
  })
  test('a 409 without a known code still reads as "cannot top up"', () => {
    expect(topUpConflictText('http 409: Conflict')).toBeTruthy()
    expect(eventConflict('http 409')?.text).toBeNull()
  })
  test('other statuses are left to the shared error text', () => {
    expect(eventConflict('http 403: NO_FRAGMENTS')).toBeNull()
    expect(topUpConflictText('http 500')).toBeNull()
  })
})
