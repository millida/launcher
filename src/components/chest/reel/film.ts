import { net, type Bytes } from './bytes'
import { bytesOf, endOf, startOf, type Cut, type Pack, type Seg } from './pack'

/** Что умеет плёнка: пустить кусок сразу, держать следующий наготове, сказать, что сейчас на экране. */
export interface Film {
  readonly canvas: HTMLElement
  /** Раскадровка следующего удара — заранее. */
  prime(name: string): void
  /** `skip` — so many first frames of it are passed over: they are never seen, not even while the next ones are being decoded. */
  cut(name: string, now: number, skip?: number): void
  /** Кусок и всё до ближайшей петли уже здесь: удар можно принять. */
  has(name: string): boolean
  /** Остаток ролика уже не приедет. */
  readonly lost: boolean
  /** Возвращает кусок на экране и секунды от его начала. `now` — the clock of the film: it may run slow or stand; then `judge` is off. */
  tick(now: number, real?: number, judge?: boolean): { seg: Seg; t: number }
  /** Первый кадр уже на экране. */
  readonly live: boolean
  /** Pictures shown so far: standing still means the film stands. */
  readonly drawn: number
  /** The machine shows the film in jerks: the rest of the scene should ask less of it too. */
  readonly heavy?: boolean
  /** Nobody waits for the rest of it any longer: it shows the end with what it has. */
  settle?(): void
  /** The last picture stays, the decoder and what it holds go: nothing more will be asked of it. */
  stop?(): void
  /** The chest knocks from inside: the film shows it by itself, a picture has to be moved. */
  knock?(): void
  dispose(): void
}

/** Decoded frames kept ahead of the one on screen. */
const AHEAD = 9

/** A frame of the film is chosen this share of it early, away from the border between two frames. */
const LEAD = 0.25
/** So near the border, a share of a frame, the clock of the film is moved away from it, by STEER of a frame at a time. */
const EDGE = 0.2
const STEER = 0.02
/**
 * Which frame of the film a frame of the window shows. The clock of WebKit gives whole milliseconds and trembles by three of them,
 * and the film used to start exactly on the border of two frames: every sixth one was shown twice and the next one was lost, with
 * seven decoded ahead (29.12.2026, M5 Pro: 45 pictures a second out of 60, and the machine was taken for a weak one). `t0` moves by a
 * part of a frame at most, the sound does not notice it.
 */
export function frameAt(now: number, t0: number, fps: number): { want: number; t0: number } {
  const at = ((now - t0) * fps) / 1000 + LEAD, want = Math.floor(at), part = at - want
  return { want, t0: part < EDGE ? t0 - (STEER * 1000) / fps : part > 1 - EDGE ? t0 + (STEER * 1000) / fps : t0 }
}

