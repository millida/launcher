import { describe, expect, test } from 'bun:test'
import { byKind, catalogReqs, kindOfProject, kindOfSection } from './downloadDeps'

describe('what a catalogue item needs', () => {
  test('a mod required by a resource pack stays a mod', () => {
    expect(catalogReqs([{ kind: 'REQUIRED', slug: 'entity-texture-features', section: 'mods', title: 'ETF' }])).toEqual([
      { slug: 'entity-texture-features', title: 'ETF', kind: 'mod' },
    ])
  })
  const left: [string, { kind: string; slug: string | null; section: string | null; title: string }][] = [
    ['an optional one (Better Leaves advises Cull Leaves)', { kind: 'OPTIONAL', slug: 'cull-leaves', section: 'mods', title: 'Cull Leaves' }],
    ['one that is not in the catalogue', { kind: 'REQUIRED', slug: null, section: 'mods', title: 'OptiFine' }],
    ['a modpack: it never goes into a build', { kind: 'REQUIRED', slug: 'pack', section: 'modpacks', title: 'Pack' }],
    ['one without a section: nothing says where to put it', { kind: 'REQUIRED', slug: 'x', section: null, title: 'X' }],
  ]
  for (const [why, dep] of left) test(`left out: ${why}`, () => expect(catalogReqs([dep])).toEqual([]))
  test('nothing required is an empty list, not an error', () => {
    expect(catalogReqs(undefined)).toEqual([])
    expect(catalogReqs(null)).toEqual([])
  })
})

test('sections and Modrinth types map to the kinds the core knows', () => {
  expect(['mods', 'texture-packs', 'shaders', 'data-packs', 'addons', ''].map(kindOfSection)).toEqual(['mod', 'resourcepack', 'shader', 'datapack', null, null])
  expect(['mod', 'resourcepack', 'shader', 'modpack', undefined].map(kindOfProject)).toEqual(['mod', 'resourcepack', 'shader', 'mod', 'mod'])
})

test('one call per kind: picked resource packs and the mods they need go to different folders', () => {
  const items = [
    { id: 'fresh', kind: 'resourcepack' },
    { id: 'etf', kind: 'mod' },
    { id: 'leaves', kind: 'resourcepack' },
  ]
  expect(byKind(items).map(([k, l]) => [k, l.map((x) => x.id)])).toEqual([
    ['resourcepack', ['fresh', 'leaves']],
    ['mod', ['etf']],
  ])
})
