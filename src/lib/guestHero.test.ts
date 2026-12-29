import { afterAll, describe, expect, mock, test } from 'bun:test'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

let account: { kind: string } | null = null
mock.module('../state/accounts', () => ({ getAccount: () => account }))
const kept = new Map<string, string>()
const was = globalThis.localStorage
Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } })
afterAll(() => void Object.assign(globalThis, { localStorage: was }))
const { MAIN_HERO, chestHero, guestHero, guestLook, heroAt, partnerHero } = await import('./guestHero')

const DIR = join(import.meta.dir, '../../public')
/** Тонкие руки — 3 точки: правый столбец руки 64×64 пуст. Ширина и высота — в заголовке PNG. */
const size = (f: string) => [readFileSync(f).readUInt32BE(16), readFileSync(f).readUInt32BE(20)]

describe('the hero shown to a guest', () => {
  test('every hero of the list is in the build, once, and all files are used', () => {
    const files = readdirSync(join(DIR, 'skins/heroes')).sort()
    const list = files.map((_, i) => heroAt(i).skin)
    expect(new Set(list).size).toBe(files.length)
    for (const skin of list) {
      expect(existsSync(join(DIR, skin)), skin).toBe(true)
      expect(size(join(DIR, skin)), skin).toEqual([64, 64])
    }
    expect(heroAt(files.length).skin, 'the round starts again').toBe(MAIN_HERO.skin)
  })
  test('the first launch meets the main heroine, she does not change while the window is open, the partner is another hero', () => {
    expect(guestHero()).toEqual(MAIN_HERO)
    expect(MAIN_HERO).toEqual({ skin: '/skins/heroes/010.png', slim: true, cape: null })
    expect(guestHero()).toEqual(MAIN_HERO)
    expect(partnerHero().skin).not.toBe(guestHero().skin)
    expect(kept.get('m-guest-run'), 'the next launch takes the next hero').toBe('1')
  })
  test('every film has its own hero, an unknown one leaves the main heroine', async () => {
    const films = Object.values((await import('../components/chest/reel/reels.json')).default as Record<string, string>).map((f) => f.split('/').pop()!)
    const heroes = films.map((f) => chestHero(f)?.skin)
    expect(heroes.every(Boolean)).toBe(true)
    expect(new Set(heroes).size).toBe(films.length)
    expect(chestHero('wings.8d29377a97')).toEqual(MAIN_HERO)
    expect(chestHero('mystery.1')).toBeNull()
  })
  test('a person who signed in or plays with a licence sees their own skin', () => {
    account = null
    expect(guestLook(false)).toEqual(MAIN_HERO)
    account = { kind: 'offline' }
    expect(guestLook(false)).toEqual(MAIN_HERO)
    expect(guestLook(true)).toBeNull()
    account = { kind: 'microsoft' }
    expect(guestLook(false)).toBeNull()
  })
})
