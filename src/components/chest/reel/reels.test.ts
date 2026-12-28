import { expect, test } from 'bun:test'
import names from './reels.json'
import { reelOf } from './reels'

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
