import { describe, expect, test } from 'bun:test'
import { cardTarget, isPayStart, itemPayKopecks, packFor, payAmount, payAmountKopecks, payOnDesk } from './nyPay'

describe('оплата одним шагом: ответы службы', () => {
  const CASES: [unknown, boolean, string][] = [
    [{ status: 'bought', kind: 'ruby-pack', balance: 900 }, true, 'хватило денег, купили сразу'],
    [{ status: 'topup', kind: 'ruby-pack', topupId: 't1', checkoutUrl: 'https://millida.net/checkout/topup/t1', amountKopecks: 10000, missingKopecks: 5000 }, true, 'нужна оплата'],
    [{ status: 'topup', kind: 'ruby-pack' }, false, 'без ссылки идти некуда'],
    [null, false, 'пусто'],
    [{ status: 'weird' }, false, 'чужой статус'],
  ]
  test.each(CASES)('%j -> %s (%s)', (v, ok) => {
    expect(isPayStart(v)).toBe(ok)
  })

  test('меньше минимального пополнения платят минимум', () => {
    expect(payAmountKopecks(5000)).toBe(10000)
    expect(payAmountKopecks(25000)).toBe(25000)
  })
})

test('the pack on the «Buy · N ₽» button is the one the service will take', () => {
  const packs = [
    { code: 'starter', rubies: 1490, kopecks: 9900, oneTime: true },
    { code: 'second', rubies: 1600, kopecks: 14900, oneTime: true },
    { code: 'handful', rubies: 650, kopecks: 9900 },
    { code: 'pinch', rubies: 1020, kopecks: 14900 },
    { code: 'vault', rubies: 30000, kopecks: 300000 },
  ]
  expect(packFor(packs, 500)?.code, 'cheapest covering; at equal price the bigger one').toBe('starter')
  expect(packFor(packs.slice(1), 700)?.code, 'one-time «second» is never picked for an item').toBe('pinch')
  expect(packFor(packs.slice(1), 99999)?.code, 'nothing covers — the biggest').toBe('vault')
  expect(packFor([], 10)).toBeNull()
})

describe('оплата одним шагом: сумма на кнопке совпадает со счётом службы', () => {
  const CASES: [why: string, missing: number, currency: 'RUB' | 'USD', rate: number | null, want: { currency: 'RUB' | 'USD'; minor: number } | null][] = [
    ['рубли - не меньше минимального пополнения', 5_000, 'RUB', null, { currency: 'RUB', minor: 10_000 }],
    ['доллары - не меньше минимума карты, иначе останется только крипта', 9_000, 'USD', 90, { currency: 'USD', minor: 500 }],
    ['доллары - недостающее по курсу, с округлением вверх', 90_001, 'USD', 90, { currency: 'USD', minor: 1_001 }],
    ['без курса долларовую сумму не назвать', 90_000, 'USD', null, null],
  ]
  test.each(CASES)('%s', (_why, missing, currency, rate, want) => {
    expect(payAmount(missing, currency, rate)).toEqual(want)
  })
})

describe('QR next to the card (18.12.2026)', () => {
  test('a computer gets the card next to the QR; a phone keeps the QR and the link', () => {
    expect(payOnDesk('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe(true)
    expect(payOnDesk('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)')).toBe(true)
    expect(payOnDesk('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko)')).toBe(true)
    expect(payOnDesk('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36')).toBe(false)
    expect(payOnDesk('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15')).toBe(false)
  })

  test('«By card» opens the card page of the cash desk, otherwise the site page with every method', () => {
    const site = 'https://millida.net/checkout/topup/t1'
    expect(cardTarget({ paymentUrl: 'https://pay.aurapay.tech/invoice/abc' }, site), 'Aurapay card page').toBe('https://pay.aurapay.tech/invoice/abc')
    expect(cardTarget({ paymentUrl: 'https://gate.antilopay.com/pay/x' }, site), 'Antilopay card page').toBe('https://gate.antilopay.com/pay/x')
    expect(cardTarget({ paymentUrl: 'https://qr.nspk.ru/AS1' }, site), 'an SBP link is not a card').toBe(site)
    expect(cardTarget({ paymentUrl: 'https://evil.example/pay' }, site), 'a foreign host is refused').toBe(site)
    expect(cardTarget({ paymentUrl: null }, site), 'no card at the desk').toBe(site)
    expect(cardTarget(null, site), 'the service did not answer').toBe(site)
  })
})

test('the «Buy · N ₽» button of an item asks exactly what the QR will ask', () => {
  expect(itemPayKopecks(9900, null, false), 'starter 99 ₽, empty wallet: the QR asks the 100 ₽ minimum').toBe(10000)
  expect(itemPayKopecks(9900, 4000, false), 'part of the pack is in the wallet: still the minimum').toBe(10000)
  expect(itemPayKopecks(80000, 30000, false), 'hoard 800 ₽ with 500 ₽ in the wallet: the QR asks 300 ₽').toBe(30000)
  expect(itemPayKopecks(80000, null, false), 'wallet unknown: the whole pack').toBe(80000)
  expect(itemPayKopecks(9900, null, true), 'the wallet covers the pack: no QR, the pack price').toBe(9900)
})
