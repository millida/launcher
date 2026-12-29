import { Beat } from './beat'
import type { Film } from './film'
import type { Live } from './live'
import type { Pack } from './pack'
import { Card, FAR, type Show } from './card'
import type { Prize, Thing } from './prize'
import { Flash, rgb, Spark, type Light, type Mark, type Place, type Rgb } from './spark'
import { climb, holdOf, HUSH_S, jumpsOf, kick, quickOf, stopsHalfway, Taps, FALSE_STOP_S, TOP_LEVEL, turned } from './taps'

/**
 * The chest under the hand (the owner, 25.12.2026: «as in Brawl Stars»): blows, the light that climbs step by step, the hush, the way
 * the film opens this very chest (`charge`: a rocket, a dragon, a lid), the burst, the thing that comes out of the dark into its colour
 * and gets its name in the same frame. The film was shot for two hits; here it is the ground everything plays on: it trembles while the
 * hand works, stands in the hush and stops behind the prize.
 */
export interface Blows {
  /** How many. */
  of: number
  /** Colours of the levels, from grey up. */
  tones?: readonly string[]
  /** Level of what fell out, 0…6. Asked once it is known. */
  rank(): number
  /** A film where the hero plays: the thing goes on the back and unfolds in the flight. false — the film lands at once. */
  flies?(): boolean
  /** Coins alone, so many: they ring. */
  coins?(): number
  /** The thing by itself, for the shadow. null — there is no model: its picture does. */
  thing(): Promise<Thing | null>
  /** One of a row: a cheap thing passes in a second and a half and does not fly to the hero; it stands in colour until the next one. */
  brief?: boolean
  /** The chest is opened by the way of its film: a single one, not the second in a row. */
  way?: boolean
  /** Where the words under the prize begin, CSS pixels from the top. Not here yet — undefined. */
  floor?(): number | undefined
  /** Nothing comes after this prize in the same scene: the film may go. Not given — so it is. */
  stays?(): boolean
  /** Weak machine: ready pictures instead of live light and particles. Blows answer the same. */
  weak?: boolean
  /** The hand has not come yet — true; the first press of it — false. */
  onAsk?(on: boolean): void
  /** The thing is in front, its name is told: time for the buttons. */
  onWorn?(): void
}
export const TONES = ['#8b949e', '#5bcb3f', '#2f8cff', '#a447ff', '#ffb020', '#ff3b3b', '#ffd36a']

