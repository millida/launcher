import { expect, test } from 'bun:test'
import { shopSectionOf } from './shopIntent'

test('both spellings of the link name the same section', () => {
  expect(shopSectionOf('shards')).toBe('shards')
  expect(shopSectionOf('shop/shards')).toBe('shards')
  expect(shopSectionOf('/Cases/')).toBe('cases')
})

test('a bare link opens the shop where it was', () => {
  expect(shopSectionOf('')).toBe('')
  expect(shopSectionOf('shop')).toBe('')
})

test('only letters, digits and dashes reach the anchor', () => {
  expect(shopSectionOf('Shards<script>?x=1')).toBe('shardsscriptx1')
  expect(shopSectionOf('a'.repeat(60))).toHaveLength(24)
})
