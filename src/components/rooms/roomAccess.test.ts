import { describe, expect, test } from 'bun:test'
import { ROOM_ACCESS_STEP, roomAccessFields } from './roomAccess'

describe('room access fields', () => {
  test('the step is off until the service knows the fields', () => {
    expect(ROOM_ACCESS_STEP).toBe(false)
  })
  test('with the flag off nothing is added to the create request', () => {
    expect(roomAccessFields('friends', false, false)).toEqual({})
  })
  test('with the flag on both values go', () => {
    expect(roomAccessFields('code', false, true)).toEqual({ access: 'code', voice: false })
  })
})