/** Одна проводка декодера: куски идут цепочкой, петля возвращается на себя без шва. */
class Lane {
  private dec: VideoDecoder
  private frames: VideoFrame[] = []
  private chain: { seg: Seg; at: number }[] = []
  private feed = 0
  private put = 0
  private got = 0
  private shown = -1
  private closed = false
  t0 = -1
  private seenAt = -1
  /** Frames of the first segment that are not shown. */
  skip = 0
  bad = false
  constructor(private readonly p: Pack, readonly c: Cut, private readonly file: Bytes, first: Seg, private readonly next: (s: Seg) => Seg) {
    this.chain.push({ seg: first, at: 0 })
    this.dec = new VideoDecoder({
      output: (f) => {
        if (this.closed) return f.close()
        this.got++
        this.frames.push(f)
      },
      error: () => (this.bad = true),
    })
    this.dec.configure({ ...setup(c), hardwareAcceleration: hard.has(c) ? 'prefer-hardware' : 'no-preference', optimizeForLatency: false })
    this.pump()
  }
  get first() {
    return this.chain[0]!.seg
  }
  /** The segment on screen. */
  get now() {
    return this.chain[0]!.seg
  }
  /** Первый кадр раскодирован. */
  get warm() {
    return this.frames.length > 0
  }
  /** Сколько секунд картинка простояла, не успевая. Долгий провал — свёрнутая вкладка, не в счёт. */
  behind = 0
  /** The next frame has not come over the line yet: the machine has nothing to do with it. */
  hungry = false
  /** Frames of a segment that waits for its hit: some decoders give the first one only after several more came in. */
  private room = 8
  /** Наперёд держим немного: у видеокарты ограничен запас полотен, а кадр ролика весит до 12 МБ. */
  pump() {
    if (this.bad || this.closed) return
    const { fps } = this.p, c = this.c
    const room = this.t0 >= 0 ? AHEAD : this.warm ? this.room : (this.room = Math.min(AHEAD, this.room + 1))
    while (this.put - this.got + this.frames.length < room) {
      let link = this.chain[this.chain.length - 1]!
      if (this.feed >= link.seg.count) {
        link = { seg: this.next(link.seg), at: link.at + link.seg.count }
        this.chain.push(link)
        this.feed = 0
      }
      const i = link.seg.from + this.feed
      // Этот кадр ещё в пути: подождём, петля на экране тем временем идёт.
      this.hungry = this.file.have < c.off[i]! + c.len[i]!
      if (this.hungry) return void (this.bad = this.file.lost)
      this.feed++
      this.dec.decode(new EncodedVideoChunk({ type: this.feed === 1 ? 'key' : 'delta', timestamp: Math.round(((link.at + c.pts[i]! - link.seg.from) * 1e6) / fps), data: this.file.data.subarray(c.off[i]!, c.off[i]! + c.len[i]!) }))
      this.put++
    }
  }
  /** Кадр к этому мгновению; null — на экране уже он. */
  take(now: number): { frame: VideoFrame | null; seg: Seg; t: number } {
    const { fps } = this.p
    const n = (f: VideoFrame) => Math.round((f.timestamp * fps) / 1e6)
    while (this.shown < 0 && this.frames[0] && n(this.frames[0]) < this.skip) this.frames.shift()!.close()
    // Первый кадр ещё в декодере: часы куска стоят, иначе начало пролетело бы мимо.
    if (this.t0 < 0 || (this.shown < 0 && !this.frames.length)) this.t0 = now - (this.skip * 1000) / fps
    let { want, t0 } = frameAt(now, this.t0, fps)
    // The clock stands in the pause of a blow: there is nothing to steer.
    if (now !== this.seenAt) this.t0 = t0
    this.seenAt = now
    const last = this.frames[this.frames.length - 1], lag = (want - this.shown - 1) / fps
    // Не успеваем больше чем на десятую секунды — время ждёт картинку, а не наоборот.
    if ((!last || n(last) < want - 6) && this.shown >= 0) (this.behind += lag > 0.5 || this.hungry ? 0 : lag), (this.t0 = now - ((this.shown + 1) * 1000) / fps), (want = this.shown + 1)
    while (this.frames.length > 1 && n(this.frames[1]!) <= want) this.frames.shift()!.close()
    let frame: VideoFrame | null = null
    if (this.frames[0] && n(this.frames[0]) <= Math.max(want, 0)) (frame = this.frames.shift()!), (this.shown = n(frame))
    const at = Math.max(0, this.shown)
    while (this.chain.length > 1 && this.chain[1]!.at <= at) this.chain.shift()
    this.pump()
    return { frame, seg: this.chain[0]!.seg, t: (at - this.chain[0]!.at) / fps }
  }
  dispose() {
    this.closed = true
    this.frames.forEach((f) => f.close())
    this.frames = []
    if (this.dec.state !== 'closed') this.dec.close()
  }
}

