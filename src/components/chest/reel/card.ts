/** The eye that looks at the thing (prize.ts). Kept here: the player itself does without three. */
export const FOV = 24
/** From here a unit of the scene is the height of the window. */
export const FAR = 0.5 / Math.tan((FOV * Math.PI) / 360)
/** What fell out, over the film: the live thing (prize.ts) or its picture. The same levers. */
export interface Show {
  /** There is nothing to look at: it did not come over the line. */
  readonly gone?: boolean
  /** `x`, `y` — the middle, shares of the window; `size` — a share of its height; `turn` — away from the face, radians. */
  place(x: number, y: number, size: number, turn: number): void
  /** 0 — only its outline, 1 — in full colour. */
  lit(k: number): void
  tick(dt: number): void
  dispose(): void
}

/** The same on a weak machine: the picture of the thing blackened and turned by the compositor. */
export class Card implements Show {
  readonly el = document.createElement('img')
  gone = false
  constructor(src: string, private readonly box: HTMLElement) {
    // A picture larger than its place, drawn point by point, loses every other line: only a small one is of large points.
    this.el.onload = () => this.el.naturalHeight > box.clientHeight * 0.3 && (this.el.style.imageRendering = 'auto')
    this.el.onerror = () => ((this.gone = true), (this.el.style.visibility = 'hidden'))
    this.el.src = src
    this.el.decoding = 'async'
    this.el.style.cssText = 'position:absolute;left:0;top:0;height:46%;aspect-ratio:1;object-fit:contain;image-rendering:pixelated;will-change:transform;opacity:0;filter:brightness(0)'
  }
  place(x: number, y: number, size: number, turn: number) {
    const w = this.box.clientWidth, h = this.box.clientHeight, side = h * 0.46
    this.el.style.opacity = size > 0.01 ? '1' : '0'
    this.el.style.transform = `translate(${(x * w - side / 2).toFixed(1)}px,${(y * h - side / 2).toFixed(1)}px) perspective(900px) rotateY(${turn.toFixed(3)}rad) scale(${(size / 0.46).toFixed(3)})`
  }
  lit(k: number) {
    this.el.style.filter = k >= 1 ? 'none' : `brightness(${k.toFixed(2)})`
  }
  tick() {}
  dispose() {
    this.el.remove()
  }
}
