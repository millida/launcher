import { expect, test } from 'bun:test'
import type { ItemRef } from '../../lib/rubies'

const noop = () => {}
const scope = globalThis as unknown as Record<string, unknown>
scope.localStorage ??= { getItem: () => null, setItem: noop, removeItem: noop }
scope.sessionStorage ??= scope.localStorage
scope.matchMedia ??= () => ({ matches: false, addEventListener: noop, removeEventListener: noop })
const { wornRefs } = await import('./ShopFigure')

const known = new Map(['CROWN', 'JACKET~black', 'JACKET~blue', 'WINGS'].map((code) => [code, { code, name: code, slot: 'HAT', rarity: 'RARE', preview: null } as ItemRef]))
const codes = (worn: string[]) => wornRefs(new Set(worn), known).map((i) => i.code)

test('the shop figure wears each worn thing once, in its own colour', () => {
  expect(codes(['CROWN', 'JACKET~blue', 'JACKET'])).toEqual(['CROWN', 'JACKET~blue'])
})
test('worn things that came before the catalogue have no colour yet: the first one stands in, the unknown is skipped', () => {
  expect(codes(['JACKET', 'GONE'])).toEqual(['JACKET~black'])
  expect(codes([])).toEqual([])
})