/** Основной путь: декодер видеокарты и холст. Удар меняет проводку между двумя кадрами. */
export class Reel implements Film {
  readonly canvas = document.createElement('canvas')
  private readonly g: CanvasRenderingContext2D
  live = false
  drawn = 0
  private lane: Lane | null = null
  private spare: Lane | null = null
  private readonly pace = new Pace()
  /** `lighter` — a lighter film of the same scene from this segment on; asked once, when the machine falls behind. */
  constructor(private readonly p: Pack, private c: Cut, private file: Bytes, private readonly lighter?: (from: string) => Promise<{ cut: Cut; file: Bytes } | null>) {
    this.g = this.canvas.getContext('2d', { alpha: false, desynchronized: true })!
    this.size()
  }
  get heavy() {
    return this.pace.heavy
  }
  /** How the film went: pictures a second out of 60, its width, whether the machine was found too weak. null — too short to tell. */
  get went(): { fps: number; w: number; heavy: boolean } | null {
    const { n, ms } = this.pace.total
    return ms < 1000 ? null : { fps: Math.round((n * 1000) / ms), w: this.c.w, heavy: this.heavy }
  }
  /** The canvas is no larger than its place on the screen: the rest of the points would be drawn only to be thrown away. */
  private size() {
    const w = Math.min(this.c.w, HEAVY_W * (this.heavy ? 1 : 9), Math.ceil(shownW(this.c) / 64) * 64), h = Math.round((w * this.c.h) / this.c.w)
    if (this.canvas.width === w && this.canvas.height === h) return
    this.canvas.width = w
    this.canvas.height = h
  }
  /** Falling behind: fewer points at once, and a lighter film from the next hit on. */
  private ease() {
    tired()
    this.size()
    const now = this.p.segs.indexOf(this.lane!.now), from = this.p.segs.slice(now + 1).find((s) => !s.loop)
    if (this.c.w > LIGHT_W && from) void this.lighter?.(from.name).then((t) => (this.thin = t), () => {})
  }
  /** The lighter film on its way: taken for a segment that is already here in full. */
  private thin: { cut: Cut; file: Bytes } | null = null
  private turn(name: string) {
    const t = this.thin
    if (!t || t.file.have < endOf(this.p, t.cut, name) || startOf(this.p, t.cut, name) < t.file.from) return
    ;(this.c = t.cut), (this.file = t.file), (this.thin = null)
  }
  private seg(name: string) {
    return this.p.segs.find((s) => s.name === name)!
  }
  private readonly next = (s: Seg) => (s.loop ? s : (this.p.segs[this.p.segs.indexOf(s) + 1] ?? s))
  get lost() {
    return this.file.lost
  }
  /** Кусок здесь — или успеет доехать, пока играет: до ближайшей петли, с запасом в четверть скорости. */
  has(name: string) {
    let t = 0
    for (let i = this.p.segs.indexOf(this.seg(name)); i < this.p.segs.length; i++) {
      const s = this.p.segs[i]!, left = endOf(this.p, this.c, s.name) - this.file.have
      t += s.count / this.p.fps
      if (left > 0 && (this.file.lost || left > net.rate * 0.75 * t)) return false
      if (s.loop) break
    }
    return true
  }
  prime(name: string) {
    this.turn(name)
    if (this.spare?.first.name === name && this.spare.c === this.c) return this.spare.pump()
    this.spare?.dispose()
    this.spare = new Lane(this.p, this.c, this.file, this.seg(name), this.next)
  }
  cut(name: string, now: number, skip = 0) {
    // The lighter film may be on time for the hit itself, but a segment decoded in advance is worth more.
    if (this.spare?.first.name !== name) this.turn(name)
    const ready = this.spare?.first.name === name ? this.spare : new Lane(this.p, this.c, this.file, this.seg(name), this.next)
    if (ready !== this.spare) this.spare?.dispose()
    this.spare = null
    this.lane?.dispose()
    this.lane = ready
    ready.skip = skip
    ready.t0 = now - (skip * 1000) / this.p.fps
  }
  /** Этот ролик здесь играет: первый кадр куска уже есть. Ошибка — брать следующий. */
  async open(name: string) {
    this.prime(name)
    for (let i = 0; i < 60; i++) {
      const l = this.spare
      if (!l || l.bad) break
      if (l.warm) return
      l.pump()
      await new Promise((ok) => setTimeout(ok, 50))
    }
    throw new Error('не раскодировал ' + this.c.codec)
  }
  /** Секунд простоя за всё открытие: много — следующему сундуку хватит лёгкого ролика. */
  behind = 0
  private at: { seg: Seg; t: number } = { seg: null as never, t: 0 }
  tick(now: number, real = now, judge = true) {
    if (this.stopped) return this.stopped
    const was = this.lane!.behind
    const r = this.lane!.take(now)
    this.behind += this.lane!.behind - was
    if (r.frame) this.size(), this.g.drawImage(r.frame, 0, 0, this.canvas.width, this.canvas.height), r.frame.close(), (this.live = true), this.drawn++
    if (this.lane!.bad) throw new Error('декодер отказал')
    if (this.pace.see(real, !!r.frame, this.p.fps, judge && !this.lane!.hungry)) this.ease()
    return (this.at = { seg: r.seg, t: r.t })
  }
  private stopped: { seg: Seg; t: number } | null = null
  stop() {
    if (!this.lane || this.stopped) return
    this.stopped = this.at
    this.lane.dispose()
    this.spare?.dispose()
    this.lane = this.spare = null
  }
  dispose() {
    this.lane?.dispose()
    this.spare?.dispose()
    this.lane = this.spare = null
    this.canvas.width = this.canvas.height = 1
  }
}

