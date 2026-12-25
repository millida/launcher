import { describe, expect, test } from 'bun:test'
import type { CosmeticItem } from './gameProfile'
import { wornItem } from './wearReady'

const item = (id: string, more: Partial<CosmeticItem> = {}): CosmeticItem => ({ id, name: id, slot: 'HAT', access: 'SHOP', model: 'geometry.' + id, texture: id + '.png', ...more })
const items = [
  item('CAP'),
  item('WINGS~red', { baseId: 'WINGS', variants: [{ name: 'red', texture: 'red.png', emissive: 'red_e.png' }] }),
  item('WINGS~blue', { baseId: 'WINGS', variants: [{ name: 'blue', texture: 'blue.png' }] }),
  item('GHOST', { model: undefined }),
]

describe('wornItem', () => {
  test('вещь без расцветок — по коду', () => expect(wornItem(items, 'CAP')).toEqual({ item: items[0]!, texture: 'CAP.png' }))
  test('расцветка приносит свою картинку и свечение', () => expect(wornItem(items, 'WINGS~red')).toEqual({ item: items[1]!, texture: 'red.png', glow: 'red_e.png' }))
  test('голый код вещи с расцветками — первая расцветка', () => expect(wornItem(items, 'WINGS')?.item.id).toBe('WINGS~red'))
  test('неизвестная расцветка — первая из известных', () => expect(wornItem(items, 'WINGS~gold')?.item.id).toBe('WINGS~red'))
  test('нет в каталоге или нет модели — null', () => {
    expect(wornItem(items, 'NOPE')).toBeNull()
    expect(wornItem(items, 'GHOST')).toBeNull()
  })
})
