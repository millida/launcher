import { expect, test } from 'bun:test'
import { takeShopSection, wantShopSection } from './shopIntent'

test('a section named by a link is taken once', () => {
  wantShopSection('shards')
  expect(takeShopSection()).toBe('shards')
  expect(takeShopSection(), 'the shop scrolls once, not on every visit').toBe('')
})

test('the name is cut down to a safe id', () => {
  wantShopSection('Shards<script>?x=1')
  expect(takeShopSection()).toBe('shardsscriptx1')
})
