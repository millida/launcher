import type { Object3D } from 'three'

/** An effect comes and goes softly: a ring of fire that pops in at full size reads as a glitch. Seconds. */
export const FADE_IN = 0.5
export const FADE_OUT = 0.45
/** A stage that stopped drawing never finishes the fade by itself: the object is let go after this long, ms. */
const LET_GO_MS = 900

/** Smooth 0..1. */
export const ease = (t: number): number => {
  const k = Math.min(1, Math.max(0, t))
  return k * k * (3 - 2 * k)
}

/**
 * How strongly an object is seen now. `level` is read every frame; `leave` starts the way out, and `gone` is called
 * once at its end (or by the timer when nobody draws any more).
 */
export class Fade {
  private readonly born: number
  private left = -1
  private gone: (() => void) | null = null

  constructor(private readonly now: () => number = () => performance.now()) {
    this.born = now()
  }

  get leaving(): boolean {
    return this.left >= 0
  }

  level(): number {
    const now = this.now()
    const shown = ease((now - this.born) / 1000 / FADE_IN)
    if (this.left < 0) return shown
    const k = (now - this.left) / 1000 / FADE_OUT
    if (k >= 1) this.finish()
    return Math.min(shown, 1 - ease(k))
  }

  leave(gone: () => void): void {
    if (this.leaving) return
    this.left = this.now()
    this.gone = gone
    setTimeout(() => this.finish(), LET_GO_MS)
  }

  private finish(): void {
    const gone = this.gone
    this.gone = null
    gone?.()
  }
}

type Leaver = (gone: () => void) => void

/** The engine asks this when a worn object is taken off: an object that knows how to leave stays until it has faded. */
export const leaverOf = (object: Object3D): Leaver | null => {
  const leave = object.userData['leave'] as unknown
  return typeof leave === 'function' ? (leave as Leaver) : null
}

export const setLeaver = (object: Object3D, leave: Leaver): void => {
  object.userData['leave'] = leave
}
