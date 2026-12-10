import { describe, expect, test } from 'bun:test'
import { classify, diversify, installRequest, interleave, oneLine, type PlayChoice } from './roomCatalog'

describe('what a catalogue card is in the room wizard', () => {
  const cases: Array<[Parameters<typeof classify>[0], string, ReturnType<typeof classify>, string]> = [
    ['modpacks', 'OneBlock', null, '09.12: OneBlock is a server mode, never a modpack'],
    ['modpacks', 'All the Mods 10 - ATM10', 'pack', 'a real modpack stays a pack'],
    ['maps', 'Voidblock - Skyblock', 'modes', 'a SkyBlock map is a mode'],
    ['plugins', 'BedWars', 'modes', 'a BedWars plugin is a mode'],
    ['maps', 'SkyWars Reforged', 'mini', 'a SkyWars map is a mini-game'],
    ['maps', 'Parkour Paradise', 'mini', 'a parkour map is a mini-game, as in the catalogue'],
    ['maps', 'Radiant City Official', 'maps', 'an adventure city is a map'],
    ['maps', 'FPS Benchmark', null, 'benchmarks are not for playing'],
  ]
  for (const [section, title, want, why] of cases) test(why, () => expect(classify(section, title)).toBe(want))
  test('a map from the mini-game category is a mini-game', () => expect(classify('maps', 'Lucky Blocks PvP', ['мини-игры'])).toBe('mini'))
})

describe('one line under a tile', () => {
  test('generated filler is cut', () => expect(oneLine('Эта карта для Minecraft — это испытание на выживание. Ещё текст')).toBe('Испытание на выживание'))
  test('the «это … созданная автором» filler is cut', () => expect(oneLine('Это карта мини-игры SkyWars Reforged, созданная SubChronos и командой')).toBe('Карта мини-игры SkyWars Reforged'))
  test('the title repeated at the start is cut', () => expect(oneLine('Cave Horror Project 1 — это хоррор-сборка для Minecraft на Forge', 70, 'Cave Horror Project 1 - Best Horror Modpack')).toBe('Хоррор-сборка для Minecraft на Forge'))
  test('a long text is cut on a word', () => {
    const s = oneLine('Сюжетная RPG с самописными боссами, пятью классами и котом-спутником, который ходит за тобой везде')
    expect(s.length).toBeLessThanOrEqual(71)
    expect(s.endsWith('…')).toBe(true)
  })
})

describe('the «Все» feed', () => {
  const c = (id: string): PlayChoice => ({ kind: 'maps', id, title: id, line: '', cover: null, versions: null })
  test('kinds take turns', () => expect(interleave([[c('a1'), c('a2')], [c('b1')], [c('c1'), c('c2')]]).map((x) => x.id)).toEqual(['a1', 'b1', 'c1', 'a2', 'c2']))
})

describe('a series does not bury the list', () => {
  const c = (title: string): PlayChoice => ({ kind: 'mini', id: title, title, line: '', cover: null, versions: null })
  test('one of each family first', () =>
    expect(diversify([c('Parkour Paradise 2'), c('Spiral Parkour'), c('BedWars Cave'), c('Parkour Paradise 3'), c('Hide and Seek')]).map((x) => x.title)).toEqual(['Parkour Paradise 2', 'BedWars Cave', 'Hide and Seek', 'Spiral Parkour', 'Parkour Paradise 3']))
})

describe('what is installed on the new server', () => {
  test('a partner pack goes through its own route', () => expect(installRequest({ section: 'modpacks', slug: 'x', hostingPack: 'atm10' }).path).toBe('/installs/partner'))
  test('a map replaces the world', () => expect(installRequest({ section: 'maps', slug: 'm' }).body).toEqual({ section: 'maps', slug: 'm', replaceWorld: true }))
  test('a plugin keeps the world', () => expect(installRequest({ section: 'plugins', slug: 'p' }).body).toEqual({ section: 'plugins', slug: 'p' }))
})
