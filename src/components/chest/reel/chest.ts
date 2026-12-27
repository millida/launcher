import { Bytes, net } from './bytes'
import { blame, choose, Reel, Tape, tired, unfit, type Film } from './film'
import type { Actor, Live } from './live'
import { burstOf, endOf, startOf, type Cut, type Pack, type Seg } from './pack'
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
  /** Свой скин без вещи. Нужен ролику с игрой (`track.body`): герой в кадре с первой секунды, а вещь доезжает по ходу. */
  self?: () => Promise<Actor>
  /** Запасной: свой герой в обычной стойке. Выходит, если через секунду после имени сцена пуста. */
  spare?: () => Promise<Actor>
  /**
   * Resolves when it is clear what fell out. The film does not wait for it: the entrance and the first hits play at once, only the
   * last one is held back. Not given — already clear.
   */
  known?: Promise<unknown>
  /** Asked once it is known: a prize too small for the hits, coins alone. The burst comes at once, from wherever the film is. */
  quick?: () => boolean
  /** Не задан — у сундуков свой звук. null — немой. */
  audio?: AudioContext | null
  volume?: number
  /** Уже открывали такой: сразу последний удар. */
  short?: boolean
  /** Только развязка: взрыв, герой, имя. Сундук уже открыли в игре. */
  bare?: boolean
  /** Картинка вещи: встанет на место героя, если видеокарта его не тянет. A function — the thing is not known yet. */
  picture?: string | (() => string | undefined)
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
  /** Героя на сцене не оказалось: чем кончилось спасение. */
  onEmpty?(why: string): void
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

/** The track joins the picture wherever it is, so the first frame waits for it no longer than the eye does. */
const TRACK_MS = 200
/** The watchman looks at the chest this often, by a timer: it does not depend on the frames of the window. */
const WATCH_MS = 500
/** Имя уже на экране, а героя нет: через столько смотрим первый раз, спасаем — со второго. */
const EMPTY_MS = 750
const LOOKS = 6
const BLINKS = 7
/** So many looks without a new picture, two seconds — the film stands. Looks, not a clock: a window busy with one long task does not count. */
const STOOD = 4
/** Fewer new pictures than this in a look is standing too: WebKit forgets a window, and the launcher then draws it twice a second. */
const ALIVE = 3
/** So many looks without a step towards the prize — something else is broken. */
const STUCK = 20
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
type Box = { pack: Pack; files: Map<string, Bytes>; kept: Map<string, number>; busy?: { way: Way; file: Bytes }; still?: HTMLImageElement; cover?: HTMLImageElement }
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
    const boom = (c: Cut) => x.files.get(c.src + '#boom')?.have ?? startOf(x.pack, c, burstOf(x.pack).name)
    const stored = (c: Cut) => x.kept.get(c.src) ?? 0, have = (c: Cut) => Math.max(x.files.get(c.src)?.have ?? 0, stored(c), bare ? boom(c) : 0)
    // Связь ещё не мерили, а на диске лежит целый и чёткий — его и играем.
    const ready = net.rate ? undefined : reels.find((w) => w.cut.w >= SHARP_W && stored(w.cut) >= endOf(x.pack, w.cut, 'rest'))
    const best = ready ? { way: ready, lag: 0 } : pick(x.pack, reels, (c) => have(c) + (press || bare ? 0 : net.rate * LOOK_S), net.rate, press || (bare ? burstOf(x.pack).name : 'intro'))!
    const { cut } = best.way, whole = x.files.get(cut.src), end = endOf(x.pack, cut, 'rest')
    const from = bare && Math.max(whole?.have ?? 0, stored(cut)) < end ? startOf(x.pack, cut, burstOf(x.pack).name) : 0, slot = cut.src + (from ? '#boom' : '')
    let f = x.files.get(slot)
    if (!f || f.lost) x.files.set(slot, (f = new Bytes(base + cut.src, end, from))), head && f.hold(endOf(x.pack, cut, 'intro'))
    // Один ролик за раз: другой делил бы с ним связь.
    for (const other of x.files.values()) if (other !== f) other.drop()
    if (!head) f.free()
    if (press) x.busy = { way: best.way, file: f }
    // Кадр под героя на случай, если ролик не успеет. The cover and the sound track too: after the press there is no time for them.
    if (!head && !x.still) (x.still = new Image()).src = base + x.pack.poster, ((x.cover = new Image()).src = `${base}${id}-0.jpg`), void grab(base + x.pack.sound.src + trackExt(), MUTE_MS).catch(() => {})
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
const trackExt = () => (document.createElement('audio').canPlayType('audio/ogg; codecs="vorbis"') ? '.ogg' : '.m4a')
/** The machine falls behind the film on screen: a light one of the same chest, from this segment on. */
async function lighter(base: string, id: string, than: Cut, from: string): Promise<{ cut: Cut; file: Bytes } | null> {
  const x = await boxOf(base, id), way = (await choose(x.pack, true)).find((w) => w.how === 'reel' && w.cut.w < than.w && !unfit(w.cut))
  if (!way) return null
  const whole = x.files.get(way.cut.src), at = startOf(x.pack, way.cut, from)
  if (whole && whole.have >= at) return whole.free(), { cut: way.cut, file: whole }
  const slot = way.cut.src + '#' + from, file = x.files.get(slot) ?? new Bytes(base + way.cut.src, endOf(x.pack, way.cut, 'rest'), at)
  x.files.set(slot, file)
  return { cut: way.cut, file }
}
/** Страницу закрыли — отдать память. */
export function forget(base: string, id: string) {
  // Недокачанное дальше не едет: из магазина ушли.
  void packs.get(base + id)?.then((x) => x.files.forEach((f) => f.drop()), () => {})
  packs.delete(base + id)
}

