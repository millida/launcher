import { describe, expect, test } from 'bun:test'
import { missingOpt, optFps, optLoaders, optMods } from './optimizeMods'

const ids = (l: string, files: string[] = []) => missingOpt(l, files).map((m) => m.id)

describe('mods picked by loader', () => {
  test('fabric and quilt get Sodium, forge gets Embeddium', () => {
    expect(ids('fabric'), 'Fabric list').toEqual(['sodium', 'lithium', 'ferritecore', 'entityculling', 'immediatelyfast', 'modernfix'])
    expect(ids('quilt'), 'Quilt shares the Fabric list').toEqual(ids('fabric'))
    expect(ids('forge'), 'Forge list').toEqual(['embeddium', 'ferritecore', 'entityculling', 'modernfix', 'immediatelyfast'])
    expect(ids('neoforge'), 'NeoForge shares the Forge list').toEqual(ids('forge'))
  })
  test('vanilla has nothing to install', () => {
    expect(optMods('vanilla'), 'no loader no mods').toEqual([])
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
  test('everything present means nothing missing', () => {
    const all = ['embeddium-1.jar', 'ferritecore-6.jar', 'entityculling-1.jar', 'modernfix-5.jar', 'ImmediatelyFast-1.jar']
    expect(ids('forge', all), 'fully optimized forge').toEqual([])
  })
})

describe('fps estimate', () => {
  test('no data gives no number', () => {
    expect(optFps(missingOpt('fabric', [])), 'unknown estimate stays null').toBeNull()
  })
  test('sums known numbers', () => {
    const [a, b] = optMods('fabric')
    expect(optFps([{ ...a, fps: 10 }, { ...b, fps: 5 }]), 'sum').toBe(15)
  })
})
