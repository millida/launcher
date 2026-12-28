import { expect, test } from 'bun:test'
import type { ItemRef, Rarity } from '../../lib/rubies'
import { floatItems, tiles } from './chestItems'

const it = (code: string, slot: string, rarity: Rarity): ItemRef => ({ code, name: code, slot, rarity, preview: null })
const way = (item: ItemRef, owned = false) => ({ item, owned, chance: 0 })

test('вокруг сундука парят редкие вещи из разных мест, эффектов среди них нет', () => {
  const list = [
    it('W1', 'WINGS', 'LEGENDARY'), it('W2', 'WINGS', 'LEGENDARY'), it('W3', 'WINGS', 'EPIC'),
    it('AURA', 'EFFECT', 'MYTHIC'), it('PET', 'PET', 'EPIC'), it('HAT', 'HAT', 'RARE'), it('CAPE', 'CAPE', 'COMMON'),
  ]
  expect(floatItems(list, 4).map((x) => x.code)).toEqual(['W1', 'PET', 'HAT', 'CAPE'])
  expect(floatItems(list, 6).map((x) => x.code)).toEqual(['W1', 'PET', 'HAT', 'CAPE', 'W2', 'W3'])
})

test('ящик из одних эффектов показывает эффекты', () => {
  expect(floatItems([it('A', 'EFFECT', 'EPIC'), it('B', 'EFFECT', 'RARE')]).map((x) => x.code)).toEqual(['A', 'B'])
})

test('расцветки сливаются в одну карточку: на ней самая редкая, галочка — когда есть все', () => {
  const list = tiles([way(it('X', 'HAT', 'COMMON'), true), way(it('X~gold', 'HAT', 'EPIC')), way(it('Y', 'HAT', 'RARE'), true)])
  expect(list.map((x) => [x.way.item.code, x.owned])).toEqual([['X~gold', false], ['Y', true]])
})
