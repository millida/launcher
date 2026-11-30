import { describe, expect, test } from 'bun:test'
import { Group, Object3D, Vector3 } from 'three'

const store = new Map<string, string>()
globalThis.localStorage ??= {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage

const { readAnimations } = await import('./cosmeticAnimation')
const { DUO_EMOTE_CODES } = await import('./duoEmotes')
const { withDuoClips } = await import('./duoModel')
const { duoPair } = await import('./duoPreview')

const clips = readAnimations(withDuoClips(null).animations)

function figure() {
  const skin: Record<string, Object3D> = {}
  for (const part of ['head', 'body', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg']) skin[part] = new Group()
  return { skin, position: new Vector3(), scale: new Vector3(1, 1, 1) }
}

const pose = (code: string, seconds: number) => {
  const pair = duoPair(code, clips, null)!
  pair.playing.paused = true
  pair.playing.progress = seconds
  const f = figure()
  pair.playing.update(f, 0)
  return f
}

/** Where a limb hanging down points: the viewer's front is +z. */
const down = (part: Object3D | undefined) => new Vector3(0, -1, 0).applyEuler(part!.rotation)
const front = (part: Object3D | undefined) => new Vector3(0, 0, 1).applyEuler(part!.rotation)

describe('paired emotes in a preview', () => {
  for (const code of DUO_EMOTE_CODES)
    test(`${code} has both halves even when the server sent no model`, () => {
      const pair = duoPair(code, clips, null)
      expect(pair?.partner, 'the second figure would not appear').not.toBeNull()
      expect(pair?.sequence.main.loop, 'a short clip froze in the rest pose').toBe(true)
    })

  test('an ordinary emote is not a pair', () => expect(duoPair('CAT_OFFERING', clips, null)).toBeNull())

  test('a hug reaches forward, not behind the back', () => {
    const f = pose('DUO_HUG', 1)
    expect(down(f.skin.rightArm).z).toBeGreaterThan(0.9)
    expect(down(f.skin.leftArm).z).toBeGreaterThan(0.9)
  })

  test('a bow looks down and lowers the figure', () => {
    const f = pose('DUO_BOW', 1)
    expect(front(f.skin.head).y).toBeLessThan(-0.5)
    expect(f.position.y).toBeLessThan(0)
  })

  test('the second turn of a short clip starts over', () => {
    const pair = duoPair('DUO_TWIRL', clips, null)!
    pair.playing.progress = 3 + 0.1
    expect(pair.stage().b.yaw, 'the spin kept counting past the end of the clip').toBeCloseTo(Math.PI / 2, 5)
  })

  test('a clip from the server wins over the copy, missing ones are filled', () => {
    const mine = { loop: false, animation_length: 9, bones: { head: { rotation: [1, 0, 0] } } }
    const merged = readAnimations(withDuoClips({ geometry: {}, animations: { animations: { 'animation.duo.waltz.a': mine } } }).animations)
    expect(merged['animation.duo.waltz.a']?.length).toBe(9)
    expect(merged['animation.duo.waltz.b']).toBeDefined()
  })
})