/** Where the chest stands while it trembles, by the film; the splinters are of its colours. `later` — after the first recorded hit. */
interface Place3 {
  at: Mark
  later?: Mark
  /** Where it bursts after its own way; not given — the middle of the frame. */
  out?: Mark
  /** The camera of a recorded hit swings here, and the chest is not in its place then: the cracks wait for it to come back. */
  sways?: boolean
  chips: readonly string[]
}
const CHESTS: Record<string, Place3> = {
  newyear: { at: { x: 0.487, y: 0.582, w: 0.165, h: 0.285 }, out: { x: 0.49, y: 0.5, w: 0.165, h: 0.285 }, chips: ['#c8102e', '#f4f1ea', '#f4f1ea', '#e8b23a'] },
  capes: { at: { x: 0.5, y: 0.66, w: 0.25, h: 0.34 }, chips: ['#b3141f', '#e7b23c', '#6b1015'] },
  effects: { at: { x: 0.495, y: 0.55, w: 0.2, h: 0.4 }, chips: ['#8a4be0', '#d9d4e6', '#41355c'] },
  emotes: { at: { x: 0.49, y: 0.64, w: 0.27, h: 0.42 }, chips: ['#ff3fd0', '#5a1a78', '#ffffff'] },
  end: { sways: true, at: { x: 0.49, y: 0.69, w: 0.14, h: 0.24 }, chips: ['#7a2430', '#1c1022', '#d8a8ff'] },
  hats: { at: { x: 0.49, y: 0.64, w: 0.27, h: 0.42 }, chips: ['#1fbf63', '#10261a', '#f2f2f2'] },
  pets: { at: { x: 0.49, y: 0.61, w: 0.26, h: 0.46 }, later: { x: 0.475, y: 0.5, w: 0.45, h: 0.82 }, chips: ['#7a4a22', '#b0733a', '#c8231f'] },
  portal: { at: { x: 0.5, y: 0.5, w: 0.33, h: 0.66 }, chips: ['#1a0f2b', '#7b35d6', '#ff8a2a'] },
  shards: { at: { x: 0.49, y: 0.64, w: 0.28, h: 0.5 }, chips: ['#54e3d2', '#2a7fd8', '#e9fffb'] },
  starter: { at: { x: 0.49, y: 0.6, w: 0.28, h: 0.45 }, chips: ['#8a5a2e', '#c18b4c', '#4a2f18'] },
  wither: { at: { x: 0.5, y: 0.585, w: 0.13, h: 0.22 }, chips: ['#2a2530', '#8b7f9c', '#b45cff'] },
  wings: { sways: true, at: { x: 0.5, y: 0.66, w: 0.16, h: 0.26 }, chips: ['#f3ead8', '#e7b23c', '#b98a4a'] },
}
/** The film where the hero plays himself: he hangs in the air on the left, the chest falls beside him. */
const FLIGHT = { at: { x: 0.635, y: 0.41, w: 0.23, h: 0.26 }, chips: ['#ab792d', '#8f691d', '#332e25', '#c9c9c9'] } as Place3
const ANY = { at: { x: 0.495, y: 0.61, w: 0.26, h: 0.4 }, chips: ['#8a5a2e', '#c18b4c', '#4a2f18'] } as Place3
const placeOf = (p: Pack): Place3 => (p.track.body ? FLIGHT : (CHESTS[p.id.split('.')[0]!] ?? ANY))
/** Where the chest stands before the first blow. */
export const markOf = (p: Pack): Mark => placeOf(p).at
const MIDDLE: Mark = { x: 0.5, y: 0.5, w: 0.17, h: 0.29 }

/** What the player gives: the film and everything that hangs on it. */
export interface Ground {
  p: Pack
  film: Film
  /** Under the hero, over the film. */
  layer: HTMLElement
  box: HTMLElement
  audio: AudioContext | null
  volume: number
  picture(): string | undefined
  live(): Live | null
  /** The thing by itself, its shaders built; null — there will be none. */
  prize: Promise<Prize | null>
  /** Known what fell out. */
  sure(): boolean
  /** The recording to this segment, now; `skip` — without so many of its first frames. */
  go(name: string, skip?: number): void
  /** The recorded track fades. */
  mute(ms: number): void
  fall(why: Error): void
  /** The film behind the prize goes dark, 0…1. */
  shade(k: number): void
  named(): void
}

/** A recorded hit begins with the chest seen through a lens: at a real blow it looked like another chest in a ball (HQ, 26.12.2026). */
const LENS = 6
/** The picture stands for this moment of a blow: the hand feels the weight. */
const STOP_S = 0.045
/** So close the camera comes by the last blow. */
const NEAR = 0.18
/** The film has not come by the last blow: this long the chest still strains, then it opens without it. */
const STRAIN_S = 2.2
/** The thing comes out of the dark: so much of it is seen at first, and the light comes up all the way. */
const DARK = 0.28
/** After the way of the film the wait is shorter: he has already waited. */
const AFTER = 0.72
/** The film stands almost still behind a cheap one of a row. */
const SLOW = 0.2
/** The burst is on the screen this long before the shadow rises. */
const GLORY_S = 0.42
/** One of a row, seconds. */
const BRIEF = { auto: 0.2, hush: 0.1, glory: 0.24, hold: 0.4, colour: 0.45 } as const
/** From the middle of the light to the front of the screen. */
const TURN_S = 0.6
/** The buttons come this long after the name. */
const BUTTONS_S = 0.45
/** Radians a second: the thing turns by itself, a round in nine seconds. */
const SPIN = 0.7
/**
 * The prize is one thing, large, without a hero (the owner, 26.12.2026: «just full, without the character, only the item»): the world
 * behind it slows down and stands, one thing moves on the screen, and all of the card is its own.
 */
