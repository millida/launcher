/** Гладят по голове: курсор без нажатия ходит туда-сюда над ней. Один проход мимо — ещё не ласка. */
const FLIP_PX = 9
const FLIPS = 3
const WITHIN_S = 1.5

export class Stroke {
  private x = 0
  private far = 0
  private dir = 0
  private flips: number[] = []
  private clock = 0

  /** `near` — курсор над головой. Ответ — гладят сейчас. */
  step(dt: number, x: number, near: boolean): boolean {
    this.clock += dt
    if (!near) {
      this.flips = []
      this.dir = 0
      this.far = this.x = x
      return false
    }
    const go = Math.sign(x - this.x)
    if (go && go !== this.dir && Math.abs(x - this.far) > FLIP_PX) {
      if (this.dir) this.flips.push(this.clock)
      this.dir = go
      this.far = x
    } else if (go === this.dir) this.far = x
    this.x = x
    this.flips = this.flips.filter((t) => this.clock - t < WITHIN_S)
    return this.flips.length >= FLIPS
  }
}
