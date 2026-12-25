import { afterEach, expect, test } from 'bun:test'
import { readAnimations } from './cosmeticAnimation'
import { fittingParticlesStill, hasParticles, particlesOf, particlesStill, servedParticles } from './cosmeticParticleData'

const scope = globalThis as unknown as Record<string, unknown>
const reduce = (on: boolean) => {
  scope.matchMedia = () => ({ matches: on })
}

afterEach(() => {
  delete scope.matchMedia
})

const cases: { why: string; lite: boolean; reduced: boolean; lobby: boolean; fitting: boolean }[] = [
  { why: 'a full PC animates the aura everywhere', lite: false, reduced: false, lobby: false, fitting: false },
  { why: 'a lite PC saves the lobby figure but still shows the tried-on aura moving', lite: true, reduced: false, lobby: true, fitting: false },
  { why: 'reduced motion stills the aura even in the wardrobe', lite: false, reduced: true, lobby: true, fitting: true },
  { why: 'reduced motion wins on a lite PC too', lite: true, reduced: true, lobby: true, fitting: true },
]

for (const c of cases) {
  test(c.why, () => {
    reduce(c.reduced)
    expect(particlesStill(c.lite)).toBe(c.lobby)
    expect(fittingParticlesStill()).toBe(c.fitting)
  })
}

/**
 * where the particles are        slot     worn as an effect   pack
 * with the model                 EFFECT   yes                 the model's own
 * with the model                 BACK     yes: a cloak with sparks
 * only in the launcher's book    EFFECT   yes                 the book's
 * nowhere                        BACK     no                  none
 */
const idle = { loop: true, animation_length: 6, bones: { moon: { rotation: [0, 0, 0] } } }
const served = { 'animation.t.idle': idle, particles: { 't:spark': { components: {} } } }

test('particles that came with the model win over the book', async () => {
  expect(await particlesOf('geometry.astral_magic', served)).toEqual({
    effects: served.particles,
    animations: { 'animation.t.idle': idle },
    triggers: [{ type: 'IDLE', target: 'ALL', name: 'animation.t.idle', priority: 1 }],
  })
  const book = (await particlesOf('geometry.astral_magic', { 'animation.t.idle': idle })) as { effects: Record<string, unknown> }
  expect(Object.keys(book.effects).length).toBeGreaterThan(0)
})

test('any piece may carry particles, not only an effect', () => {
  expect(hasParticles('BACK', served)).toBe(true)
  expect(hasParticles('EFFECT')).toBe(true)
  expect(hasParticles('BACK', { 'animation.t.idle': idle })).toBe(false)
  expect(servedParticles(null)).toBe(null)
})

test('the particles are not mistaken for a clip', () => {
  expect(Object.keys(readAnimations(served))).toEqual(['animation.t.idle'])
})
