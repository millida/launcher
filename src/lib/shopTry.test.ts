import { describe, expect, test } from 'bun:test'
import { onTryRequest, requestTry } from './shopTry'

describe('requestTry', () => {
  test('без слушателей — окно покупки открывается', () => {
    expect(requestTry('WINGS')).toBe(false)
  })
  test('скрытый гардероб (слушатель вернул false) не глотает нажатие', () => {
    const off = onTryRequest(() => false)
    expect(requestTry('WINGS')).toBe(false)
    off()
  })
  test('гардероб на виду примерил — окно покупки не нужно', () => {
    const off = onTryRequest((c) => c === 'WINGS')
    expect(requestTry('WINGS')).toBe(true)
    expect(requestTry('OTHER')).toBe(false)
    off()
  })
})
