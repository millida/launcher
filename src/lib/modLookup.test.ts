import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { ID_TO_SLUG, findProject, projectGuesses, searchText } from './modLookup'

describe('страница мода по id из его файла', () => {
  test('часть Fabric API ведёт на сам Fabric API', () => {
    for (const id of ['fabric', 'fabric-api-base', 'fabric_api_base', 'fabric-resource-loader-v0', 'fabric_rendering_v1']) {
      expect(projectGuesses(id)).toEqual(['fabric-api'])
    }
  })
  test('у окна и у ядра одна таблица адресов', () => {
    const core = readFileSync(new URL('../../src-tauri/src/engine/content/deps.rs', import.meta.url), 'utf8')
    const table = core.slice(core.indexOf('const ID_TO_SLUG'))
    const pairs = [...table.slice(0, table.indexOf('];')).matchAll(/\("([^"]+)", "([^"]+)"\)/g)].map((m) => [m[1], m[2]])
    expect(pairs.length).toBeGreaterThan(10)
    expect(ID_TO_SLUG).toEqual(Object.fromEntries(pairs))
    expect(projectGuesses('CodeChickenLib')).toEqual(['codechicken-lib'])
  })
  test('похожие имена — свои моды', () => {
    expect(projectGuesses('fabric-permissions-api-v0')).toEqual(['fabric-permissions-api-v0'])
    expect(projectGuesses('fabric-language-kotlin')).toEqual(['fabric-language-kotlin'])
  })
  test('подчёркивание в id — чёрточка в адресе, сам id — запасной', () => {
    expect(projectGuesses('entity_model_features')).toEqual(['entity-model-features', 'entity_model_features'])
    expect(projectGuesses('sodium')).toEqual(['sodium'])
  })
  test('берём первую существующую страницу', async () => {
    const asked: string[] = []
    const has = async (slug: string) => (asked.push(slug), slug === 'some_mod')
    expect(await findProject('Some_Mod', has)).toBe('some_mod')
    expect(asked).toEqual(['some-mod', 'some_mod'])
  })
  test('страницы нет или сеть молчит — null, каталог откроется с поиском', async () => {
    expect(await findProject('some_mod', async () => false)).toBeNull()
    expect(await findProject('sodium', () => Promise.reject(new Error('offline')))).toBeNull()
    expect(searchText('irons_spellbooks')).toBe('irons spellbooks')
    expect(searchText('BuildCraft|Core')).toBe('BuildCraft Core')
  })
})
