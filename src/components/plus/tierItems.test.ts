import { describe, expect, test } from 'bun:test'
import type { CosmeticItem } from '../../lib/gameProfile'
import type { ItemRef } from '../../lib/rubies'
import { alongWith, lavkaShowcase, tierItems, tierLooks } from './tierItems'

const puppy = (name: string): CosmeticItem => ({ id: 'PUPPY~' + name, baseId: 'PUPPY', slot: 'PET', name, access: 'PURCHASE', texture: 'saintbernard', variants: [{ name, texture: name }] })
const item = (code: string, slot: string): ItemRef => ({ code, name: code, slot, rarity: 'EPIC', preview: null })

describe('subscription try-on', () => {
  const dog = puppy('saintbernard')
  const white = puppy('white')
  test('a catalog without marks falls back to the known codes, the base coat in either order', () => {
    for (const list of [[white, dog], [dog, white]]) {
      expect(tierItems(list, 'subOnly', 'PLUS', ['PUPPY'])).toEqual([dog])
      expect(tierItems(list, 'subOnly', 'PLUS')).toEqual([])
    }
  })
  test('a grant is one item, not three colors or a staff exclusive', () => {
    const list = [white, dog, { ...dog, id: 'STAFF', baseId: 'STAFF', staffOnly: true }].map((i) => ({ ...i, subOnly: 'PLUS' as const }))
    expect(tierItems(list, 'subOnly', 'PLUS').map((i) => i.id)).toEqual([dog.id])
    expect(tierItems(list, 'subShop', 'DIAMOND', ['PUPPY'])).toEqual([])
    expect(tierItems([dog, white].map((i) => ({ ...i, subShop: 'PLUS' })), 'subShop', 'PLUS')).toHaveLength(2)
  })
  test('one mark in the catalog is enough: the known codes are not mixed in', () => {
    const list = [dog, { ...item('CAPE', 'CAPE'), id: 'CAPE', access: 'PURCHASE', subShop: 'DIAMOND' } as unknown as CosmeticItem]
    expect(tierItems(list, 'subOnly', 'PLUS', ['PUPPY'])).toEqual([])
  })
  // вещи подписки, награды пропуска -> что герой наденет сверху
  const at = (slot: string) => item(slot, slot)
  const over: [string, ItemRef[], ItemRef[], string[]][] = [
    ['the free places are taken by the rewards of the season', [at('HAT')], [at('CAPE'), at('EFFECT')], ['CAPE', 'EFFECT']],
    ['a cape is not seen under wings', [at('HAT'), at('WINGS')], [at('CAPE'), at('EFFECT')], ['EFFECT']],
    ['two things do not share one place, the puppy sits on the head', [item('PUPPY', 'PET')], [at('HAT'), at('CAPE')], ['CAPE']],
    ['with no things of the plan the season still dresses the hero', [], [at('CAPE'), at('EFFECT')], ['CAPE', 'EFFECT']],
  ]
  for (const [name, own, pass, want] of over) test(name, () => expect(alongWith(own, pass).map((i) => i.code)).toEqual(want))
  test('puppy and sombrero alternate; wings and hat stay together', () => {
    const pet = item(dog.id, 'PET'), hat = item('SOMBRERO', 'HAT'), wings = item('WINGS', 'WINGS')
    expect(tierLooks([pet, hat])).toEqual([[pet], [hat]])
    expect(tierLooks([hat, wings])).toEqual([[hat, wings]])
    expect(tierLooks([])).toEqual([])
  })
})

describe('subscription shop showcase', () => {
  const e = (code: string, rarity: ItemRef['rarity'], price: number, sales = 0) => ({ ref: { ...item(code, 'CAPE'), rarity }, price, sales })
  test('one card per item: the buyable, rarest colorway stands for it', () => {
    const list = [e('CAPE~blue', 'MYTHIC', 9000), e('CAPE~red', 'RELIC', 0), e('CAPE~green', 'MYTHIC', 9000, 4)]
    expect(lavkaShowcase(list).map((x) => x.ref.code)).toEqual(['CAPE~green'])
  })
  test('valuable first: rarity, then price, then sales; capped', () => {
    const list = [e('HAT', 'EPIC', 1400), e('PET', 'MYTHIC', 9000, 1), e('WINGS', 'LEGENDARY', 5000), e('FX', 'MYTHIC', 9000, 3), e('FREE', 'RELIC', 0)]
    expect(lavkaShowcase(list, 3).map((x) => x.ref.code)).toEqual(['FX', 'PET', 'WINGS'])
  })
  test('an effect never opens the row: on a small card it reads as a bare hero', () => {
    const fx = { ref: { ...item('MAGMA', 'EFFECT'), rarity: 'MYTHIC' as const }, price: 9000, sales: 9 }
    expect(lavkaShowcase([fx, e('HAT', 'EPIC', 1400), e('PET', 'EPIC', 1500)]).map((x) => x.ref.code)).toEqual(['PET', 'HAT', 'MAGMA'])
  })
})