const HITS = ['hit1', 'hit2', 'charge', 'boom']
/** The burst out of turn is decoded in advance too: this long after the answer it is ready. */
const PRIME_MS = 120
/** The burst is still on its way over the line: longer than this nobody waits for a handful of coins. */
const COINS_MS = 1000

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
  /**
   * Сцена без героя не остаётся: через секунду после имени смотрим на сам холст. Пусто — ставим своего героя в обычной стойке,
   * не вышел и он — картинку вещи. Настоящий приедет позже и займёт его место сам.
   */
  let guard = 0, missed = 0, looks = 0, saved = 0
  const look = (ms: number) => void (guard = window.setTimeout(watchHero, ms))
  function watchHero() {
    if (off) return
    if (document.hidden) return look(EMPTY_MS)
    // Холст читаем первые секунды, дальше спрашиваем только, жив ли он: чтение стоит видеокарте паузы.
    if (live && !live.lost && !live.empty && (looks >= LOOKS || live.seen())) return looks++, (missed = 0), look(EMPTY_MS * 2)
    // Есть эмоции, где герой исчезает сам: на миг телепортируется. Не приехал или холст погас — ждать нечего.
    if (++missed < (live && !live.empty && !live.lost ? BLINKS : 2)) return look(250)
    missed = 0
    if (saved++) return void (saved < 3 && instead(true))
    o.onEmpty?.(!live ? 'нет слоя' : live.lost ? 'видеокарта сбросила холст' : live.empty ? 'герой не приехал' : 'герой вне кадра')
    rested?.()
    void rescue().catch((e) => o.onError?.(e)).then(() => look(EMPTY_MS))
  }
  async function rescue() {
    const m = await import('./live')
    if (off || !pack) return
    if (live?.lost) live.canvas.remove(), live.dispose(), (live = null)
    const stage = layer(m, pack)
    stage.full = true
    const a = await o.spare?.()
    if (!a) return
    // Закрыли, или пока собирали запасного, приехал настоящий.
    if (off || (!stage.empty && stage.seen())) return a.dispose()
    await stage.wear(a)
  }
  /** Холст живого героя поверх ролика: один на сундук. */
  function layer(m: typeof import('./live'), p: Pack): Live {
    if (live) return live
    live = new m.Live(p, o.small)
    live.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;visibility:hidden'
    move.append(live.canvas)
    return live
  }
  let off = false, raf = 0, last = 0, hits = 0, seg = '', boomAt = 0, burst = false, named = false, asked = false, shown = false, focus = 0.5, failed = false
  /** What fell out is known: the last hit may be made. */
  let sure = !o.known
  void o.known?.then(() => (sure = true), () => {})
  /** The hit that leads to the prize without a stop: it waits until the prize is known. */
  const free = (name: string | undefined) => !!name && (sure || (name !== 'charge' && name !== 'boom'))
  /** The hits of this film: there may be none. */
  let steps: string[] = []
  let whole = false
  /** Opened a moment ago: from the last hit on, by itself. */
  let again = false
  /** «Skip» pressed before it was known what to skip to. */
  let hurry = false
  let quickAt = 0
  const say = (on: boolean) => { if (on !== asked) (asked = on), o.onAsk?.(on) }

  /** The hero is put together while the chest only trembles: in the flight of the camera a late frame is seen at once. */
  let rested: (() => void) | null = null
  const rest = () => new Promise<void>((ok) => (again || o.bare || failed || hits || burst || /^wait/.test(seg) ? ok() : (rested = ok)))
  const enter = (name: string, now: number) => {
    seg = name
    // Бьют быстро — пауз нет вовсе, и ждать их нечего (владелец 26.12.2026: «куда перс съебался?» — герой так и не выходил).
    if (/^wait/.test(name) || hits) rested?.()
    if (pack && name === burstOf(pack).name) (boomAt = now), (burst = true), o.onReveal?.()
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
    if (!film || off || hits >= steps.length) return
    const t = (performance.now() - since) / 1000
    if (seg === 'intro' && t < 0.9) return
    if ((seg === 'hit1' || seg === 'hit2') && t < 0.35) return
    if (seg === 'charge' && t < 1) return
    sound?.wake()
    const name = steps[hits]!
    if (!free(name) || !film.has(name)) return
    hits++
    o.onHit?.(Math.min(3, hits))
    go(name)
    since = performance.now()
    say(false)
  }
  let since = 0
  function skip() {
    if (off || seg === 'rest') return
    if (!film || !sure) return void (hurry = true)
    hits = steps.length
    rested?.()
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
    if (hurry && sure) return (hurry = false), skip()
    if (sure && !burst && o.quick?.()) {
      quickAt ||= now + PRIME_MS
      hits = steps.length
      rested?.()
      say(false)
      if (film!.has('boom')) film!.prime('boom')
      else if (now > quickAt + COINS_MS) return fall(new Error('взрыв ещё в пути'), true)
      if (now >= quickAt && film!.has('boom')) return go('boom')
    }
    // Следующий удар раскодирован заранее: нажали — он уже на экране. Не доехал — «Жми!» подождёт.
    const next = steps[hits], here = !!next && film!.has(next), can = here && free(next)
    if (here && seg !== 'boom') film!.prime(next)
    if (!burst && next && !here && film!.lost) return fall(new Error('ролик не доехал'))
    // The chest opened a moment ago needs no hand: it trembles until the prize is known and bursts by itself.
    if (again && !burst && can && next === 'charge') return hit()
    say(/^wait/.test(seg) && can && !again)
    // Рука готова, а куска нет: ждём, но всего не дольше пяти секунд за сундук. Ответ службы — не наше ожидание, о нём скажет ведущий.
    if (/^wait/.test(seg) && !here && sure && patience.wait(gone)) return flash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, easing: 'ease-out' }), skip()
    sound?.tick(at.seg.name, at.t)
    if (hum && (sound?.live || hits)) calm(700)
    if (still.isConnected && film!.has('rest')) still.remove()
    const p = pack!, f = Math.min(p.focus.length - 1, (at.seg.from + at.t * p.fps) / 4)
    const want = p.focus[Math.floor(f)] ?? 0.5
    focus += (want - focus) * (seg === 'boom' ? 1 - Math.exp(-dt * 10) : 1 - Math.exp(-dt * 5))
    // Полный размер герою — к развязке, каким бы путём к ней ни пришли: ударом, пропуском или с опозданием загрузки.
    if (live && !live.full && (burst || seg === 'charge')) live.full = true
    if (live && film!.heavy) live.light = true
    layout(now)
    // Приза ещё не знаем, а ролик уже подошёл к вещи: дальше показывать нечего, ждём на кадре развязки.
    if (whole && !sure && !burst && at.seg.from + at.t * p.fps > p.track.from + (p.track.until ?? Infinity) * p.fps) return fall(new Error('ответа ещё нет'), true)
    // Герой играет весь ролик: его строка — номер самого кадра, а не время от взрыва.
    if (p.track.body) live?.at((at.seg.from + at.t * p.fps - p.track.from) / p.fps, dt)
    if (burst) {
      const b = burstOf(p)
      const s = seg === b.name ? at.t : (now - boomAt) / 1000
      if (!p.track.body) live?.at(s - (p.track.from - b.from) / p.fps, dt)
      if (!named && s >= p.named) (named = true), instead(), o.onNamed?.(), look(EMPTY_MS)
    }
  }
  /** Героя нет — видеокарта его не потянула. Вещь всё равно показываем: её картинкой. */
  function instead(blank = false) {
    const src = typeof o.picture === 'function' ? o.picture() : o.picture
    if ((live && !lame && !blank) || !src) return
    const img = new Image()
    img.src = src
    img.style.cssText = `position:absolute;left:${box.clientWidth < box.clientHeight ? 50 : 32}%;top:44%;height:46%;max-width:56%;object-fit:contain;transform:translate(-50%,-50%);image-rendering:pixelated`
    box.append(img)
    img.animate([{ scale: 0.6, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,1.5,.4,1)' })
  }
  /** Ролик не заиграл: награда не теряется — вспышка, герой, имя. `slow` — сам ролик цел, связь его не успевает: прежняя сцена не нужна. */
  function fall(e: unknown, slow = false) {
    if (failed || off) return
    failed = true
    rested?.()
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
    const t0 = performance.now()
    let was = t0, drew = false
    // By a timer: the frames of the window may be the very thing that has stopped.
    const tell = () => {
      if (off || named) return
      if (!sure) return void setTimeout(tell, 200)
      if (!burst) (burst = true), o.onReveal?.()
      if (performance.now() - t0 < 700) return void setTimeout(tell, 50)
      ;(named = true), instead(!drew), o.onNamed?.(), look(EMPTY_MS)
    }
    tell()
    const only = (now: number) => {
      if (off) return
      raf = requestAnimationFrame(only)
      const w = box.clientWidth, h = box.clientHeight, p = pack
      if (p && live) {
        live.full = true
        const c = p.cuts[0]!, k = Math.max(w / c.w, h / c.h), fw = c.w * k, x = Math.min(fw - w, Math.max(0, (p.focus[p.focus.length - 1] ?? 0.5) * fw - w / 2))
        live.fit(w, h, x, (c.h * k - h) / 2, fw, c.h * k)
        live.at((now - t0) / 1000 + p.named - 0.6 - (p.track.from - burstOf(p).from) / p.fps, (now - was) / 1000)
        drew = true
      }
      was = now
    }
    only(t0)
  }

  let drawn = -1, stood = 0, stuck = 0, rolling = false
  /**
   * The watchman: whatever has stopped — the decoder, the frames of the window, an error in the scene — the prize comes. «Жми!» on
   * the screen waits for the hand, an unanswered service for its answer; a hidden window is nobody's trouble.
   */
  const watch = setInterval(() => {
    if (named || failed || document.hidden) return
    // Ready, but waits for its hero under the cover: that is not standing.
    if (!film || !rolling) return void (performance.now() - born > LONG_MS && fall(new Error('ролик не собрался')))
    stood = asked || Math.abs(film.drawn - drawn) >= ALIVE ? 0 : stood + 1
    drawn = film.drawn
    stuck = asked || !sure || !(burst || /^wait/.test(seg)) ? 0 : stuck + 1
    if (stood >= STOOD || stuck >= STUCK) fall(new Error(stood >= STOOD ? 'ролик замер' : 'до приза не дошло'), true)
  }, WATCH_MS)
  /** Сколько человек уже ждёт впустую. */
  let patience = new Patience()
  const born = o.born ?? performance.now()
  /** Живой герой собирается сразу, вместе с роликом: не успеет ролик — приз покажет он. */
  function cast(p: Pack) {
    sound = new Sound(p, o.base, o.audio, o.volume ?? 0.8)
    const actor = o.hero(), self = p.track.body && !o.bare ? o.self?.() : undefined
    let dressed = false
    const stage = import('./live').then(async (m) => {
      if (off) return
      const stage = layer(m, p)
      if (p.track.body) stage.full = true
      layout(performance.now())
      if (self) {
        // Сначала герой без вещи; вещь приехала раньше него — он уже не нужен.
        const first = await Promise.race([self.catch(() => null), actor])
        void actor.then(async (a) => (off ? a.dispose() : dressed ? await live!.change(a) : undefined)).catch((e) => o.onError?.(e))
        if (off || !first) return first?.dispose()
        dressed = true
        return void (await layer(m, p).wear(first))
      }
      const a = await actor
      if (!p.track.body) await rest()
      if (off) return a.dispose()
      // Холст за это время мог смениться: видеокарта сбросила прежний.
      await layer(m, p).wear(a)
    })
    stage.catch((e) => ((lame = true), o.onError?.(e)))
    return stage.catch(() => {})
  }
  const nap = (ms: number) => new Promise<void>((ok) => setTimeout(ok, Math.max(0, ms)))
  const start = async () => {
    // Лучший ролик, который эта машина на деле раскодировала: обещаниям браузера верим только до первого кадра.
    /** Плёнка готова — true, на этой связи не успеет — false. */
    const take = async (first: string): Promise<boolean> => {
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
        const reel = new Reel(got.pack, got.cut, got.file!, (from) => lighter(o.base, o.id, got.cut, from))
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
    steps = HITS.filter((n) => p.segs.some((s) => s.name === n))
    whole = !steps.length
    again = !!o.short && !o.bare && steps.includes('charge') && p.segs.some((s) => s.name === 'wait2')
    const first = o.bare ? burstOf(p).name : again ? (sure ? 'charge' : 'wait2') : 'intro'
    // The prize is there from the first frame: nothing to show until it is known. A film with a playing hero starts with him alone.
    if (whole && !(p.track.body && o.self)) await o.known
    if (off) return
    const waitedFrom = whole ? performance.now() : born
    const stage = cast(p)
    const ready = await Promise.race([take(first), nap(IDLE_S * 1000 - (performance.now() - waitedFrom)).then(() => false)])
    if (off) return
    // Сборку героя первый кадр не ждёт: до взрыва ещё вход и удары. A film from the burst has nothing before it.
    if (o.bare || whole) await Promise.race([Promise.all([sound!.ready, stage]), nap(3000)])
    else await Promise.race([sound!.ready, nap(TRACK_MS)])
    if (off) return
    if (!ready || !film) return fall(new Error('ролик не успевает'), true)
    skipTo = burstOf(p).count / p.fps
    move.prepend((film as Film).canvas)
    hits = o.bare ? steps.length : again ? steps.indexOf('charge') + (first === 'charge' ? 1 : 0) : 0
    last = since = performance.now()
    patience = new Patience(Math.max(0, (last - waitedFrom) / 1000 - 1))
    go(first)
    rolling = true
    raf = requestAnimationFrame(loop)
  }
  function close() {
    if (off) return
    off = true
    clearInterval(watch)
    clearTimeout(guard)
    rested?.()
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
