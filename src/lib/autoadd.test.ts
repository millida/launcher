import { describe, expect, test } from 'bun:test'
import { autoaddPath } from './autoadd'

describe('paid auto-add list', () => {
  test('RU and CIS players get the RU list, everyone else the global one', () => {
    expect(autoaddPath('RU')).toBe('/launcher/autoadd')
    expect(autoaddPath('CIS')).toBe('/launcher/autoadd')
    expect(autoaddPath('INTL')).toBe('/launcher/autoadd/global')
  })
})
