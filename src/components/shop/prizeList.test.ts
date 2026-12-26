import { expect, test } from 'bun:test'

globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {}, key: () => null, length: 0 } as Storage
const { prizeList } = await import('./chestItems')

const tile = (base: string) => ({ base }) as never
const label = (l: ReturnType<typeof prizeList>) => l.map((x) => ('tile' in x ? (x.tile as { base: string }).base : x.coin.kind + (x.coin.always ? '!' : '')))

// Владелец 25.12.2026: «одним списком, а не двумя разными», осколки последние.
test('prizes stand in one list: items first, then rubies, the shards of every opening are the very last', () => {
  const shards = { kind: 'shards' as const, min: 5, max: 10, always: true }
  const spare = { kind: 'shards' as const, min: 1, max: 3 }
  const rubies = { kind: 'rubies' as const, min: 1, max: 3 }
  expect(label(prizeList([tile('WINGS'), tile('HAT')], [shards, spare, rubies]))).toEqual(['WINGS', 'HAT', 'rubies', 'shards', 'shards!'])
  expect(label(prizeList([], [shards]))).toEqual(['shards!'])
})
