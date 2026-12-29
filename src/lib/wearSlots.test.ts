import { describe, expect, test } from 'bun:test'
import { normalizeHeadwear } from './wearSlots'

const helmet = { id: 'helmet', slot: 'HEAD', variant: 'black' }
const hat = { id: 'hat', slot: 'HAT', variant: 'red' }
const glasses = { id: 'glasses', slot: 'FACE' }
const cape = { id: 'cape', slot: 'CAPE' }

describe('normalizeHeadwear', () => {
  test('оставляет HAT после HEAD на исходном месте и с его вариантом', () => {
    expect(normalizeHeadwear([helmet, glasses, hat, cape])).toEqual([
      glasses, hat, cape,
    ])
  })

  test('оставляет HEAD после HAT с исходным слотом и вариантом', () => {
    expect(normalizeHeadwear([hat, glasses, helmet, cape])).toEqual([
      glasses, helmet, cape,
    ])
  })

  test('сохраняет порядок и повторы FACE и других слотов', () => {
    const mask = { id: 'mask', slot: 'FACE' }
    const oldHat = { id: 'old-hat', slot: 'HAT' }
    const otherCape = { id: 'other-cape', slot: 'CAPE' }
    const shoulders = { id: 'shoulders', slot: 'SHOULDERS' }

    expect(normalizeHeadwear([glasses, cape, oldHat, helmet, mask, hat, shoulders, otherCape])).toEqual([
      glasses, cape, mask, hat, shoulders, otherCape,
    ])
  })

  test('сохраняет весь список без HEAD и HAT', () => {
    expect(normalizeHeadwear([glasses, cape])).toEqual([glasses, cape])
  })

  test('не меняет исходный массив и его элементы при конфликте', () => {
    const items = Object.freeze([
      Object.freeze({ ...hat }),
      Object.freeze({ ...glasses }),
      Object.freeze({ ...helmet }),
    ])

    expect(normalizeHeadwear(items)).toEqual([glasses, helmet])
    expect(items).toEqual([hat, glasses, helmet])
  })

  test('возвращает пустой список для пустого входа', () => {
    expect(normalizeHeadwear([])).toEqual([])
  })
})
