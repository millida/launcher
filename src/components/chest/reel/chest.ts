import { Bytes, net } from './bytes'
import { blame, choose, Reel, Tape, tired, unfit, type Film } from './film'
import type { Actor, Live } from './live'
import { endOf, startOf, type Cut, type Pack, type Seg } from './pack'
import { IDLE_S, LOOK_S, Patience, pick } from './pick'
import { grab, kept } from './shelf'
import { Hum, Sound } from './sound'

/**
 * Плеер сундука. Отдельная часть без привязки к лаунчеру: ему дают место на странице, адрес записи и героя, он сообщает
 * об ударах, развязке и конце. Сцена — запись, вживую один герой, звук — по событиям.
 */
export interface ChestOptions {
  /** Папка записей и имя сундука. */
  base: string
  id: string
  /** Больше не нужен: дорожка лежит рядом с роликом. */
  sounds?: string
  /** Герой в вещи. Зовётся сразу: у загрузки есть всё время входа и ударов. */
  hero: () => Promise<Actor>
  /** Не задан — у сундуков свой звук. null — немой. */
  audio?: AudioContext | null
  volume?: number
  /** Уже открывали такой: сразу последний удар. */
  short?: boolean
  /** Только развязка: взрыв, герой, имя. Сундук уже открыли в игре. */
  bare?: boolean
  /** Картинка вещи: встанет на место героя, если видеокарта его не тянет. */
  picture?: string
  /** Лёгкая запись: телефон или слабая машина. */
  small?: boolean
  /** Когда нажали (performance.now()): от этого мгновения считается ожидание. */
  born?: number
  onHit?(n: number): void
  /** Взрыв: с этого мгновения видно, что выпало. */
  onReveal?(): void
  /** Пора показать имя и редкость. */
  onNamed?(): void
  /** Можно нажимать: 'hit' — ждём удара, null — смотрим. */
  onAsk?(on: boolean): void
  onError?(e: unknown): void
  /**
   * Ролика нет: сеть молчит, файл не тот, машина его не играет. Плеер убрал за собой — показать прежнюю сцену. Зовётся только
   * до первого кадра; оборвалось позже — плеер доводит до героя и названия сам. Не задано — плеер всегда доводит сам.
   */
  instead?(): void
}
export interface Chest {
  hit(): void
  /** Сразу к развязке. */
  skip(): void
  readonly named: boolean
  dispose(): void
}

/** Столько без единого нового байта — сеть молчит: дальше развязка без ролика. Едет медленно — ждём, но не дольше LONG_MS. */
const MUTE_MS = 8000
const LONG_MS = 25000
/** По стольким байтам судим о связи. */
const PROBE = 600_000
/** Уже этого ролик на большом экране мягкий: сам по себе с диска не берётся. */
const SHARP_W = 1280
/** `lag` — сколько секунд ролик простоит, если пустить его сейчас. */
type Got = { pack: Pack; cut: Cut; how: 'reel' | 'tape'; file: Bytes | null; lag: number }
/** Ждём, пока что-то едет. */
function alive<T>(work: Promise<T>): Promise<T> {
  let stop = () => {}
  const quiet = new Promise<never>((_, no) => {
    const t0 = performance.now()
    let got = net.got, at = t0
    const id = setInterval(() => {
      const now = performance.now()
      if (net.got !== got) (got = net.got), (at = now)
      if (now - at > MUTE_MS || now - t0 > LONG_MS) no(new Error('ролик не отвечает'))
    }, 250)
    stop = () => clearInterval(id)
  })
  return Promise.race([work, quiet]).finally(() => stop())
}
type Way = { cut: Cut; how: 'reel' | 'tape' }
/** `busy` — ролик, который сейчас играет: загрузка впрок его не подменяет. */
type Box = { pack: Pack; files: Map<string, Bytes>; kept: Map<string, number>; busy?: { way: Way; file: Bytes }; still?: HTMLImageElement }
const packs = new Map<string, Promise<Box>>()
/** Указатель ролика: один на все вызовы, неудача не запоминается. */
function boxOf(base: string, id: string): Promise<Box> {
  const key = base + id
  let p = packs.get(key)
  if (!p) {
    p = grab(`${base}${id}.json`, MUTE_MS).then(async (b): Promise<Box> => {
      const pack = JSON.parse(new TextDecoder().decode(b)) as Pack
      return { pack, files: new Map(), kept: await kept(pack.cuts.map((c) => c.src)) }
    })
    packs.set(key, p)
    p.catch(() => packs.delete(key))
  }
  return p
}
/**
 * Указатель и ролик в памяти, пока страница открыта. Готово — когда приехали вход и первая петля, остальное доезжает само.
 * `head` — только это начало: сундук на витрине, ещё не купили. `bare` — сразу с развязки, без входа и ударов. `press` — нажали:
 * ролик выбирается под то, что уже приехало, и `lag` в ответе говорит, сколько он простоит; не нажали — под то, что успеет приехать.
 */