/** Запасной путь: обычный проигрыватель того же файла, удар — перемотка. Чуть медленнее на стыках, зато играет везде. */
export class Tape implements Film {
  readonly canvas = document.createElement('video')
  get live() {
    return this.canvas.currentTime > 0
  }
  get drawn() {
    return this.canvas.currentTime * this.p.fps
  }
  private at: Seg
  /** Браузер не дал пустить: сам ролик цел, но на экране так и стоял бы первый кадр. */
  private refused = false
  constructor(private readonly p: Pack, src: string) {
    const v = this.canvas
    v.muted = v.playsInline = true
    v.preload = 'auto'
    v.src = src
    this.at = p.segs[0]!
  }
  ready() {
    const v = this.canvas
    return new Promise<void>((ok, no) => {
      v.oncanplaythrough = () => ok()
      v.onerror = () => no(new Error('ролик не играет'))
      v.load()
    })
  }
  prime() {}
  has() {
    return true
  }
  readonly lost = false
  cut(name: string, _now = 0, skip = 0) {
    this.at = this.p.segs.find((s) => s.name === name)!
    this.canvas.currentTime = (this.at.from + skip + 0.1) / this.p.fps
    this.run()
  }
  private run() {
    void this.canvas.play().catch((e: Error) => e.name === 'NotAllowedError' && (this.refused = true))
  }
  tick() {
    // Под героем пусть стоит: развязку уже видно.
    if (this.refused && this.at.name !== 'rest') throw new Error('проигрывателю не дали играть')
    // Доиграл до конца файла или окно сворачивали — сам он дальше не пойдёт.
    if (this.canvas.paused && !this.refused) this.run()
    const { fps, segs } = this.p
    const f = this.canvas.currentTime * fps
    if (this.at.loop && f >= this.at.from + this.at.count - 1.5) this.canvas.currentTime = (this.at.from + 0.1) / fps
    else if (!this.at.loop && f >= this.at.from + this.at.count) this.at = segs[segs.indexOf(this.at) + 1] ?? this.at
    return { seg: this.at, t: Math.max(0, f - this.at.from) / fps }
  }
  dispose() {
    const v = this.canvas
    v.oncanplaythrough = v.onerror = null
    v.pause()
    v.removeAttribute('src')
    v.load()
  }
}

/** A window of this length is judged as a whole: one late frame says nothing. */
const PACE_MS = 700
/** Fewer frames than this share of the film's own is seen as jerks: 45 of 60. */
const PACE_LEAST = 0.75
/** So many bad windows in a row: a single one is the hero being put together, or another program waking up. */
const PACE_BAD = 2
/** An even 30 frames is the saving mode of a laptop, not a weak card: a lighter film would change nothing there. */
const EVEN_FPS = 28
const EVEN_MS = 5
/** Does the film come out on this machine: counts the frames that reached the screen. */
export class Pace {
  heavy = false
  private from = -1
  private last = -1
  private n = 0
  private bad = 0
  private gaps: number[] = []
  /** Pictures that reached the screen and the time they had for it: how the film went on this machine, for the statistics. */
  readonly total = { n: 0, ms: 0 }
  /** Every frame of the window; true — the machine has just been found too weak, once. `fed` — the film has something to show. */
  see(now: number, shown: boolean, fps: number, fed = true): boolean {
    // A hidden window draws nothing and a slow line brings nothing: that is no weakness.
    if (!fed || this.from < 0 || now - this.last > 500) return (this.from = this.last = now), (this.n = this.bad = 0), (this.gaps = []), false
    this.gaps.push(now - this.last)
    this.total.ms += now - this.last
    this.last = now
    if (shown) this.n++, this.total.n++
    const ms = now - this.from
    if (this.heavy || ms < PACE_MS) return false
    const got = (this.n * 1000) / ms, mid = [...this.gaps].sort((a, b) => a - b)[this.gaps.length >> 1]!
    const even = got >= EVEN_FPS && this.n >= this.gaps.length * 0.9 && this.gaps.filter((g) => Math.abs(g - mid) > EVEN_MS).length <= this.gaps.length / 10
    this.bad = got < fps * PACE_LEAST && !even ? this.bad + 1 : 0
    ;(this.from = now), (this.n = 0), (this.gaps = [])
    return (this.heavy = this.bad >= PACE_BAD)
  }
}

