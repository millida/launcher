import { describe, expect, test } from 'bun:test'
import { hostingNewIntent, hostingPlanIntent, paidNewServer, planReached, topupForShortfall, topupPhase, walletSplit } from './hostingPay'
import type { MoneyView } from './money'

const view = (kopecks: number, cur: 'RUB' | 'USD' = 'RUB'): MoneyView => ({
  region: cur === 'RUB' ? 'RU' : 'INTL',
  displayCurrency: cur,
  balance: { kopecks, displayMinor: cur === 'RUB' ? kopecks : Math.floor(kopecks / 90), displayCurrency: cur, rate: cur === 'RUB' ? 1 : 90 },
  rubPerUsd: 90,
  topup: {
    RUB: { minMinor: 10_000, maxMinor: 10_000_000, methods: ['sbp'], methodMinMinor: {} },
    USD: { minMinor: 100, maxMinor: 100_000, methods: ['card_global'], methodMinMinor: { card_global: 500 } },
  },
})

describe('хватает ли баланса на сервер — решается до нажатия «Оплатить»', () => {
  test('денег хватает: списание с кошелька, как раньше', () => {
    expect(walletSplit(300_000, 'RUB', view(300_000))).toEqual({ kind: 'enough' })
    expect(walletSplit(300_000, 'RUB', view(500_000))).toEqual({ kind: 'enough' })
  })

  test('не хватает: остаток с баланса, доплата — разница', () => {
    expect(walletSplit(300_000, 'RUB', view(60_000))).toEqual({ kind: 'short', fromBalance: 60_000, due: 240_000, currency: 'RUB' })
  })

  test('пустой баланс: платят всю покупку', () => {
    expect(walletSplit(300_000, 'RUB', view(0))).toEqual({ kind: 'short', fromBalance: 0, due: 300_000, currency: 'RUB' })
  })

  test('не хватает копеек: доплата не меньше минимального пополнения и целыми рублями', () => {
    expect(walletSplit(300_000, 'RUB', view(299_950))).toMatchObject({ kind: 'short', due: 10_000 })
    expect(walletSplit(300_050, 'RUB', view(100_000))).toMatchObject({ kind: 'short', due: 200_100 })
  })

  test('доллары: доплата от $5, меньше счёт на карту не выставляют', () => {
    expect(walletSplit(1_000, 'USD', view(800 * 90, 'USD'))).toMatchObject({ kind: 'short', fromBalance: 800, due: 500, currency: 'USD' })
  })

  test('баланс неизвестен или в другой валюте — решит ответ службы, не угадываем', () => {
    expect(walletSplit(300_000, 'RUB', null)).toEqual({ kind: 'unknown' })
    expect(walletSplit(1_000, 'USD', view(0))).toEqual({ kind: 'unknown' })
    expect(walletSplit(0, 'RUB', view(0))).toEqual({ kind: 'unknown' })
  })
})

describe('намерение пополнения — то же, что шлёт мастер сайта', () => {
  test('комната: тариф, срок, вид игры, комната с названием и языком, служба создаёт сразу (direct)', () => {
    expect(hostingNewIntent({ planCode: 'std-4', months: 12, playKind: 'vanilla', crossplay: true, room: { name: '  Выживание   с друзьями ', lang: 'ru' } })).toEqual({
      kind: 'hosting-new',
      ref: 'std-4',
      meta: { months: 12, playKind: 'vanilla', direct: 'y', crossplay: 'y', openRoom: 'y', roomName: 'Выживание с друзьями', roomLang: 'ru' },
    })
  })

  test('новый сервер без комнаты: ни одного поля комнаты', () => {
    expect(hostingNewIntent({ planCode: 'pro-8', months: 1, playKind: 'modpack' })).toEqual({
      kind: 'hosting-new',
      ref: 'pro-8',
      meta: { months: 1, playKind: 'modpack', direct: 'y' },
    })
  })

  test('кроссплей только для сервера без модов — как у сайта', () => {
    expect(hostingNewIntent({ planCode: 'pro-8', months: 1, playKind: 'modpack', crossplay: true }).meta.crossplay).toBeUndefined()
  })

  test('срок, которого служба не знает, становится месяцем', () => {
    expect(hostingNewIntent({ planCode: 'std-4', months: 5, playKind: 'vanilla' }).meta.months).toBe(1)
    expect(hostingNewIntent({ planCode: 'std-4', months: 6, playKind: 'vanilla' }).meta.months).toBe(6)
  })

  test('название комнаты — не длиннее 32 знаков, язык — две латинские буквы, иначе служба их выбросит', () => {
    const meta = hostingNewIntent({ planCode: 'std-4', months: 1, playKind: 'vanilla', room: { name: 'Я'.repeat(40), lang: 'pt-BR' } }).meta
    expect(String(meta.roomName)).toHaveLength(32)
    expect(meta.roomLang).toBe('pt')
    const odd = hostingNewIntent({ planCode: 'std-4', months: 1, playKind: 'vanilla', room: { name: '   ', lang: 'zh-Hans' } }).meta
    expect(odd.roomName).toBeUndefined()
    expect(odd.openRoom).toBe('y')
  })

  test('смена тарифа: сервер и новый тариф на месяц, как окно тарифа на сайте', () => {
    expect(hostingPlanIntent('srv-1', 'pro-8')).toEqual({ kind: 'hosting-plan', ref: 'srv-1', meta: { code: 'pro-8', months: 1 } })
  })
})

