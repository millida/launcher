import { describe, expect, test } from 'bun:test'
import { wearing } from './wear'

const hat = { id: 'h', slot: 'HAT' }
const cape = { id: 'c', slot: 'CAPE' }
const top = { id: 't', slot: 'TOP' }

describe('wearing', () => {
  test('shows the thing just put on, turns round for the one behind him', () => {
    expect(wearing([hat], [hat, cape])).toEqual({ clip: 'cape', twirl: true })
    expect(wearing([], [hat])).toEqual({ clip: 'hat', twirl: false })
    expect(wearing([hat], [hat, top])?.clip).toBe('admire')
  })
  test('never shows two things the same way in a row', () => {
    expect(wearing([hat], [{ id: 'h2', slot: 'HAT' }], 'hat')?.clip).toBe('admire')
    expect(wearing([hat], [hat, top], 'admire')?.clip).toBe('joy')
  })
  test('took off — shrugs; swapped — shows the new one; same outfit and emotes — nothing', () => {
    expect(wearing([hat, cape], [hat])?.clip).toBe('shrug')
    expect(wearing([hat], [cape])?.clip).toBe('cape')
    expect(wearing([hat], [hat])).toBeNull()
    expect(wearing([hat], [hat, { id: 'e', slot: 'EMOTE' }])).toBeNull()
  })
})
