import { expect, test } from 'bun:test'
import names from './reels.json'
import { dropReel, reelOf, takeList, useList } from './reels'

test('ролик есть у любого сундука: свой, у незнакомого — входной', () => {
  const have: Record<string, string> = names
  const at = (name: string) => ({ base: 'https://cdn.millida.net/t/chest-reels/' + name.split('/')[0] + '/', id: name.split('/')[1]! })
  const cases: [string, string][] = [
    ['newyear', 'newyear'], ['wings', 'wings'], ['pets', 'pets'], ['effects', 'effects'], ['capes', 'capes'], ['shards', 'shards'], ['starter', 'starter'], ['emotes', 'emotes'], ['hats', 'hats'],
    ['mythic', 'end'], ['dark', 'wither'], ['flame', 'portal'],
    ['COMMON', 'starter'], ['RARE', 'shards'], ['EPIC', 'effects'], ['LEGEND', 'wings'],
    ['сундук, которого ещё не было', 'starter'],
  ]
  for (const [chest, film] of cases) expect(reelOf(chest), chest).toEqual(at(have[film]!))
})
test('в каждом имени — отпечаток содержимого', () => {
  for (const [k, v] of Object.entries(names)) expect(v).toMatch(new RegExp(`^s\\d/${k}\\.[0-9a-f]{10}$`))
})

test('the list from the CDN: only a known chest with its own film and a whole name', () => {
  expect(takeList({ newyear: 's6/newyear.0123456789', pets: 's6/wings.0123456789', nothing: 's6/nothing.0123456789', end: '../end.0123456789', hats: 7 })).toEqual({ newyear: 's6/newyear.0123456789' })
  for (const bad of [null, 'x', 3, []]) expect(takeList(bad)).toEqual({})
})

test('a promised film that is not there gives its place back to the built-in one, and a broken list changes nothing', () => {
  const was = reelOf('newyear')
  useList({ newyear: 's6/newyear.0123456789' })
  expect(reelOf('newyear')!.id).toBe('newyear.0123456789')
  dropReel('newyear.0123456789')
  expect(reelOf('newyear')).toEqual(was)
  useList('<html>')
  expect(reelOf('newyear')).toEqual(was)
})
