import { describe, expect, test } from 'bun:test'
import { missingOpt, optFps, optLoaders, optMods } from './optimizeMods'

const ids = (l: string, files: string[] = [], version = '1.21.1') => missingOpt(l, version, files).map((m) => m.id)

describe('mods picked by loader', () => {
  test('fabric and quilt get Sodium, forge gets Embeddium', () => {
    expect(ids('fabric'), 'Fabric list').toEqual(['sodium', 'lithium', 'ferritecore', 'entityculling', 'immediatelyfast', 'modernfix'])
    expect(ids('quilt'), 'Quilt shares the Fabric list').toEqual(ids('fabric'))
    expect(ids('forge'), 'Forge list').toEqual(['embeddium', 'ferritecore', 'entityculling', 'modernfix', 'immediatelyfast'])
    expect(ids('neoforge')[0], 'NeoForge 1.21.1 has Sodium').toBe('sodium')
    expect(ids('neoforge', [], '1.20.4')[0], 'no Sodium for NeoForge 1.20.4').toBe('embeddium')
  })
  test('vanilla has nothing to install', () => {
    expect(optMods('vanilla', '1.21.1'), 'no loader no mods').toEqual([])
  })
  test('quilt also looks for fabric files', () => {
    expect(optLoaders('quilt'), 'quilt loaders').toEqual(['quilt', 'fabric'])
    expect(optLoaders('forge'), 'forge loaders').toEqual(['forge'])
  })
})

describe('what is already installed', () => {
  test('installed files drop out of the list', () => {
    expect(ids('fabric', ['sodium-fabric-0.5.jar', 'lithium-fabric-0.12.jar']), 'two of six present').toEqual(['ferritecore', 'entityculling', 'immediatelyfast', 'modernfix'])
  })
  test('Sodium Extra is not Sodium', () => {
    expect(ids('fabric', ['sodium-extra-0.5.jar']).includes('sodium'), 'extra needs Sodium itself').toBe(true)
  })
  test('a build with one renderer is never offered another', () => {
    const jars = ['sodium-neoforge-0.8.15+mc1.21.1.jar', 'embeddium-1.0.15+mc1.21.1.jar', 'rubidium-mc1.20.1-0.7.1a.jar']
    for (const loader of ['forge', 'neoforge'])
      for (const jar of jars) expect(ids(loader, [jar]).filter((i) => i === 'sodium' || i === 'embeddium'), `${loader} with ${jar}`).toEqual([])
  })
  test('everything present means nothing missing', () => {
    const all = ['embeddium-1.jar', 'ferritecore-6.jar', 'entityculling-1.jar', 'modernfix-5.jar', 'ImmediatelyFast-1.jar']
    expect(ids('forge', all), 'fully optimized forge').toEqual([])
  })
})

describe('fps estimate', () => {
  test('no data gives no number', () => {
    expect(optFps(missingOpt('fabric', '1.21.1', [])), 'unknown estimate stays null').toBeNull()
  })
  test('sums known numbers', () => {
    const [a, b] = optMods('fabric', '1.21.1')
    expect(optFps([{ ...a, fps: 10 }, { ...b, fps: 5 }]), 'sum').toBe(15)
  })
})
