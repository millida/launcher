import type { Film } from './film'
import type { Pack, Seg } from './pack'
import type { Mark } from './spark'

/** The still of the end gives way to the live one this slowly: they are not the same frame. */
const MELT_MS = 320

/**
 * The film as the opening sees it. The chest stands on the screen from the first moment: its picture is here long before the film, and
 * the blows are drawn over it by code. The film takes the place of the picture as soon as its first loop has come. It has not come by
 * the last blow — the picture of the end does (`settle`): the chest is opened to the prize in any case, on any line.
 */
export class Cover implements Film {
  readonly canvas = document.createElement('div')
  private readonly end = new Image()
  private readonly front = new Image()
  /** What stands under the picture; null — it has not come. */
  film: Film | null = null
  /** The film is what is seen. */
  private on = false
  private late = false
  private seg: Seg
  private from = 0
  private n = 0
  /** `front` — the first frame of the trembling, `spare` — if it is not there, of the entrance. */
  constructor(private readonly p: Pack, front: string, spare: string, end: string, at?: Mark) {
    this.seg = p.segs.find((s) => s.name === 'wait0')!
    for (const [i, src] of [[this.end, end], [this.front, front]] as const) (i.src = src), (i.alt = ''), (i.style.cssText = 'position:absolute;inset:0;width:100%;height:100%')
    this.front.onerror = () => ((this.front.onerror = null), (this.front.src = spare))
    this.end.style.opacity = '0'
    this.canvas.append(this.end, this.front)
    if (at) this.cutOut(at, front)
  }
  private body: HTMLElement | null = null
  /** The chest of the picture by itself, over the same picture: its edges melt, so when it moves a little nothing shows behind it. */
  private cutOut(at: Mark, src: string) {
    const w = at.w * 1.34, h = at.h * 1.3, x = at.x - w / 2, y = at.y - h * 0.56, b = (this.body = document.createElement('div'))
    const soft = (to: string) => `linear-gradient(to ${to},transparent,#000 11%,#000 89%,transparent)`
    b.style.cssText = `position:absolute;left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%;background:url(${src}) ${(x / (1 - w)) * 100}% ${(y / (1 - h)) * 100}%/${100 / w}% ${100 / h}%;transform-origin:50% 88%;-webkit-mask:${soft('right')},${soft('bottom')};-webkit-mask-composite:source-in;mask:${soft('right')},${soft('bottom')};mask-composite:intersect`
    this.canvas.append(b)
  }
  private side = 1
  /** While only the picture is here, the chest in it moves by itself. */
  knock() {
    if (this.on || !this.body) return
    const r = (this.side = -this.side) * 1.6
    this.body.animate?.([{ transform: 'none' }, { transform: `translateY(-2.5%) rotate(${r}deg) scale(1.035,1.05)`, offset: 0.35 }, { transform: `rotate(${-r * 0.4}deg) scale(1.02,.985)`, offset: 0.7 }, { transform: 'none' }], { duration: 230, easing: 'ease-out' })
  }
  /** The chest can be shown: its picture is decoded. */
  ready(): Promise<void> {
    return this.front.decode()
  }
  /** The film has come: from the next frame it is seen, if it has what is being shown. */
  give(film: Film) {
    this.film = film
    film.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;opacity:0'
    this.canvas.append(film.canvas)
  }
  /** Nobody waits for the film any longer. */
  settle() {
    this.late = true
  }
  /** Everything stays as it is on the screen. */
  stop() {
    if (this.on) this.film!.stop?.()
    this.held = true
  }
  private held = false
  get live() {
    return this.on ? this.film!.live : this.front.complete
  }
  get drawn() {
    return this.on ? this.film!.drawn : this.n
  }
  get heavy() {
    return !!this.film?.heavy
  }
  get lost() {
    return !!this.film?.lost
  }
  /** Without the film — only the end, and only when it is not waited for. */
  has(name: string) {
    return !!this.film?.has(name) || (this.late && (name === 'boom' || name === 'rest'))
  }
  prime(name: string) {
    // Its first loop is decoded and waits for its turn: another segment would push it out.
    if (this.on && this.film!.has(name)) this.film!.prime(name)
  }
  cut(name: string, now: number, skip = 0) {
    this.seg = this.p.segs.find((s) => s.name === name)!
    this.from = now - (skip * 1000) / this.p.fps
    if (this.film?.has(name)) this.film.cut(name, now, skip), this.show(true)
    else this.show(false)
  }
  /** The film is seen from its first picture on, not before. */
  private seen = false
  private show(film: boolean, ms = 0) {
    this.on = film
    if (this.film) {
      const s = this.film.canvas.style
      s.transition = ms ? `opacity ${ms}ms linear` : ''
      if (!film) (s.opacity = '0'), (this.seen = false)
    }
    // Under the film the pictures stay as they are: they are seen again only if it breaks.
    if (film) return
    const over = this.p.segs.indexOf(this.seg) >= this.p.segs.findIndex((s) => s.name === 'boom')
    this.end.style.opacity = over ? '1' : '0'
    this.front.style.opacity = over ? '0' : '1'
    if (this.body) this.body.style.display = over ? 'none' : ''
  }
  tick(now: number, real?: number, judge?: boolean) {
    if (this.on)
      try {
        const at = this.film!.tick(now, real, judge)
        ;(this.seg = at.seg), (this.from = now - at.t * 1000)
        if (!this.seen && this.film!.live) (this.seen = true), (this.film!.canvas.style.opacity = '1')
        return at
      } catch {
        // The decoder gave up in the middle: the picture goes on from the same place.
        this.drop()
      }
    this.n++
    const len = (s: Seg) => (s.count * 1000) / this.p.fps
    while (!this.seg.loop && now - this.from >= len(this.seg)) (this.from += len(this.seg)), (this.seg = this.p.segs[this.p.segs.indexOf(this.seg) + 1]!)
    // A loop is where the two may change places: nothing moves there but the light.
    if (this.seg.loop && this.film && !this.held && !this.film.lost && this.film.has(this.seg.name)) {
      this.film.cut(this.seg.name, now)
      this.from = now
      this.show(true, this.seg.name === 'rest' ? MELT_MS : 0)
      return { seg: this.seg, t: 0 }
    }
    const t = (now - this.from) / 1000
    return { seg: this.seg, t: this.seg.loop ? t % (this.seg.count / this.p.fps) : t }
  }
  /** The film stands or has failed: the pictures instead of it. */
  drop() {
    const was = this.film
    this.show(false)
    this.film = null
    this.late = true
    was?.canvas.remove()
    was?.dispose()
  }
  dispose() {
    this.film?.dispose()
    this.film = null
    this.on = false
  }
}