describe('сколько пополнить по отказу службы', () => {
  test('сумма службы — главная', () => {
    expect(topupForShortfall({ displayCurrency: 'RUB', missingMinor: 240_000, missingKopecks: 240_000, topup: { currency: 'RUB', amountMinor: 240_000 } }, view(60_000))).toEqual({
      currency: 'RUB',
      amountMinor: 240_000,
    })
  })

  test('без суммы службы — недостающее, поднятое до минимума', () => {
    expect(topupForShortfall({ displayCurrency: 'RUB', missingMinor: 3_000, missingKopecks: 3_000, topup: null }, view(0))).toEqual({ currency: 'RUB', amountMinor: 10_000 })
  })

  test('доллары по карте — от $5', () => {
    expect(topupForShortfall({ displayCurrency: 'USD', missingMinor: 120, missingKopecks: 10_800, topup: { currency: 'USD', amountMinor: 120 } }, view(0, 'USD'))).toEqual({
      currency: 'USD',
      amountMinor: 500,
    })
  })

  test('старая служба без сумм или рупии — пополнения нет, остаётся прежний путь', () => {
    expect(topupForShortfall({ displayCurrency: null, missingMinor: null, missingKopecks: null, topup: null }, view(0))).toBeNull()
    expect(topupForShortfall({ displayCurrency: 'INR', missingMinor: 9_900, missingKopecks: null, topup: { currency: 'INR', amountMinor: 9_900 } }, null)).toBeNull()
  })
})

describe('как лаунчер узнаёт, что покупка состоялась', () => {
  test('новый сервер — тот, которого не было до оплаты', () => {
    const before = ['a', 'b']
    expect(paidNewServer([{ id: 'a' }, { id: 'b' }], before)).toBeNull()
    expect(paidNewServer([{ id: 'c', name: 'Мир' }, { id: 'a' }, { id: 'b' }], before)).toEqual({ id: 'c', name: 'Мир' })
  })

  test('смена тарифа — когда сервер уже на новом тарифе', () => {
    expect(planReached([{ id: 's', planCode: 'std-4' }], 's', 'pro-8')).toBeNull()
    expect(planReached([{ id: 's', planCode: 'pro-8' }], 's', 'pro-8')).toEqual({ id: 's', planCode: 'pro-8' })
  })

  test('статус пополнения', () => {
    expect(topupPhase('PAID')).toBe('paid')
    expect(topupPhase('PENDING')).toBe('pending')
    expect(topupPhase('FAILED')).toBe('failed')
    expect(topupPhase('CANCELLED')).toBe('failed')
    expect(topupPhase(undefined)).toBe('pending')
  })
})

describe('намерение комнаты: доступ и голос', () => {
  const base = { planCode: 'std-4', months: 1, playKind: 'vanilla' }
  test('без значений шага в намерении только название и язык', () => {
    const meta = hostingNewIntent({ ...base, room: { name: 'Дом', lang: 'ru' } }).meta!
    expect(meta.roomAccess).toBeUndefined()
    expect(meta.roomVoice).toBeUndefined()
  })
  test('друзья и голос выкл едут в намерение, значения по умолчанию нет', () => {
    const meta = hostingNewIntent({ ...base, room: { name: 'Дом', lang: 'ru', access: 'friends', voice: false } }).meta!
    expect(meta.roomAccess).toBe('friends')
    expect(meta.roomVoice).toBe('n')
    const dflt = hostingNewIntent({ ...base, room: { name: 'Дом', lang: 'ru', access: 'all', voice: true } }).meta!
    expect(dflt.roomAccess).toBeUndefined()
    expect(dflt.roomVoice).toBeUndefined()
  })
})
