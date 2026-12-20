import { describe, expect, test } from 'bun:test'
import { MYTHIC_CASE, chestOf, takeChestAsk, useChestAsk } from './chestOnly'

describe('chestOf', () => {
  test('обычная вещь продаётся', () => {
    expect(chestOf({ rarity: 'LEGENDARY' })).toBeNull()
    expect(chestOf(null)).toBeNull()
  })
  test('Реликвия без кода ящика — «Мифический»', () => {
    expect(chestOf({ rarity: 'RELIC' })).toBe(MYTHIC_CASE)
    expect(chestOf({ rarity: 'relic', caseOnly: true })).toBe(MYTHIC_CASE)
  })
  test('caseOnly с кодом ведёт в свой ящик, у Реликвии тоже', () => {
    expect(chestOf({ rarity: 'MYTHIC', caseOnly: true, caseCode: 'wings' })).toBe('wings')
    expect(chestOf({ rarity: 'RELIC', caseOnly: true, caseCode: 'pets' })).toBe('pets')
  })
  test('запасной вариант — только у реликвий магазина (SHOP / PURCHASE)', () => {
    expect(chestOf({ rarity: 'RELIC', channel: 'SHOP', access: 'PURCHASE' })).toBe(MYTHIC_CASE)
    // NY26_FROST_CLOAK, PALE_GARDEN_CAPE и подписочные — как раньше, без «Открыть сундук».
    expect(chestOf({ rarity: 'RELIC', channel: 'EVENT', access: 'PURCHASE' })).toBeNull()
    expect(chestOf({ rarity: 'RELIC', channel: 'HOURS', access: 'PURCHASE' })).toBeNull()
    expect(chestOf({ rarity: 'RELIC', channel: 'SUB', access: 'PURCHASE' })).toBeNull()
    expect(chestOf({ rarity: 'RELIC', channel: 'SHOP', access: 'PLUS' })).toBeNull()
  })
  test('caseOnly от службы работает в любом канале', () => {
    expect(chestOf({ rarity: 'RELIC', channel: 'EVENT', caseOnly: true, caseCode: 'newyear' })).toBe('newyear')
  })
  test('caseOnly без кода — раздел «Ящики» (пустой код)', () => {
    expect(chestOf({ rarity: 'EPIC', caseOnly: true })).toBe('')
  })
})

describe('takeChestAsk', () => {
  test('просьба забирается один раз', () => {
    useChestAsk.setState({ code: 'mythic', at: 1000 })
    expect(takeChestAsk(2000)).toBe('mythic')
    expect(takeChestAsk(2000)).toBeNull()
  })
  test('старая просьба гаснет без окна', () => {
    useChestAsk.setState({ code: 'mythic', at: 1000 })
    expect(takeChestAsk(1000 + 61_000)).toBeNull()
    expect(useChestAsk.getState().code).toBeNull()
  })
})
