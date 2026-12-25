/** Seconds a still figure's effect is run ahead, so a reduced-motion or lite frame shows a formed aura instead of an empty one. */
export const PARTICLE_WARM_SECONDS = 1.2

/** The same for a showcase: the slowest effects take this long to fill up. */
export const SHOWCASE_WARM_SECONDS = 2.6

/** Кадр витрины: сколько секунд эффект уже идёт и, если кадр выбран, какой бросок. */
export interface ShowcaseFrame {
  warm: number
  seed?: number
}
const SHOWCASE_FRAME: ShowcaseFrame = { warm: SHOWCASE_WARM_SECONDS }
/** У «Горящей магмы» всего три искры: в случайном кадре их нет или они за спиной, поэтому момент выбран. */
const PICKED: Record<string, ShowcaseFrame> = { magma: { warm: 0.69, seed: 368 } }
export const showcaseFrame = (model: string | undefined): ShowcaseFrame => (model && PICKED[particleKey(model)]) || SHOWCASE_FRAME

const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

// A lite PC keeps the aura but not its per-frame simulation: up to thousands of CPU-built quads every frame is the cost it opted out of.
export const particlesStill = (lite: boolean): boolean => lite || reducedMotion()

// The wardrobe is where an effect is tried on before buying: a frozen aura there reads as a broken item, so only reduced motion stills it.
export const fittingParticlesStill = (): boolean => reducedMotion()

/**
 * Particles that came with the model itself. The service keeps geometry and animations and nothing else, so an effect
 * drawn after a release rides under `animations.particles`: a new aura needs no new launcher.
 */
export function servedParticles(animations: unknown): Record<string, unknown> | null {
  if (!animations || typeof animations !== 'object') return null
  const { particles, ...clips } = animations as Record<string, unknown>
  if (!particles || typeof particles !== 'object') return null
  const [name] = Object.keys(clips)
  return { effects: particles, animations: clips, triggers: name ? [{ type: 'IDLE', target: 'ALL', name, priority: 1 }] : [] }
}

export const hasParticles = (slot: string | undefined, animations?: unknown): boolean => slot === 'EFFECT' || servedParticles(animations) !== null

export const particleKey = (model: string): string => model.replace(/^geometry\./, '')

type Book = Record<string, unknown>

let book: Promise<Book | null> | null = null

// The book is 166 KB: it must stay a lazy chunk, fetched only when an effect is actually worn.
function loadBook(): Promise<Book | null> {
  if (!book) {
    book = import('./cosmeticParticles.json').then(
      (m) => m.default as unknown as Book,
      () => {
        book = null
        return null
      },
    )
  }
  return book
}

export function pickParticles(source: Book | null, model: string | undefined): unknown {
  if (!source || !model) return null
  const key = particleKey(model)
  return Object.prototype.hasOwnProperty.call(source, key) ? source[key] : null
}

export async function particlesOf(model: string | undefined, animations?: unknown): Promise<unknown> {
  const served = servedParticles(animations)
  if (served) return served
  if (!model) return null
  return pickParticles(await loadBook(), model)
}