/** Что эта машина уже не смогла: второй раз не пробуем. И не успевает ли она за большим роликом. */
const broken = new Set<string>()
/** A machine that fell behind starts from the light film for a day, not only until the page is closed. */
// A new name on 29.12.2026: under the old one good machines were marked too, for the trembling clock (frameAt).
const SLOW_KEY = 'm-film-slow-3'
const SLOW_FOR = 86_400_000
let slow = (() => {
  try {
    return Date.now() - Number(localStorage.getItem(SLOW_KEY) || 0) < SLOW_FOR
  } catch {
    return false
  }
})()
/** Кого раскодирует видеокарта: её и просим, сам браузер иногда берёт процессор. */
const hard = new WeakSet<Cut>()
export const blame = (c: Cut) => void broken.add(c.codec + c.w)
/** Шире этого ролик лёгким не считается. */
const LIGHT_W = 1400
/** The canvas of a machine that falls behind is no wider than this. */
const HEAVY_W = 1280
export const tired = () => {
  slow = true
  try {
    localStorage.setItem(SLOW_KEY, String(Date.now()))
  } catch {}
}
/** How many points of the screen the whole width of the film takes: it covers the window. */
const shownW = (c: { w: number; h: number }) => (typeof innerWidth === 'number' ? Math.max(innerWidth, (innerHeight * c.w) / c.h) * 1.012 * Math.min(2, devicePixelRatio || 1) : c.w)
/** Этот файл машина уже не смогла сыграть. */
export const unfit = (c: Cut) => broken.has(c.codec + c.w)

/** The smallest film changes its picture 30 times a second: it is for a slow line, not for a small window. */
const FULL_RATE_W = 1200
/** A film stretched more than twice is mud and squares (the owner, 26.12.2026): on a large screen the smallest one is not a film at all. */
const LEAST = 0.5
export function sharp<C extends { w: number }>(cuts: readonly C[], px: number): C[] {
  const good = cuts.filter((c) => c.w >= px * LEAST)
  return good.length ? good : cuts.filter((c) => c.w === Math.max(...cuts.map((x) => x.w)))
}
/** Films in the order to try: those that fill `px` points of the screen, the smallest first, then the rest, the largest first. */
export function byScreen<C extends { w: number }>(cuts: readonly C[], px: number): C[] {
  const full = cuts.filter((c) => c.w >= Math.max(px * 0.98, FULL_RATE_W)).sort((a, b) => a.w - b.w)
  return [...full, ...cuts.filter((c) => !full.includes(c)).sort((a, b) => b.w - a.w)]
}

const setup = (c: Cut) => ({ codec: c.codec, codedWidth: c.w, codedHeight: c.h, ...(c.desc && { description: bytesOf(c.desc) }) })
/**
 * Ролики этой машины, лучший первым. Большие HEVC и AV1 — только если их раскодирует видеокарта: процессору 2560 точек на
 * 60 кадрах тяжело. H.264 играет везде. Маленькому окну, телефону и слабой машине — только лёгкие. Связь здесь ни при чём: из этих
 * роликов по ней выбирает pick.ts. A film wider than the screen shows no more of the scene and asks twice the work of the card:
 * the first is the smallest one that fills the window.
 */
export async function choose(p: Pack, small: boolean): Promise<{ cut: Cut; how: 'reel' | 'tape' }[]> {
  const light = small || slow, avc = (c: Cut) => c.codec.startsWith('avc'), out: { cut: Cut; how: 'reel' | 'tape' }[] = []
  const px = shownW(p.cuts[0]!), all = byScreen(p.cuts, px), thin = all.filter((c) => c.w <= LIGHT_W), list = sharp(light && thin.length ? thin : all, px)
  if (typeof VideoDecoder !== 'undefined')
    for (const c of (light ? list.filter(avc) : list).filter((c) => !broken.has(c.codec + c.w))) {
      const can = (how: HardwareAcceleration) => VideoDecoder.isConfigSupported({ ...setup(c), hardwareAcceleration: how }).then((r) => !!r.supported, () => false)
      if (await can('prefer-hardware')) hard.add(c)
      if (hard.has(c) || (avc(c) && (await can('no-preference')))) out.push({ cut: c, how: 'reel' })
    }
  // Обычный проигрыватель берёт только H.264: в остальных файлах перемотка к удару не точна.
  const v = document.createElement('video')
  for (const c of list.filter(avc)) if (v.canPlayType(`video/mp4; codecs="${c.codec}"`)) out.push({ cut: c, how: 'tape' })
  return out
}
