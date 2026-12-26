import { beforeEach, describe, expect, mock, test } from 'bun:test'
import type { LookSkin } from './lobbySkin'

const look = (skin: string, skinFailed?: boolean): LookSkin => ({ skin, slim: false, cape: null, ...(skinFailed ? { skinFailed } : {}) })
let live: () => Promise<LookSkin> = async () => look('live')
let kept: LookSkin | null = null
let guest: LookSkin | null = null
mock.module('./lobbySkin', () => ({ loadLookSkin: () => live() }))
mock.module('./lookCache', () => ({ keptLookSkin: async () => kept }))
mock.module('./guestHero', () => ({ guestLook: () => guest }))
mock.module('../state/bareSkin', () => ({ MANNEQUIN_URL: 'mannequin' }))

const { ownLook } = await import('./ownLook')

describe('ownLook', () => {
  beforeEach(() => {
    live = async () => look('live')
    kept = look('kept')
    guest = null
  })
  const skin = async () => (await ownLook('Steve', true, 20)).skin

  test('the live skin wins over the kept one: the prize stood on a skin the player no longer had', async () => {
    expect(await skin()).toBe('live')
  })
  test('the service is silent, fails or answers by nick only: the last own skin stands', async () => {
    live = () => new Promise(() => {})
    expect(await skin(), 'silent').toBe('kept')
    live = () => Promise.reject(new Error('down'))
    expect(await skin(), 'failed').toBe('kept')
    live = async () => look('nick', true)
    expect(await skin(), 'by nick').toBe('kept')
  })
  test('nothing is known: a grey mannequin, never a stranger', async () => {
    kept = null
    live = () => new Promise(() => {})
    expect(await skin()).toBe('mannequin')
  })
  test('a guest keeps the hero of the build', async () => {
    guest = look('hero')
    expect(await skin()).toBe('hero')
  })
})