export function preload(base: string, id: string, small = false, { head = false, bare = false, press = '' } = {}): Promise<Got> {
  return boxOf(base, id).then(async (x) => {
    const ways = (await choose(x.pack, small)).filter((w) => !unfit(w.cut)), reels = ways.filter((w) => w.how === 'reel')
    if (!ways.length) throw new Error('ролик не играет на этой машине')
    // Запасной проигрыватель качает файл сам.
    if (!reels.length) return { pack: x.pack, ...ways[0]!, file: null, lag: 0 }
    if (x.busy && !press) return { pack: x.pack, ...x.busy.way, file: x.busy.file, lag: 0 }
    const boom = (c: Cut) => x.files.get(c.src + '#boom')?.have ?? startOf(x.pack, c, 'boom')
    const stored = (c: Cut) => x.kept.get(c.src) ?? 0, have = (c: Cut) => Math.max(x.files.get(c.src)?.have ?? 0, stored(c), bare ? boom(c) : 0)
    // Связь ещё не мерили, а на диске лежит целый и чёткий — его и играем.
    const ready = net.rate ? undefined : reels.find((w) => w.cut.w >= SHARP_W && stored(w.cut) >= endOf(x.pack, w.cut, 'rest'))
    const best = ready ? { way: ready, lag: 0 } : pick(x.pack, reels, (c) => have(c) + (press || bare ? 0 : net.rate * LOOK_S), net.rate, press || (bare ? 'boom' : 'intro'))!
    const { cut } = best.way, whole = x.files.get(cut.src), end = endOf(x.pack, cut, 'rest')
    const from = bare && Math.max(whole?.have ?? 0, stored(cut)) < end ? startOf(x.pack, cut, 'boom') : 0, slot = cut.src + (from ? '#boom' : '')
    let f = x.files.get(slot)
    if (!f || f.lost) x.files.set(slot, (f = new Bytes(base + cut.src, end, from))), head && f.hold(endOf(x.pack, cut, 'intro'))
    // Один ролик за раз: другой делил бы с ним связь.
    for (const other of x.files.values()) if (other !== f) other.drop()
    if (!head) f.free()
    if (press) x.busy = { way: best.way, file: f }
    // Кадр под героя на случай, если ролик не успеет.
    if (!head && !x.still) (x.still = new Image()).src = base + x.pack.poster
    // Заранее знаем, что не успеет: пусть решает тот, кто спросил.
    if (press && best.lag > IDLE_S) return { pack: x.pack, ...best.way, file: f, lag: best.lag }
    // Полмегабайта хватает, чтобы понять связь: не тянет этот — сразу за другой, пока не потеряли время.
    if (!net.rate && !from && f.have < end && reels.length > 1) {
      await f.reach(Math.min(endOf(x.pack, cut, 'intro'), PROBE))
      if (net.rate) return preload(base, id, small, { head, bare, press })
    }
    await f.reach(bare ? end : endOf(x.pack, cut, press || 'intro'))
    return { pack: x.pack, ...best.way, file: f, lag: best.lag }
  })
}
/** Страницу закрыли — отдать память. */
export function forget(base: string, id: string) {
  // Недокачанное дальше не едет: из магазина ушли.
  void packs.get(base + id)?.then((x) => x.files.forEach((f) => f.drop()), () => {})
  packs.delete(base + id)
}

const HITS = ['hit1', 'hit2', 'charge', 'boom']

