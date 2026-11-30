import { describe, expect, test } from 'bun:test'
import { eventConflict, topUpConflictText } from './eventErrors'

describe('New Year refusals are named by their code, not by the generic 409 text', () => {
  test('a known code inside the core text is found', () => {
    expect(eventConflict(new Error('http 409: ALREADY_SENT'))?.code).toBe('ALREADY_SENT')
    expect(eventConflict('Error: http 409: FINAL_ITEM')?.code).toBe('FINAL_ITEM')
  })
  test('the two elf letter phrases the service sends are recognised without the code', () => {
    expect(eventConflict(new Error('http 409: Письмо уже отправлено'))?.code).toBe('ALREADY_SENT')
    expect(eventConflict('http 409: Почта эльфов закрыта')?.code).toBe('CLOSED')
  })
  test('a code is matched as a whole word only', () => {
    expect(eventConflict('http 409: NOT_CLOSED_YET')?.code).toBeNull()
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
