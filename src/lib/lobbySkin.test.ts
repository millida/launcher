import { describe, expect, it, mock } from 'bun:test'
import type { Wait } from './lobbyLook'

let detect: () => Promise<boolean> = () => new Promise(() => {})
let drawnSlim: () => Promise<boolean> = () => new Promise(() => {})
let wardrobe: () => Promise<unknown> = async () => null
let source = 'millida'
let bare: boolean | null = null
const faces: (string | null)[] = []

mock.module('./characterStage', () => ({ nickSkinUrl: (nick: string) => 'https://skins.test/' + nick }))
mock.module('./gameProfile', () => ({ loadWardrobe: () => wardrobe(), skinSource: () => source, textureVersion: 0 }))
mock.module('./lookHint', () => ({ lookHint: () => null }))
mock.module('../state/accounts', () => ({ lookOwner: () => '', getAccount: () => null }))
mock.module('./skinArms', () => ({ detectSlimFromUrl: () => detect(), slimDrawnFromUrl: () => drawnSlim() }))
mock.module('../state/ownFace', () => ({ noteOwnFace: async (skin: string | null) => void faces.push(skin) }))
mock.module('../state/bareSkin', () => ({ noteBareSkin: (b: boolean) => void (bare = b) }))

const { nickLookSkin, wornSlim, loadLookSkin, SLIM_DETECT_WAIT_MS } = await import('./lobbySkin')

const WARDROBE: { why: string; answer: () => Promise<unknown>; skin: string; failed: boolean }[] = [
  {
    why: 'no network: the nick skin is only a stand-in, and the lobby swapped the kept skin for this unreachable address and showed no figure',
    answer: () => Promise.reject(new Error('host unknown')),
    skin: 'https://skins.test/Player',
    failed: true,
  },
  {
    why: 'the wardrobe answered with a skin: the real answer must replace the kept skin',
    answer: async () => ({ active: { skinUrl: 'https://skins.test/own.png', capeUrl: null, model: 'classic' } }),
    skin: 'https://skins.test/own.png',
    failed: false,
  },
  {
    why: 'the wardrobe answered with no skin of its own: the white figure is an answer, not a failure',
    answer: async () => ({ active: { skinUrl: null, capeUrl: null, model: 'classic' } }),
    skin: '/skins/white.png',
    failed: false,
  },
]

describe('a wardrobe that did not answer is told apart from its answer', () => {
  for (const row of WARDROBE) {
    it(row.why, async () => {
      wardrobe = row.answer
      detect = async () => false
      drawnSlim = async () => false
      const look = await loadLookSkin('Player', true)
      expect(look.skin, row.why).toBe(row.skin)
      expect(look.skinFailed === true, row.why).toBe(row.failed)
    })
  }
})

it('the white figure and its button are for people without a skin, a licence player has the Mojang one', async () => {
  wardrobe = async () => ({ active: { skinUrl: null, capeUrl: null, model: 'classic' } })
  detect = async () => false
  await loadLookSkin('Player', true)
  expect(bare).toBe(true)
  source = 'mojang'
  const look = await loadLookSkin('Player', true)
  source = 'millida'
  expect(look.skin).toBe('https://skins.test/Player')
  expect(bare).toBe(false)
})

it('the face in the corner is cut from the skin the figure wears, not asked by nick', async () => {
  faces.length = 0
  wardrobe = async () => ({ active: { skinUrl: 'https://cdn.test/new.png', capeUrl: null, model: 'classic' } })
  await loadLookSkin('Player', true)
  await loadLookSkin('Player', false)
  expect(faces).toEqual(['https://cdn.test/new.png', null])
})

function clock() {
  const timers: { ms: number; fire: () => void }[] = []
  const wait: Wait = (ms) => new Promise((ok) => timers.push({ ms, fire: ok }))
  const pass = async (ms: number) => {
    for (const t of timers.filter((x) => x.ms <= ms)) t.fire()
    await new Promise((ok) => setTimeout(ok, 0))
  }
  return { wait, pass }
}

/**
 * The nick skin stands in for a hung wardrobe on the home figure.
 *
 * case                              verdict                          pinned by
 * texture never loads               Steve arms at the limit          a hung image left the stage with no figure
 * texture answers slim in time      slim arms                        the limit must not throw away a real answer
 */
describe('the nick skin stand-in never hangs the home figure', () => {
  it('a texture that never loads gives classic arms at the limit', async () => {
    detect = () => new Promise(() => {})
    const c = clock()
    const out: { look: Awaited<ReturnType<typeof nickLookSkin>> | null } = { look: null }
    void nickLookSkin('Player', c.wait).then((l) => (out.look = l))
    await c.pass(SLIM_DETECT_WAIT_MS)
    expect(out.look,'a hung skin image must not keep the home figure without a look').toEqual({ skin: 'https://skins.test/Player', slim: false, cape: null })
  })

  it('a slim answer in time is kept', async () => {
    detect = async () => true
    const c = clock()
    const look = await nickLookSkin('Alex', c.wait)
    expect(look.slim, 'a skin read as slim in time must keep its slim arms').toBe(true)
  })
})

/**
 * The arms cosmetics are built for must be the arms the engine puts on the figure.
 *
 * wardrobe says   texture                 verdict   pinned by
 * slim            not read at all         slim      a slim answer needs no texture load
 * classic         wide-only faces empty   slim      the engine narrows such arms; wide sleeves hung off them
 * classic         real wide arm pixels    classic   a Steve skin keeps wide arms
 * classic         unreadable              classic   a broken texture keeps the wardrobe answer
 * classic         never loads             classic   a hung image must not hold the figure back
 */
const ARMS: { why: string; slim: boolean; texture: () => Promise<boolean>; worn: boolean }[] = [
  { why: 'a slim wardrobe answer is final', slim: true, texture: () => Promise.reject(new Error('must not be read')), worn: true },
  { why: 'a slim-drawn skin labelled classic gets slim cosmetics, as the engine draws slim arms', slim: false, texture: async () => true, worn: true },
  { why: 'a real Steve skin keeps wide cosmetics', slim: false, texture: async () => false, worn: false },
  { why: 'an unreadable texture falls back to the wardrobe answer', slim: false, texture: () => Promise.reject(new Error('tainted')), worn: false },
  { why: 'a texture that never loads falls back at the limit', slim: false, texture: () => new Promise(() => {}), worn: false },
]

describe('wornSlim follows the arms the engine draws', () => {
  for (const row of ARMS) {
    it(row.why, async () => {
      drawnSlim = row.texture
      const c = clock()
      const out: { slim: boolean | null } = { slim: null }
      void wornSlim('https://skins.test/skin.png', row.slim, c.wait).then((s) => (out.slim = s))
      await new Promise((ok) => setTimeout(ok, 0))
      await c.pass(SLIM_DETECT_WAIT_MS)
      expect(out.slim, row.why).toBe(row.worn)
    })
  }
})
