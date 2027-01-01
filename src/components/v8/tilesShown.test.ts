import { expect, test } from 'bun:test'
import { tilesShown } from './TileGrid'

test('without a tail the row works as before', () => {
  expect(tilesShown(9, 9, false)).toEqual({ shown: 9, over: false })
  expect(tilesShown(10, 9, false)).toEqual({ shown: 9, over: true })
})
test('the tail keeps its place, the last build gives way and «Показать все» appears', () => {
  expect(tilesShown(3, 9, true)).toEqual({ shown: 3, over: false })
  expect(tilesShown(9, 9, true)).toEqual({ shown: 8, over: true })
  expect(tilesShown(30, 9, true)).toEqual({ shown: 8, over: true })
})
test('no room at all does not go below zero', () => {
  expect(tilesShown(4, 0, true)).toEqual({ shown: 0, over: true })
})