export function openChest(host: HTMLElement, o: ChestOptions): Chest {
  const box = document.createElement('div')
  box.style.cssText = 'position:absolute;inset:0;overflow:hidden;background:#000;touch-action:manipulation'
  const move = document.createElement('div')
  move.style.cssText = 'position:absolute;inset:0;will-change:transform'
  const flash = document.createElement('div')
  flash.style.cssText = 'position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none'
  // Пока едет ролик и собирается герой, видна сама сцена картинкой, а не чёрный прямоугольник.
  const cover = document.createElement('div')
  cover.style.cssText = `position:absolute;inset:0;background:#000 ${o.bare ? '' : `url(${o.base}${o.id}-0.jpg) center/cover`};pointer-events:none`
  box.append(move, cover, flash)
  let veil: Animation | undefined
  /** Обложки больше нет. Обработчик снимаем руками: WebKit за него держит весь снятый экран, с роликом вместе. */
  const unveil = () => {
    if (veil) veil.onfinish = null
    cover.remove()
  }
  host.append(box)

  let film: Film | null = null, live: Live | null = null, sound: Sound | null = null, pack: Pack | null = null
  // Тишины под обложкой нет: сундук гудит, пока ролик, дорожка и герой собираются.
  let hum: Hum | null = o.audio === null || o.bare ? null : new Hum(o.audio, o.volume ?? 0.8)
  const calm = (ms: number) => void (hum?.stop(ms), (hum = null))
  /** Запасной проигрыватель: брошенный, он качал бы файл дальше. */
  let tape: Tape | null = null
  /** Живой слой не собрался. */
  let lame = false
  let off = false, raf = 0, last = 0, hits = 0, seg = '', boomAt = 0, burst = false, named = false, asked = false, shown = false, focus = 0.5, failed = false
  const say = (on: boolean) => { if (on !== asked) (asked = on), o.onAsk?.(on) }

  const enter = (name: string, now: number) => {
    seg = name
    if (name === 'boom') (boomAt = now), (burst = true), o.onReveal?.()
  }
  const go = (name: string) => {
    if (off) return
    const now = performance.now()
    film!.cut(name, now)
    if (name === 'boom') sound?.hush(30)
    else if (seg) sound?.leave(seg)
    enter(name, now)
    sound?.tick(name, 0)
  }
  function hit() {
    if (!film || off || hits > 3) return
    const t = (performance.now() - since) / 1000
    if (seg === 'intro' && t < 0.9) return
    if ((seg === 'hit1' || seg === 'hit2') && t < 0.35) return
    if (seg === 'charge' && t < 1) return
    sound?.wake()
    const name = HITS[hits]!
    if (!film.has(name)) return
    hits++
    o.onHit?.(Math.min(3, hits))
    go(name)
    since = performance.now()
    say(false)
  }
  let since = 0
  function skip() {
    if (!film || off || seg === 'rest') return
    hits = 4
    // Отметка взрыва бывает и раньше открытия страницы, поэтому «был ли взрыв» — отдельно от его времени.
    if (!burst) (burst = true), o.onReveal?.()
    boomAt = performance.now() - 1e3 * (skipTo ?? 3)
    sound?.jump(pack!.named - 0.4)
    // Развязка ещё в пути — под героем стоит её кадр картинкой.
    if (!film.has('rest') && pack) still.style.background = `url(${o.base}${pack.poster}) center/cover`, move.insertBefore(still, live?.canvas ?? null)
    film.cut('rest', performance.now())
    seg = 'rest'
    say(false)
  }
  let skipTo: number | null = null
  const still = document.createElement('div')
  still.style.cssText = 'position:absolute;inset:0'

  function layout(now: number) {
    const w = box.clientWidth, h = box.clientHeight
    if (!w || !h || !pack) return
    const cut = pack.cuts[0]!, k = Math.max(w / cut.w, h / cut.h), fw = cut.w * k, fh = cut.h * k
    // Узкий экран смотрит туда, где в кадре главное: сундук, потом герой.
    const x = Math.min(fw - w, Math.max(0, focus * fw - w / 2)), y = (fh - h) / 2
    if (film) film.canvas.style.cssText = `position:absolute;left:0;top:0;width:${fw}px;height:${fh}px;transform:translate(${(-x).toFixed(1)}px,${(-y).toFixed(1)}px)`
    live?.fit(w, h, x, y, fw, fh)
    // Рука оператора: запись стоит как на штативе, живым кадр делает плеер.
    const t = now / 1000
    move.style.transform = `translate(${(Math.sin(t * 0.7) * 0.25 + Math.sin(t * 1.61) * 0.12).toFixed(3)}%,${(Math.sin(t * 0.9 + 1) * 0.25 + Math.sin(t * 2.03) * 0.1).toFixed(3)}%) scale(1.012)`
  }

  function loop(now: number) {
    if (off) return
    raf = requestAnimationFrame(loop)
    // Ожидание считаем по часам и на слабой машине; полсекунды — потолок: дольше кадра нет только у свёрнутого окна.
    const gone = Math.min(0.5, (now - last) / 1000), dt = Math.min(0.05, gone)
    last = now
    let at: { seg: Seg; t: number }
    try {
      at = film!.tick(now)
    } catch (e) {
      // Проигрывателю не дали играть — ролик ни при чём: сразу приз.
      return fall(e, film instanceof Tape)
    }
    // «Жми!» на экране — ждём не мы, а нас.
    if (!named && !asked && patience.see(at.seg.from + at.t * pack!.fps, gone)) return fall(new Error('ролик стоит'), true)
    // Обложка уходит, только когда под ней уже есть кадр.
    if (film!.live && !shown) (shown = true), (veil = cover.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: 'ease-in', fill: 'forwards' })), (veil.onfinish = unveil)
    if (at.seg.name !== seg) {
      enter(at.seg.name, now - at.t * 1000)
      since = now
    }
    // Следующий удар раскодирован заранее: нажали — он уже на экране. Не доехал — «Жми!» подождёт.
    const next = HITS[hits], can = !!next && film!.has(next)
    if (can && seg !== 'boom') film!.prime(next)
    if (!burst && next && !can && film!.lost) return fall(new Error('ролик не доехал'))
    say(/^wait/.test(seg) && can)
    // Рука готова, а куска нет: ждём, но всего не дольше пяти секунд за сундук.
    if (/^wait/.test(seg) && !can && patience.wait(gone)) return flash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, easing: 'ease-out' }), skip()
    sound?.tick(at.seg.name, at.t)
    if (hum && (sound?.live || hits)) calm(700)
    if (still.isConnected && film!.has('rest')) still.remove()
    const p = pack!, f = Math.min(p.focus.length - 1, (at.seg.from + at.t * p.fps) / 4)
    const want = p.focus[Math.floor(f)] ?? 0.5
    focus += (want - focus) * (seg === 'boom' ? 1 - Math.exp(-dt * 10) : 1 - Math.exp(-dt * 5))
    // Полный размер герою — к развязке, каким бы путём к ней ни пришли: ударом, пропуском или с опозданием загрузки.
    if (live && !live.full && (burst || seg === 'charge')) live.full = true
    layout(now)
    if (burst) {
      const b = p.segs.find((s) => s.name === 'boom')!
      const s = seg === 'boom' ? at.t : (now - boomAt) / 1000
      live?.at(s - (p.track.from - b.from) / p.fps, dt)
      if (!named && s >= p.named) (named = true), instead(), o.onNamed?.()
    }
  }
  /** Героя нет — видеокарта его не потянула. Вещь всё равно показываем: её картинкой. */
  function instead() {
    if ((live && !lame) || !o.picture) return
    const img = new Image()
    img.src = o.picture
    img.style.cssText = `position:absolute;left:${box.clientWidth < box.clientHeight ? 50 : 32}%;top:44%;height:46%;max-width:56%;object-fit:contain;transform:translate(-50%,-50%);image-rendering:pixelated`
    box.append(img)
    img.animate([{ scale: 0.6, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,1.5,.4,1)' })
  }
  /** Ролик не заиграл: награда не теряется — вспышка, герой, имя. `slow` — сам ролик цел, связь его не успевает: прежняя сцена не нужна. */
  function fall(e: unknown, slow = false) {
    if (failed || off) return
    failed = true
    calm(300)
    if (!shown && !slow && o.instead) return o.onError?.(e), close(), o.instead()
    cancelAnimationFrame(raf)
    say(false)
    unveil()
    o.onError?.(e)
    if (pack) box.style.background = `#000 url(${o.base}${pack.poster}) center/cover`
    flash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, easing: 'ease-out' })
    if (pack) sound?.jump(pack.named - 0.4)
    film?.canvas.remove()
    tape?.dispose()
    o.onReveal?.()
    const t0 = performance.now()
    let was = t0
    const only = (now: number) => {
      if (off) return
      raf = requestAnimationFrame(only)
      const w = box.clientWidth, h = box.clientHeight, p = pack
      if (p && live) {
        live.full = true
        const c = p.cuts[0]!, k = Math.max(w / c.w, h / c.h), fw = c.w * k, x = Math.min(fw - w, Math.max(0, (p.focus[p.focus.length - 1] ?? 0.5) * fw - w / 2))
        live.fit(w, h, x, (c.h * k - h) / 2, fw, c.h * k)
        live.at((now - t0) / 1000 + p.named - 0.6 - (p.track.from - p.segs.find((s) => s.name === 'boom')!.from) / p.fps, (now - was) / 1000)
      }
      was = now
      if (!named && now - t0 > 700) (named = true), instead(), o.onNamed?.()
    }
    only(t0)
  }

  /** Сколько человек уже ждёт впустую. */
  let patience = new Patience()
  const born = o.born ?? performance.now()
  /** Живой герой собирается сразу, вместе с роликом: не успеет ролик — приз покажет он. */
  function cast(p: Pack) {
    sound = new Sound(p, o.base, o.audio, o.volume ?? 0.8)
    const actor = o.hero()
    const stage = import('./live').then(async (m) => {
      if (off) return
      live = new m.Live(p, o.small)
      live.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;visibility:hidden'
      move.append(live.canvas)
      layout(performance.now())
      const a = await actor
      if (off) return a.dispose()
      await live.wear(a)
    })
    stage.catch((e) => ((lame = true), o.onError?.(e)))
    return stage.catch(() => {})
  }
  const nap = (ms: number) => new Promise<void>((ok) => setTimeout(ok, Math.max(0, ms)))
  const start = async () => {
    // Лучший ролик, который эта машина на деле раскодировала: обещаниям браузера верим только до первого кадра.
    const first = o.bare ? 'boom' : o.short ? 'charge' : 'intro'
    /** Плёнка готова — true, на этой связи не успеет — false. */
    const take = async (): Promise<boolean> => {
      for (;;) {
        const got = await alive(preload(o.base, o.id, o.small, { bare: o.bare, press: first }))
        if (off || failed) return false
        if (got.lag > IDLE_S) return false
        if (got.how === 'tape') {
          tape = new Tape(got.pack, o.base + got.cut.src)
          await tape.ready()
          if (off || failed) return false
          return (film = tape), true
        }
        const reel = new Reel(got.pack, got.cut, got.file!)
        try {
          await reel.open(first)
          if (off || failed) return reel.dispose(), false
          return (film = reel), true
        } catch (e) {
          reel.dispose()
          // Не раскодировал — берём следующий; оборвалась связь — ролик ни при чём.
          if (got.file!.lost) throw e
          blame(got.cut)
        }
      }
    }
    const { pack: p } = await alive(boxOf(o.base, o.id))
    if (off) return
    pack = p
    const stage = cast(p)
    const ready = await Promise.race([take(), nap(IDLE_S * 1000 - (performance.now() - born)).then(() => false)])
    if (off) return
    // Герой собирается до первого кадра, пока на экране обложка: иначе сборка съела бы кусок пролёта. Дольше трёх секунд не ждём.
    await Promise.race([Promise.all([sound!.ready, stage]), nap(3000)])
    if (off) return
    if (!ready || !film) return fall(new Error('ролик не успевает'), true)
    skipTo = p.segs.find((s) => s.name === 'boom')!.count / p.fps
    move.prepend((film as Film).canvas)
    hits = o.bare ? 4 : o.short ? 3 : 0
    last = since = performance.now()
    patience = new Patience(Math.max(0, (last - born) / 1000 - 1))
    go(first)
    raf = requestAnimationFrame(loop)
  }
  function close() {
    if (off) return
    off = true
    calm(150)
    // Машина не успевала за роликом — следующему сундуку даём лёгкий.
    if (film instanceof Reel && film.behind > 1) tired()
    void packs.get(o.base + o.id)?.then((x) => (x.busy = undefined), () => {})
    document.removeEventListener('visibilitychange', seen)
    removeEventListener('pointerdown', touched, true)
    removeEventListener('keydown', touched, true)
    cancelAnimationFrame(raf)
    unveil()
    ;(film ?? tape)?.dispose()
    live?.dispose()
    sound?.dispose()
    box.remove()
  }
  // Свернули — картинка стоит, и звук вместе с ней. Любое нажатие на странице будит звук.
  const seen = () => (document.hidden ? sound?.pause() : sound?.wake())
  const touched = () => sound?.wake()
  document.addEventListener('visibilitychange', seen)
  addEventListener('pointerdown', touched, true)
  addEventListener('keydown', touched, true)
  start().catch(fall)

  return {
    hit, skip,
    get named() { return named },
    dispose: close,
  }
}