const STILL_S = 0.7
const FRONT = { floor: 0.7, air: 0.045, w: 0.62, most: 1.25 } as const
/** The world behind the prize goes so dark: the thing is what is looked at. */
const SHADE = 0.52
/** An emote is played by a figure: so long it is watched, and this many frames a second it has to give. */
const WEIGH_S = 0.7
const LEAST_FPS = 50
/** Nobody waits longer than this for a thing that does not come: its picture does. */
const LATE_S = 1.2
/** The thing in the light, a share of the window's height; in a narrow window its width decides. */
const SIZE = 0.46

const mix = (a: number, b: number, k: number) => a + (b - a) * Math.max(0, Math.min(1, k))
const ease = (k: number) => 1 - (1 - Math.max(0, Math.min(1, k))) ** 3

type Step = 'blows' | 'hush' | 'way' | 'burst' | 'shadow' | 'colour' | 'done'

export class Act {
  /** The clock of the film runs so many times faster than ours. */
  speed = 1
  step: Step = 'blows'
  /** What the body of the picture does this frame, and where it is squeezed from. */
  body = { sx: 1, sy: 1, up: 0, push: 0, roll: 0, x: 0.5, y: 0.72 }
  /** How close the camera stands. */
  get near() {
    const k = this.taps.n / this.taps.of
    return this.step === 'blows' || this.step === 'hush' ? 1.075 + NEAR * k * k : 1.012
  }
  private readonly taps: Taps
  private readonly light: Light
  private readonly beat: Beat | null
  private readonly chances: number[]
  private readonly tones: readonly string[]
  private readonly chest
  private level = 0
  private at = 0
  private hitAt = -9
  private hitK = 0
  private side = 1
  private readonly done = new Set<string>()
  private asked = false
  private show: Show | null = null
  /** Not here yet — undefined. */
  private prize: Prize | null | undefined
  private knownAt = 0
  /** Of the thing: where it is now. */
  private pose = { x: 0.5, y: 0.6, size: 0, turn: 0 }
  private from = { ...this.pose }
  private rings: number[] = []
  private readonly wide: boolean
  private readonly size: number
  /** What the film ends the blows with: the burst, or its own way to it. */
  private get last(): string {
    if (this.g.p.track.body) return this.has('charge') && (!this.g.sure() || (this.o.flies?.() ?? true)) ? 'charge' : 'boom'
    return this.o.way && this.has('charge') && this.g.film.has('charge') ? 'charge' : 'boom'
  }
  private pads = false
  private held = false
  /** `land` — the chest is still in the air and touches the ground in so many ms. */
  constructor(private readonly g: Ground, private readonly o: Blows, now: number, land = 0) {
    this.tones = o.tones ?? TONES
    this.chest = placeOf(g.p)
    this.taps = new Taps(o.of, now / 1000, o.brief ? BRIEF.auto : 0)
    this.chances = jumpsOf(o.of)
    this.at = now
    const chips = this.chest.chips.map(rgb) as Rgb[]
    let light: Light
    try {
      light = o.weak ? new Flash(this.tones) : Spark.take(this.tones, chips)
    } catch {
      light = new Flash(this.tones)
    }
    this.light = light
    g.layer.append(light.canvas)
    this.beat = g.audio ? new Beat(g.audio, g.volume) : null
    this.wide = g.box.clientWidth >= g.box.clientHeight
    this.size = Math.min(SIZE, (0.68 * g.box.clientWidth) / Math.max(1, g.box.clientHeight))
    this.landAt = now + land
    this.ask(true)
    try {
      this.pads = typeof navigator.getGamepads === 'function'
    } catch {}
    void g.prize.then((p) => (this.off || this.step === 'done' ? p?.dispose() : (this.prize = p)))
  }
  /** Nobody has touched it yet: it knocks from inside, twice in a row, with a light in its seams. It never stands like a picture. */
  private stir(now: number) {
    if (this.taps.n || this.landAt !== Infinity || now < this.stirAt) return
    this.stirAt = now + (this.stirs++ % 2 ? 620 : 190)
    this.hitAt = now / 1000
    this.hitK = 0.34
    this.side = -this.side
    this.light.stir()
    this.beat?.stir()
    this.g.film.knock?.()
  }
  private stirAt = 0
  private stirs = 0
  private landAt: number
  private land(now: number) {
    this.landAt = Infinity
    // The first blow has come before it: that is heard instead.
    if (this.taps.n) return
    this.beat?.land()
    this.hitAt = now / 1000
    this.hitK = 0.9
  }
  private ask(on: boolean) {
    if (this.asked !== on) (this.asked = on), this.o.onAsk?.(on)
  }
  private off = false
  private get goal() {
    return this.g.sure() ? Math.max(0, Math.min(TOP_LEVEL, this.o.rank())) : 0
  }
  /** A hand, a key, a pad. Before the burst it is a blow, at the shadow — «show me». */
  press(now: number) {
    this.ask(false)
    if (this.step === 'shadow') return this.colour(now)
    if (this.step !== 'blows') return
    this.taps.press(now / 1000)
    if (!this.strike(now) && this.taps.n === this.taps.of - 1 && !this.ready(now)) this.nudge(now)
  }
  /** Everything for the burst is here: the answer, the piece of the film, the thing — or it has had its time. */
  private ready(now: number): boolean {
    if (!this.g.sure()) return false
    this.knownAt ||= now
    if (!this.g.film.has(this.last)) return this.strain(now), false
    return !!this.o.coins?.() || this.prize !== undefined || now - this.knownAt > LATE_S * 1000
  }
  /** One blow is left and the film is not here: a little more, then the end opens without it. */
  private strain(now: number) {
    if (this.taps.n < this.taps.of - 1) return
    this.strainAt ||= now
    if (this.g.film.lost || now - this.strainAt > STRAIN_S * 1000) this.g.film.settle?.()
  }
  private strainAt = 0
  /** The last blow waits, the hand does not: every press is still felt. */
  private nudge(now: number) {
    this.hitAt = now / 1000
    this.hitK = 0.55
    this.side = -this.side
    this.beat?.blow(this.taps.n, 0.7)
    this.light.blow((this.taps.n + 0.5) / this.taps.of, this.level)
  }
  private strike(now: number): boolean {
    if (!this.taps.due(now / 1000, this.ready(now))) return false
    const { n, of } = this.taps, k = n / of
    this.hitAt = now / 1000
    this.hitK = 0.5 + k * 0.5
    this.side = -this.side
    this.beat?.blow(n, k)
    this.light.blow(k, this.level)
    this.g.film.knock?.()
    this.shake(8 + Math.round(k * 14))
    const i = this.chances.indexOf(n)
    if (i >= 0) {
      const up = climb(this.level, this.goal, this.chances.length - i)
      if (up) {
        this.level += up
        this.light.jump(this.level)
        this.beat?.jump(this.level)
        this.hitK = 1.25
        this.shake(36)
      } else {
        this.light.miss(this.level)
        this.beat?.miss()
      }
    }
    const seg = k >= 0.6 ? 'hit2' : k >= 0.35 ? 'hit1' : ''
    if (seg && !this.done.has(seg) && this.has(seg) && this.g.film.has(seg)) this.done.add(seg), this.g.go(seg, LENS)
    if (this.taps.over) this.hush(now)
    return true
  }
  private has(name: string) {
    return this.g.p.segs.some((s) => s.name === name)
  }
  private shake(ms: number) {
    try {
      navigator.vibrate?.(ms)
    } catch {}
  }
  private to(step: Step, now: number) {
    this.step = step
    this.at = now
  }
  /** The next piece of the film is decoded before it is asked for. */
  private prime() {
    const k = (this.taps.n + 1) / this.taps.of
    const next = !this.done.has('hit1') && k < 0.6 && this.has('hit1') ? 'hit1' : !this.done.has('hit2') && k < 0.85 && this.has('hit2') ? 'hit2' : this.last
    if (this.g.film.has(next)) this.g.film.prime(next)
  }
  private hush(now: number) {
    this.to('hush', now)
    this.ask(false)
    this.speed = 0
    this.g.mute(8)
    this.beat?.silence()
    this.light.suck()
    const live = this.g.live()
    if (live) live.full = true
    this.calm.forEach((f) => f())
    this.calm = []
  }
  private calm: (() => void)[] = []
  /** Heavy work, a piece at a time: before the first blow, in a gap between two of them, or in the hush. A weak machine — only there. */
  quiet(): Promise<void> {
    return this.step === 'blows' ? new Promise((ok) => this.calm.push(ok)) : Promise.resolve()
  }
  /** Before the film is asked for its frame. */
  before(now: number, dt: number) {
    if (this.step === 'blows') {
      if (now >= this.landAt) this.land(now)
      this.stir(now)
      const since = now / 1000 - this.hitAt
      if (this.calm.length && !this.o.weak && this.taps.free && (this.taps.n ? since > 0.2 : now - this.at > 60)) this.calm.shift()!()
      this.speed = this.taps.n && since < STOP_S ? 0 : 1
      if (!this.asked && !this.o.brief && this.taps.idle(now / 1000)) this.ask(true)
      this.pad(now)
      if (this.step === 'blows') this.strike(now)
      if (this.step === 'blows') this.prime()
      if (this.g.sure()) this.knownAt ||= now
    }
    const s = (now - this.at) / 1000
    // A frame for the picture of the hush itself, and then the heavy one.
    if (this.step === 'hush' && s > 0.03 && !this.tried) (this.tried = true), this.g.live()?.rehearse(this.prize ?? null)
    if (this.step === 'hush' && s >= (this.o.brief ? BRIEF.hush : HUSH_S)) {
      if (this.g.film.has(this.last)) this.open(now)
      else if (s > LATE_S) this.g.film.settle ? this.g.film.settle() : this.g.fall(new Error('взрыв ещё в пути'))
    }
    if (this.step === 'burst' && s >= (this.quick ? BRIEF.glory : GLORY_S)) this.rise(now)
    this.act(now, dt)
    const b = kick(now / 1000 - this.hitAt, this.hitK), at = this.mark()
    // The chest trembles harder and harder by itself: it wants out.
    const k = this.step === 'blows' ? this.taps.n / this.taps.of : this.step === 'hush' ? 1.2 : 0, t = now / 1000
    this.body = { ...b, up: b.up + Math.sin(t * 71) * 0.0011 * k, roll: b.roll * 0.45 * this.side + Math.sin(t * 57) * 0.05 * k, x: at.x, y: at.y + at.h * 0.5 }
    this.light.draw(now)
  }
  private mark(): Mark {
    if (this.flown) return this.chest.out ?? MIDDLE
    return this.done.has('hit1') && this.chest.later ? this.chest.later : this.chest.at
  }
  fit(p: Place) {
    this.light.fit(p, this.mark())
  }
  private pad(now: number) {
    if (!this.pads) return
    let down = false
    for (const p of navigator.getGamepads()) if (p) for (let i = 0; i < 4; i++) down ||= !!p.buttons[i]?.pressed
    if (down && !this.held) this.press(now)
    this.held = down
  }
  /** The chest gives in: the film opens it in its own way, or it bursts at once. */
  private open(now: number) {
    const last = this.last
    this.level = this.goal
    this.speed = 1
    // The film has its own way to the prize, with its own silence: we only step aside. The motif waits for the name.
    if (this.g.p.track.body) return this.to('burst', now), this.g.go(last), this.leave()
    if (last !== 'charge') return this.g.go(last), this.burst(now)
    this.to('way', now)
    this.light.leave(this.level)
    this.hitAt = now / 1000
    this.hitK = 1
    this.shake(40)
    this.g.go(last, LENS)
  }
  private tried = false
  private flown = false
  /** The film has come to this segment by itself. */
  seen(name: string, now: number) {
    this.light.steady(!this.chest.sways || !/^hit/.test(name))
    if (this.step === 'way' && name === 'boom') (this.flown = true), this.burst(now)
  }
  private burst(now: number) {
    this.to('burst', now)
    this.light.burst(this.level, this.flown ? 0.55 : 0.9)
    this.beat?.burst(this.level)
    this.hitAt = now / 1000
    this.hitK = 0.9
    this.shake(60)
  }
  private rise(now: number) {
    const live = this.g.live()
    if (this.prize && live) (live.prize = this.prize), (this.show = this.prize), (this.shown = true)
    else this.flat()
    this.show?.lit(DARK)
    this.to('shadow', now)
    const s = this.hold, turns = Math.max(1, Math.round(s * 0.95)), stop = stopsHalfway(this.level) && !this.quick ? ([(s - FALSE_STOP_S) / 2, (s + FALSE_STOP_S) / 2] as const) : null
    this.turns = turns
    // Moments when the shadow has made one more turn.
    this.rings = Array.from({ length: turns }, (_, i) => {
      const want = (i + 1) / turns
      let t = 0
      while (t < s && turned(t, this.level, s) < want - 0.01) t += 0.02
      return t
    }).filter((t) => t < s - 0.12)
    this.light.beam(1, this.level, 0.5, 0.5)
    this.g.mute(420)
    this.beat?.hold(s, this.rings, stop)
  }
  /** The picture of the thing instead of its model. */
  private flat() {
    const src = this.g.picture()
    if (!src) return
    const c = new Card(src, this.g.box)
    this.g.layer.append(c.el)
    this.show = c
  }
  /** A figure that plays its emote is the heaviest of the things: this machine does not keep up with it — its picture takes the place. */
  private weigh(s: number, dt: number) {
    if (!this.prize?.figure || this.judged) return
    this.frames++
    this.spent += dt
    if (s < WEIGH_S) return
    this.judged = true
    const live = this.g.live()
    if (this.frames / this.spent >= LEAST_FPS || !this.g.picture() || !live) return
    live.prize = null
    this.prize.dispose()
    this.prize = null
    this.flat()
  }
  private judged = false
  private frames = 0
  private spent = 0
  /** A cheap thing in a row. */
  private get quick() {
    return !!this.o.brief && quickOf(this.level)
  }
  private get hold() {
    return this.quick ? BRIEF.hold : holdOf(this.level) * (this.flown ? AFTER : 1)
  }
  private turns = 1
  private shown = false
  /** The thing is in its colour, and in the same frame it has its name. */
  private colour(now: number) {
    if (this.step !== 'shadow') return
    const live = this.g.live(), coins = this.o.coins?.()
    this.from = { ...this.pose }
    this.to('colour', now)
    this.show?.lit(1)
    if (live) live.shine = 1
    if (!this.quick) this.g.shade(SHADE)
    this.light.jump(this.level)
    this.light.beam(this.quick ? 0.55 : 0.4, this.level, this.pose.x, this.pose.y)
    if (coins) this.beat?.coins(coins)
    this.beat?.motif(this.level)
    this.shake(28)
    this.g.named()
  }
  private act(now: number, dt: number) {
    const s = (now - this.at) / 1000, p = this.pose, stage = this.g.live()
    if (stage?.shine) stage.shine = Math.max(0, stage.shine - dt * 4.5)
    if (this.step === 'shadow') {
      const all = this.hold, k = turned(s, this.level, all)
      if (this.quick) this.speed = mix(1, SLOW, s / 0.35)
      // Out of the dark into the light: first an outline, by the end of the turn almost all of it.
      const up = Math.min(1, s / all)
      this.show?.lit(DARK + (0.8 - DARK) * up * up * (3 - 2 * up))
      p.x = 0.5
      p.y = mix(0.62, 0.46, ease(s / (all * 0.8)))
      p.size = this.size * mix(0.04, 1, ease(s / 0.6)) * (1 + Math.sin(now / 90) * 0.006)
      p.turn = -Math.PI * (1 + 2 * this.turns * (1 - k))
      this.weigh(s, dt)
      // No line, no thing and no picture of it: nobody looks at an empty light, the name comes at once.
      if (s >= all || !this.show || this.show.gone) this.colour(now)
    } else if (this.step === 'colour' || (this.step === 'done' && this.show)) {
      const t = this.step === 'colour' ? s : s + this.shownFor, k = ease(t / TURN_S), near = Math.round(this.from.turn / (Math.PI * 2)) * Math.PI * 2
      if (this.quick) {
        p.turn = mix(this.from.turn, near, k)
        this.speed = SLOW
        if (s >= BRIEF.colour) this.finish()
      } else {
        // It comes to the front and stays there, turning by itself; the world behind it slows down and stands.
        p.x = 0.5
        this.measure(now, dt)
        p.y = mix(this.from.y, this.floor / 2 + 0.005, k)
        p.size = mix(this.from.size, this.front, k) * (1 + 0.1 * Math.exp(-t * 7) * Math.min(1, t * 12))
        const own = Math.max(0, t - 0.8)
        p.y += Math.sin(own * 1.3) * 0.007
        p.turn = mix(this.from.turn, near, k) + (!this.prize || this.prize.flat || this.prize.figure ? Math.sin(own * 0.8) * 0.75 : SPIN * (own - (1 - Math.exp(-own * 1.4)) / 1.4))
        this.speed = Math.max(0, 1 - ease(t / STILL_S))
        if (!this.stands && !this.o.brief && t > STILL_S + 0.25 && (this.o.stays?.() ?? true)) (this.stands = true), (this.light.canvas.style.visibility = 'hidden')
        if (this.step === 'colour' && s >= BUTTONS_S) (this.shownFor = s), this.to('done', now), this.finish()
      }
    }
    if (!this.show) return
    this.show.place(p.x, p.y, p.size, p.turn)
    this.show.tick(dt)
  }
  private shownFor = 0
  /** The free part of the screen over the words, a share of its height: asked now and then, and it goes there smoothly. */
  private floor: number = FRONT.floor
  private floorTo: number = FRONT.floor
  private floorAt = 0
  private measure(now: number, dt: number) {
    if (now > this.floorAt) {
      this.floorAt = now + 250
      const top = this.o.floor?.()
      if (top) this.floorTo = Math.max(0.35, Math.min(0.8, top / Math.max(1, this.g.box.clientHeight)))
    }
    this.floor += (this.floorTo - this.floor) * (1 - Math.exp(-dt * 12))
  }
  /** As large as the screen lets it: by its height, or by its width if it is wide. */
  private get front(): number {
    const { clientWidth: w, clientHeight: h } = this.g.box, room = this.prize?.room ?? { w: 0.9, h: 0.9 }, wide = (FRONT.w * (this.wide ? 1 : 1.3) * w) / Math.max(1, h)
    // Its near side is larger than its middle: as it turns, that side must not go over the edge.
    const fits = (free: number, side: number) => (free * FAR) / (side * FAR + (free * room.w) / 2)
    return Math.min(fits(this.floor - FRONT.air * 2, room.h), fits(wide, room.w), FRONT.most)
  }
  /** The world stands: the film may go. */
  get still() {
    return this.stands
  }
  private stands = false
  /** «Skip»: straight to the thing in its colour. */
  jump(now: number) {
    if (this.over || this.step === 'colour') return
    this.level = this.goal
    this.speed = 1
    this.ask(false)
    this.freeCalm()
    this.beat?.silence()
    this.light.rest()
    const live = this.g.live()
    if (live) live.full = true
    this.to('burst', now)
    this.light.burst(this.level, 0.5)
    this.rise(now)
    this.pose = { x: 0.5, y: 0.46, size: this.size, turn: 0 }
    this.colour(now)
  }
  /** Seconds of the burst the film has shown. */
  filmS = 0
  private told = false
  /** The buttons have been given. */
  get given() {
    return this.told
  }
  /** Time for the buttons, once. */
  finish() {
    if (this.told || this.off) return
    this.told = true
    if (this.g.p.track.body) this.beat?.motif(this.level)
    this.o.onWorn?.()
  }
  private clear() {
    const live = this.g.live()
    if (live) live.prize = null
    this.show?.dispose()
    this.show = null
    if (this.prize && live !== undefined && !this.shown) this.prize.dispose()
    this.prize = null
  }
  /** Straight to the end: «Skip», the line broke, the film has a way of its own. */
  private freeCalm() {
    this.calm.forEach((f) => f())
    this.calm = []
  }
  leave() {
    if (this.step === 'done') return
    this.step = 'done'
    this.freeCalm()
    this.speed = 1
    this.ask(false)
    this.beat?.silence()
    this.light.rest()
    this.clear()
  }
  get over() {
    return this.step === 'done'
  }
  dispose() {
    this.off = true
    this.calm.forEach((f) => f())
    this.clear()
    this.light.dispose()
    this.light.canvas.remove()
    this.beat?.dispose()
  }
}
