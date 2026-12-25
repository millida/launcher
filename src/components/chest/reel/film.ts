import { net, type Bytes } from './bytes'
import { bytesOf, endOf, type Cut, type Pack, type Seg } from './pack'

/** Что умеет плёнка: пустить кусок сразу, держать следующий наготове, сказать, что сейчас на экране. */
export interface Film {
  readonly canvas: HTMLCanvasElement | HTMLVideoElement
  /** Раскадровка следующего удара — заранее. */
  prime(name: string): void
  cut(name: string, now: number): void
  /** Кусок и всё до ближайшей петли уже здесь: удар можно принять. */
  has(name: string): boolean
  /** Остаток ролика уже не приедет. */
  readonly lost: boolean
  /** Возвращает кусок на экране и секунды от его начала. */
  tick(now: number): { seg: Seg; t: number }
  /** Первый кадр уже на экране. */
  readonly live: boolean
  dispose(): void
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
  bad = false
  constructor(private readonly p: Pack, private readonly c: Cut, private readonly file: Bytes, first: Seg, private readonly next: (s: Seg) => Seg) {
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
  /** Первый кадр раскодирован. */
  get warm() {
    return this.frames.length > 0
  }
  /** Сколько секунд картинка простояла, не успевая. Долгий провал — свёрнутая вкладка, не в счёт. */
  behind = 0
  /** Наперёд держим немного: у видеокарты ограничен запас полотен. */
  pump() {
    if (this.bad || this.closed) return
    const { fps } = this.p, c = this.c
    while (this.put - this.got + this.frames.length < 9) {
      let link = this.chain[this.chain.length - 1]!
      if (this.feed >= link.seg.count) {
        link = { seg: this.next(link.seg), at: link.at + link.seg.count }
        this.chain.push(link)
        this.feed = 0
      }
      const i = link.seg.from + this.feed
      // Этот кадр ещё в пути: подождём, петля на экране тем временем идёт.
      if (this.file.have < c.off[i]! + c.len[i]!) return void (this.bad = this.file.lost)
      this.feed++
      this.dec.decode(new EncodedVideoChunk({ type: this.feed === 1 ? 'key' : 'delta', timestamp: Math.round(((link.at + c.pts[i]! - link.seg.from) * 1e6) / fps), data: this.file.data.subarray(c.off[i]!, c.off[i]! + c.len[i]!) }))
      this.put++
    }
  }
  /** Кадр к этому мгновению; null — на экране уже он. */
  take(now: number): { frame: VideoFrame | null; seg: Seg; t: number } {
    const { fps } = this.p
    const n = (f: VideoFrame) => Math.round((f.timestamp * fps) / 1e6)
    // Первый кадр ещё в декодере: часы куска стоят, иначе начало пролетело бы мимо.
    if (this.t0 < 0 || (this.shown < 0 && !this.frames.length)) this.t0 = now
    let want = Math.floor(((now - this.t0) * fps) / 1000 + 0.02)
    const last = this.frames[this.frames.length - 1], lag = (want - this.shown - 1) / fps
    // Не успеваем больше чем на десятую секунды — время ждёт картинку, а не наоборот.
    if ((!last || n(last) < want - 6) && this.shown >= 0) (this.behind += lag > 0.5 ? 0 : lag), (this.t0 = now - ((this.shown + 1) * 1000) / fps), (want = this.shown + 1)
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
  private lane: Lane | null = null
  private spare: Lane | null = null
  constructor(private readonly p: Pack, private readonly c: Cut, private readonly file: Bytes) {
    this.canvas.width = c.w
    this.canvas.height = c.h
    this.g = this.canvas.getContext('2d', { alpha: false, desynchronized: true })!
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
    if (this.spare?.first.name === name) return
    this.spare?.dispose()
    this.spare = new Lane(this.p, this.c, this.file, this.seg(name), this.next)
  }
  cut(name: string, now: number) {
    const ready = this.spare?.first.name === name ? this.spare : new Lane(this.p, this.c, this.file, this.seg(name), this.next)
    if (ready !== this.spare) this.spare?.dispose()
    this.spare = null
    this.lane?.dispose()
    this.lane = ready
    ready.t0 = now
  }
  /** Этот ролик здесь играет: первый кадр куска уже есть. Ошибка — брать следующий. */
  async open(name: string) {
    this.prime(name)
    for (let i = 0; i < 60; i++) {
      const l = this.spare
      if (!l || l.bad) break
      if (l.warm) return
      await new Promise((ok) => setTimeout(ok, 50))
    }
    throw new Error('не раскодировал ' + this.c.codec)
  }
  /** Секунд простоя за всё открытие: много — следующему сундуку хватит лёгкого ролика. */
  behind = 0
  tick(now: number) {
    const was = this.lane!.behind
    const r = this.lane!.take(now)
    this.behind += this.lane!.behind - was
    if (r.frame) this.g.drawImage(r.frame, 0, 0, this.c.w, this.c.h), r.frame.close(), (this.live = true)
    if (this.lane!.bad) throw new Error('декодер отказал')
    return { seg: r.seg, t: r.t }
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
  cut(name: string) {
    this.at = this.p.segs.find((s) => s.name === name)!
    this.canvas.currentTime = (this.at.from + 0.1) / this.p.fps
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

/** Что эта машина уже не смогла: второй раз не пробуем. И не успевает ли она за большим роликом. */
const broken = new Set<string>()
let slow = false
/** Кого раскодирует видеокарта: её и просим, сам браузер иногда берёт процессор. */
const hard = new WeakSet<Cut>()
export const blame = (c: Cut) => void broken.add(c.codec + c.w)
/** Шире этого ролик лёгким не считается. */
const LIGHT_W = 1400
export const tired = () => void (slow = true)
/** Этот файл машина уже не смогла сыграть. */
export const unfit = (c: Cut) => broken.has(c.codec + c.w)

const setup = (c: Cut) => ({ codec: c.codec, codedWidth: c.w, codedHeight: c.h, ...(c.desc && { description: bytesOf(c.desc) }) })
/**
 * Ролики этой машины, лучший первым. Большие HEVC и AV1 — только если их раскодирует видеокарта: процессору 2560 точек на
 * 60 кадрах тяжело. H.264 играет везде. Маленькому окну, телефону и слабой машине — только лёгкие. Связь здесь ни при чём: из этих
 * роликов по ней выбирает pick.ts.
 */
export async function choose(p: Pack, small: boolean): Promise<{ cut: Cut; how: 'reel' | 'tape' }[]> {
  const light = small || slow, avc = (c: Cut) => c.codec.startsWith('avc'), out: { cut: Cut; how: 'reel' | 'tape' }[] = []
  const all = [...p.cuts].sort((a, b) => b.w - a.w), thin = all.filter((c) => c.w <= LIGHT_W), list = light && thin.length ? thin : all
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
