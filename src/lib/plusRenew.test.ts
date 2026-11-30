import { describe, expect, test } from 'bun:test'
import { isRenewOffer } from './plusRenew'

describe('продление PLUS с баланса: предложение службы', () => {
  const CASES: [unknown, boolean, string][] = [
    [{ tier: 'PLUS', priceKopecks: 29900, canPay: true }, true, 'срок вышел, денег хватает'],
    [{ tier: 'PLUS', priceKopecks: 29900, canPay: false }, false, 'денег не хватает - кнопки нет'],
    [{ tier: 'PLUS', priceKopecks: 0, canPay: true }, false, 'нулевая цена'],
    [null, false, 'продлевать нечего'],
  ]
  test.each(CASES)('%j -> %s (%s)', (v, ok) => {
    expect(isRenewOffer(v)).toBe(ok)
  })
})
