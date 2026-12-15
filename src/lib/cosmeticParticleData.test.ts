import { afterEach, expect, test } from 'bun:test'
import { fittingParticlesStill, particlesStill } from './cosmeticParticleData'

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
