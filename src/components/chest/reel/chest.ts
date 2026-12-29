import { Act, markOf, TONES, type Blows } from './act'
import { trackExt } from './ahead'
import { Bytes, net } from './bytes'
import { Cover } from './cover'
import { blame, choose, Reel, Tape, tired, unfit, type Film } from './film'
import type { Actor, Live } from './live'
import type { Prize } from './prize'
import { burstOf, endOf, startOf, type Cut, type Pack, type Seg } from './pack'
import { IDLE_S, LOOK_S, Patience, pick, UNDER_S } from './pick'
import { grab, kept } from './shelf'
import { Spark } from './spark'
import { context, Hum, Sound } from './sound'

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
  /** The chest is opened by the hand: so many blows, the light that climbs, the shadow of the prize (act.ts). Not given — the old way. */
  blows?: Blows
  /** The first picture is on the screen: whatever stood here before may go. */
  onShown?(): void
  /** Where the chest stood in the window: the scene grows out of it. CSS pixels of the screen. */
  from?: { x: number; y: number; w: number; h: number }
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
  /** Closed: how the film went on this machine. */
  onWent?(p: { fps: number; w: number; heavy: boolean }): void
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
  /** The next chest of a row: the same scene, another prize. Only with `blows`; false — there is no scene to go on with. */
  next(n: Next): boolean
  dispose(): void
}
export interface Next extends Pick<ChestOptions, 'known' | 'picture'> {
  blows: Blows
}

/** The track joins the picture wherever it is, so the first frame waits for it no longer than the eye does. */
const TRACK_MS = 200
/** The watchman looks at the chest this often, by a timer: it does not depend on the frames of the window. */
const WATCH_MS = 500
/** Имя уже на экране, а героя нет: через столько смотрим первый раз, спасаем — со второго. */
const EMPTY_MS = 750
const LOOKS = 6
/** The hero is waited for this long before the name is told without him: then the picture of the thing stands in his place. */
const HERO_MS = 5000
/** The scene grows out of the window this long, and the chest lands. */
const GROW_MS = 440
/** Its picture is waited for this long: meanwhile the chest trembles in the window. */
const FRONT_MS = 2500
/** The chest touches the ground: the last of the way is so slow that the eye has already stopped it. */
const LAND_MS = 230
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
/** The hero, the thing and the sound have this long from the press: later they are put together behind the picture. */
const READY_MS = 900
/** A weak machine puts them together before the start, however long it takes it: a late answer to the hand is worse than a late start. */
const READY_WEAK_MS = 2600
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
type Box = { pack: Pack; files: Map<string, Bytes>; kept: Map<string, number>; busy?: { way: Way; file: Bytes }; still?: HTMLImageElement; cover?: HTMLImageElement; primed?: { reel: Reel; file: Bytes } }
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
 * `slow` — wait for it on any line: the chest is shown without it meanwhile (cover.ts).
 */
export function preload(base: string, id: string, small = false, { head = false, bare = false, press = '', prime = '', slow = false } = {}): Promise<Got> {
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
    const best = ready ? { way: ready, lag: 0 } : pick(x.pack, reels, (c) => have(c) + (press || bare ? 0 : net.rate * LOOK_S), net.rate, press || (bare ? burstOf(x.pack).name : 'intro'), slow || prime || head ? UNDER_S : undefined)!
    const { cut } = best.way, whole = x.files.get(cut.src), end = endOf(x.pack, cut, 'rest')
    const from = bare && Math.max(whole?.have ?? 0, stored(cut)) < end ? startOf(x.pack, cut, burstOf(x.pack).name) : 0, slot = cut.src + (from ? '#boom' : '')
    let f = x.files.get(slot)
    if (!f || f.lost) x.files.set(slot, (f = new Bytes(base + cut.src, end, from))), head && f.hold(endOf(x.pack, cut, 'intro'))
    // Один ролик за раз: другой делил бы с ним связь.
    for (const other of x.files.values()) if (other !== f) other.drop()
    if (!head) f.free()
    if (press) x.busy = { way: best.way, file: f }
    // Кадр под героя на случай, если ролик не успеет. The cover and the sound track too: after the press there is no time for them.
    if (!head && !x.still) (x.still = new Image()).src = base + x.pack.poster, ((x.cover = new Image()).src = `${base}${id}-1.jpg`), void grab(base + x.pack.sound.src + trackExt(), MUTE_MS).catch(() => {})
    // Заранее знаем, что не успеет: пусть решает тот, кто спросил.
    if (press && !slow && best.lag > IDLE_S) return { pack: x.pack, ...best.way, file: f, lag: best.lag }
    // Полмегабайта хватает, чтобы понять связь: не тянет этот — сразу за другой, пока не потеряли время.
    if (!net.rate && !from && f.have < end && reels.length > 1) {
      await f.reach(Math.min(endOf(x.pack, cut, 'intro'), PROBE))
      if (net.rate) return preload(base, id, small, { head, bare, press, prime, slow })
    }
    // From the burst on: the burst itself is enough to start, the loop after it comes while it plays.
    await f.reach(bare ? startOf(x.pack, cut, 'rest') : endOf(x.pack, cut, press || 'intro'))
    // The card is open: the first pictures are decoded too, and the press only shows them.
    if (prime && !x.busy && !x.primed && packs.has(base + id) && x.pack.segs.some((s) => s.name === prime)) {
      const reel = new Reel(x.pack, cut, f, (from) => lighter(base, id, cut, from)), mine = (x.primed = { reel, file: f })
      await reel.open(prime).catch(() => x.primed === mine && unprime(x))
    }
    return { pack: x.pack, ...best.way, file: f, lag: best.lag }
  })
}
const unprime = (x: Box) => (x.primed?.reel.dispose(), (x.primed = undefined))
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
/** The card is open: the light of the chest is put together before the press. */
export const warmLight = (on: boolean) => (on ? Spark.warm(TONES) : Spark.cool())
/** Страницу закрыли — отдать память. */
export function forget(base: string, id: string) {
  // Недокачанное дальше не едет: из магазина ушли.
  void packs.get(base + id)?.then((x) => (unprime(x), x.files.forEach((f) => f.drop())), () => {})
  packs.delete(base + id)
}

const HITS = ['hit1', 'hit2', 'charge', 'boom']
/** The burst out of turn is decoded in advance too: this long after the answer it is ready. */
const PRIME_MS = 120
/** The burst is still on its way over the line: longer than this nobody waits for a handful of coins. */
const COINS_MS = 1000

/**
 * The film starts with the hero playing in it. A weak machine goes straight to the blows, like a second chest in a minute: there he was
 * not put together in time and the stage stood empty (34 computers of testers in a day and a half, nearly all on built-in graphics, 27.12.2026).
 */
export const storyFirst = (p: Pick<Pack, 'track' | 'segs'>, short: boolean, weak: boolean): boolean => !!p.track.body && !short && !weak && p.segs[0]?.name === 'intro'

export function openChest(host: HTMLElement, first: ChestOptions): Chest {
  let o = first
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
  let told = false
  /** The scene is on the screen: whatever stood here before may go. Said once. */
  const tellShown = () => void (told || ((told = true), o.onShown?.()))
  let veil: Animation | undefined
  /** Обложки больше нет. Обработчик снимаем руками: WebKit за него держит весь снятый экран, с роликом вместе. */
  const unveil = () => {
    if (veil) veil.onfinish = null
    cover.remove()
  }
  // Under the hand the scene comes whole or not at all: until then the window the chest stood in stays.
  if (o.blows) cover.remove(), (box.style.visibility = 'hidden')
  host.append(box)

  let act: Act | null = null
  /** The clock of the film: under the hand it stands in the hush and runs slowly behind the shadow. */
  let clock = performance.now()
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
  /** Seconds the hero has been in the frame of the film. */
  let due = -1
  const look = (ms: number) => void (guard = window.setTimeout(watchHero, ms))
  function watchHero() {
    if (off || handed) return
    // The name comes before the hero: until the film has come to him an empty stage is as it should be.
    if (document.hidden || (act && !failed && !pack?.track.body && due < EMPTY_MS / 1000)) return look(EMPTY_MS / 3)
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
    const stage = stageOf(m, pack)
    stage.full = true
    stage.bare = stage.plain = stage.ghost = false
    const a = await o.spare?.()
    if (!a) return
    // Закрыли, или пока собирали запасного, приехал настоящий.
    if (off || (!stage.empty && stage.seen())) return a.dispose()
    await stage.wear(a)
  }
  /** Холст живого героя поверх ролика: один на сундук. */
  function stageOf(m: typeof import('./live'), p: Pack): Live {
    if (live) return live
    live = new m.Live(p, o.small)
    live.canvas.className = 'gp-live'
    live.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;visibility:hidden'
    move.append(live.canvas)
    return live
  }
  let off = false, raf = 0, last = 0, hits = 0, seg = '', boomAt = 0, burst = false, named = false, asked = false, shown = false, focus = 0.5, failed = false
  /** What fell out is known: the last hit may be made. */
  let sure = !o.known
  /** Which chest of the row: an answer to the last one says nothing about this one. */
  let turn = 0
  const learn = (mine: number) => {
    sure = !o.known
    void o.known?.then(() => mine === turn && (sure = true), () => {})
  }
  learn(0)
  /** The hit that leads to the prize without a stop: it waits until the prize is known. */
  const free = (name: string | undefined) => !!name && (sure || (name !== 'charge' && name !== 'boom'))
  /** The hits of this film: there may be none. */
  let steps: string[] = []
  let whole = false
  /** The hero plays from the first frame and there is a chest to beat: the story first, the hand at its loop. */
  let story = false
  /** Blows by the hand, and the prize is a thing by itself: no hero is put together for it. */
  let handed = false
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
    if (story && !act && name === 'wait0') play(performance.now())
    act?.seen(name, performance.now())
    if (pack && name === burstOf(pack).name) (boomAt = now), (burst = true), o.onReveal?.()
  }
  /** `skip` — so many frames of the segment are passed over. */
  const go = (name: string, skip = 0) => {
    if (off) return
    film!.cut(name, clock, skip)
    if (name === 'boom') sound?.hush(30)
    else if (seg) sound?.leave(seg)
    enter(name, clock)
    sound?.tick(name, 0)
  }
  /** Presses made while the scene was still growing out of the window: none is lost. */
  let early = 0
  function hit() {
    if (act && !act.over) return sound?.wake(), act.press(performance.now())
    if (o.blows && !o.bare && !act && !story && !named && !failed) return sound?.wake(), void early++
    // The story has been seen: a press takes to the chest itself.
    if (story && !act) return void (film?.has('wait0') && performance.now() - since > 300 && (sound?.wake(), go('wait0')))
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
  /** Everything has been shown: time for the buttons, and for a look at whether the hero is there. */
  const worn = () => (act ? act.finish() : (o.blows?.onWorn?.(), look(EMPTY_MS)))
  /** The hero has the thing on: whatever way the opening has ended. */
  const dressed = () => void (live && (live.bare = live.plain = live.ghost = false))
  /** The film has stopped behind the prize. */
  let stopped = false
  function skip() {
    if (off || (seg === 'rest' && (!act || act.over))) return
    if (!film || !sure) return void (hurry = true)
    if (act && handed) {
      if (act.over || act.step === 'colour') return
      if (!burst) (burst = true), o.onReveal?.()
      hits = steps.length
      sound?.hush(120)
      if (!film.has('rest')) film.settle?.()
      film.cut('rest', clock)
      seg = 'rest'
      return act.jump(performance.now())
    }
    act?.leave()
    dressed()
    hits = steps.length
    rested?.()
    // Отметка взрыва бывает и раньше открытия страницы, поэтому «был ли взрыв» — отдельно от его времени.
    if (!burst) (burst = true), o.onReveal?.()
    boomAt = clock - 1e3 * (skipTo ?? 3)
    sound?.jump(pack!.named - 0.4)
    // Развязка ещё в пути — под героем стоит её кадр картинкой.
    if (!film.has('rest') && pack) still.style.background = `url(${o.base}${pack.poster}) center/cover`, move.insertBefore(still, live?.canvas ?? null)
    film.cut('rest', clock)
    seg = 'rest'
    say(false)
  }
  let skipTo: number | null = null
  /** Between the film and the hero: the live light, the shadow of the prize on a weak machine. */
  const layer = document.createElement('div')
  layer.style.cssText = 'position:absolute;inset:0;pointer-events:none'
  /** Over the film, under the prize. A plain layer that fades: the film itself is not touched. */
  const shade = document.createElement('div')
  shade.style.cssText = 'position:absolute;inset:-6%;background:#04060c;opacity:0;pointer-events:none;transition:opacity .55s ease-out'
  const still = document.createElement('div')
  still.style.cssText = 'position:absolute;inset:0'

  let near = 1.012
  function layout(now: number) {
    const w = box.clientWidth, h = box.clientHeight
    if (!w || !h || !pack) return
    const cut = pack.cuts[0]!, k = Math.max(w / cut.w, h / cut.h), fw = cut.w * k, fh = cut.h * k
    // Узкий экран смотрит туда, где в кадре главное: сундук, потом герой.
    const x = Math.min(fw - w, Math.max(0, focus * fw - w / 2)), y = (fh - h) / 2
    if (film) film.canvas.style.cssText = `position:absolute;left:0;top:0;width:${fw}px;height:${fh}px;transform:translate(${(-x).toFixed(1)}px,${(-y).toFixed(1)}px)`
    live?.fit(w, h, x, y, fw, fh)
    // Рука оператора: запись стоит как на штативе, живым кадр делает плеер.
    const t = now / 1000, b = act?.body
    if (act) act.fit({ w, h, x, y, fw, fh })
    // A blow squeezes the whole picture, so it stands a little larger while the hand works: the edges never show.
    near += ((act?.near ?? 1.012) - near) * 0.12
    if (b) move.style.transformOrigin = `${(((b.x * fw - x) / w) * 100).toFixed(2)}% ${(((b.y * fh - y) / h) * 100).toFixed(2)}%`
    const z = near * (1 + (b?.push ?? 0))
    move.style.transform = `translate(${(Math.sin(t * 0.7) * 0.25 + Math.sin(t * 1.61) * 0.12).toFixed(3)}%,${(Math.sin(t * 0.9 + 1) * 0.25 + Math.sin(t * 2.03) * 0.1 - (b?.up ?? 0) * 100).toFixed(3)}%) rotate(${(b?.roll ?? 0).toFixed(3)}deg) scale(${(z * (b?.sx ?? 1)).toFixed(4)},${(z * (b?.sy ?? 1)).toFixed(4)})`
  }

  function loop(now: number) {
    if (off) return
    raf = requestAnimationFrame(loop)
    // Ожидание считаем по часам и на слабой машине; полсекунды — потолок: дольше кадра нет только у свёрнутого окна.
    const gone = Math.min(0.5, (now - last) / 1000), dt = Math.min(0.05, gone)
    last = now
    clock += gone * 1000 * (act?.speed ?? 1)
    act?.before(now, dt)
    if (failed || off) return
    // One thing moves on the screen now, and it is not the film.
    if (act?.still && !stopped) (stopped = true), film!.stop?.()
    if (stopped) return void live?.at(-1, dt)
    let at: { seg: Seg; t: number }
    try {
      at = film!.tick(clock, now, (!act || act.speed === 1) && !burst)
    } catch (e) {
      // Проигрывателю не дали играть — ролик ни при чём: сразу приз.
      return fall(e, film instanceof Tape)
    }
    // «Жми!» на экране — ждём не мы, а нас.
    if (!named && !asked && act?.step !== 'hush' && patience.see(at.seg.from + at.t * pack!.fps, gone)) {
      if (!(film instanceof Cover)) return fall(new Error('ролик стоит'), true)
      patience = new Patience()
      film.drop()
    }
    // Обложка уходит, только когда под ней уже есть кадр.
    if (film!.live && !shown) (shown = true), (veil = cover.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: 'ease-in', fill: 'forwards' })), (veil.onfinish = unveil)
    if (at.seg.name !== seg) {
      enter(at.seg.name, clock - at.t * 1000)
      since = now
    }
    if (hurry && sure) return (hurry = false), skip()
    if (!act && sure && !burst && o.quick?.()) {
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
    if (!act) say(/^wait/.test(seg) && can && !again)
    // Рука готова, а куска нет: ждём, но всего не дольше пяти секунд за сундук. Ответ службы — не наше ожидание, о нём скажет ведущий.
    if (!act && /^wait/.test(seg) && !here && sure && patience.wait(gone)) return flash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, easing: 'ease-out' }), skip()
    // Behind the shadow the film runs slowly, and its track is silent: the wait has a sound of its own.
    if (!act || act.speed >= 1) sound?.tick(at.seg.name, at.t)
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
      const s = seg === b.name ? at.t : (clock - boomAt) / 1000, own = s - (p.track.from - b.from) / p.fps
      due = handed ? -1 : own
      if (!p.track.body) live?.at(due, dt)
      if (!named && !handed && (!act || act.over) && s >= p.named) (named = true), instead(), o.onNamed?.(), worn()
    }
  }
  /** Героя нет — видеокарта его не потянула. Вещь всё равно показываем: её картинкой. */
  function instead(blank = false) {
    const src = typeof o.picture === 'function' ? o.picture() : o.picture
    if ((live && !lame && !blank) || !src) return
    const img = new Image()
    img.src = src
    img.style.cssText = `position:absolute;left:${handed || box.clientWidth < box.clientHeight ? 50 : 32}%;top:${handed ? 39 : 44}%;height:46%;max-width:56%;object-fit:contain;transform:translate(-50%,-50%);image-rendering:pixelated`
    box.append(img)
    img.animate([{ scale: 0.6, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,1.5,.4,1)' })
  }
  /** Ролик не заиграл: награда не теряется — вспышка, герой, имя. `slow` — сам ролик цел, связь его не успевает: прежняя сцена не нужна. */
  function fall(e: unknown, slow = false) {
    if (failed || off) return
    failed = true
    act?.leave()
    dressed()
    // Nobody draws the light any more: it goes out by the compositor.
    layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-out', fill: 'forwards' })
    // It broke between the name and the hero: the buttons come all the same.
    if (named) setTimeout(() => !off && worn(), 700)
    rested?.()
    calm(300)
    if (!shown && !slow && o.instead) return o.onError?.(e), close(), o.instead()
    cancelAnimationFrame(raf)
    say(false)
    unveil()
    box.style.visibility = ''
    shown = true
    tellShown()
    o.onError?.(e)
    if (pack) box.style.background = `#000 url(${o.base}${pack.poster}) center/cover`
    // The prize is on the screen already: the film goes out in silence.
    if (!named) flash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, easing: 'ease-out' })
    if (pack && !named) sound?.jump(pack.named - 0.4)
    film?.canvas.remove()
    tape?.dispose()
    const t0 = performance.now()
    let was = t0, drew = false
    // By a timer: the frames of the window may be the very thing that has stopped.
    const tell = () => {
      if (off || named) return
      if (!sure) return void setTimeout(tell, 200)
      if (!burst) (burst = true), o.onReveal?.()
      // The name comes together with the hero who has the thing on, not before him.
      if (performance.now() - t0 < (lame || drew || handed ? 700 : HERO_MS)) return void setTimeout(tell, 50)
      ;(named = true), instead(!drew), o.onNamed?.(), worn()
    }
    tell()
    const only = (now: number) => {
      if (off) return
      raf = requestAnimationFrame(only)
      const w = box.clientWidth, h = box.clientHeight, p = pack
      if (p && live && !live.empty) {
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
    if ((act ? act.given : named) || failed || document.hidden) return
    // Ready, but waits for its hero under the closed curtain: that is not standing.
    if (!film || !rolling) return void (performance.now() - born > LONG_MS && fall(new Error('ролик не собрался')))
    stood = asked || Math.abs(film.drawn - drawn) >= (act && act.speed < 1 ? 1 : ALIVE) ? 0 : stood + 1
    drawn = film.drawn
    stuck = asked || !sure || !(burst || /^wait/.test(seg)) ? 0 : stuck + 1
    if (stood >= STOOD || stuck >= (act ? STUCK * 1.5 : STUCK)) fall(new Error(stood >= STOOD ? 'ролик замер' : 'до приза не дошло'), true)
  }, WATCH_MS)
  /** Сколько человек уже ждёт впустую. */
  let patience = new Patience()
  let prize: Promise<Prize | null> = Promise.resolve(null)
  const born = o.born ?? performance.now()
  /** Живой герой собирается сразу, вместе с роликом: не успеет ролик — приз покажет он. */
  function cast(p: Pack) {
    sound = new Sound(p, o.base, o.audio, o.volume ?? 0.8)
    if (handed) {
      const stage = import('./live').then((m) => {
        if (!off) stageOf(m, p), layout(performance.now())
      })
      stage.catch((e) => ((lame = true), o.onError?.(e)))
      prize = bring(stage.catch(() => {}))
      return Promise.all([stage.catch(() => {}), prize])
    }
    const actor = o.hero(), self = p.track.body && !o.bare ? o.self?.() : undefined
    let dressed = false
    const stage = import('./live').then(async (m) => {
      if (off) return
      const on = stageOf(m, p)
      if (p.track.body) on.full = true
      layout(performance.now())
      if (self) {
        // Сначала герой без вещи; вещь приехала раньше него — он уже не нужен.
        const first = await Promise.race([self.catch(() => null), actor])
        void actor.then(async (a) => (off ? a.dispose() : dressed ? await live!.change(a) : undefined)).catch((e) => o.onError?.(e))
        if (off || !first) return first?.dispose()
        dressed = true
        return void (await stageOf(m, p).wear(first))
      }
      const a = await actor
      if (!p.track.body) await rest()
      await act?.quiet()
      if (off) return a.dispose()
      // Холст за это время мог смениться: видеокарта сбросила прежний.
      await stageOf(m, p).wear(a)
    })
    stage.catch((e) => ((lame = true), o.onError?.(e)))
    return stage.catch(() => {})
  }
  function bring(after: Promise<unknown>): Promise<Prize | null> {
    const b = o.blows!
    return Promise.all([b.thing(), import('./prize'), after]).then(async ([thing, m]) => {
      if (!thing) return null
      await act?.quiet()
      if (off || !live || lame) return thing.dispose(), null
      const x = new m.Prize(thing, (b.tones ?? TONES)[b.rank()] ?? '#ffffff')
      await live.show(x)
      return x
    }).catch((e) => (o.onError?.(e), null))
  }
  /** The scene under the hand: built once for a chest, and once more for each next one of a row. */
  function play(now: number, land = 0) {
    act = new Act({
      p: pack!, film: film as Film, box, layer, audio: o.audio === null ? null : (o.audio ?? context()), volume: o.volume ?? 0.8,
      picture: () => (typeof o.picture === 'function' ? o.picture() : o.picture),
      live: () => (lame ? null : live), prize, sure: () => sure, go, mute: (ms) => sound?.hush(ms),
      fall: (why) => fall(why, true),
      shade: (k) => void (shade.style.opacity = String(k)),
      named: () => void (named || ((named = true), o.onNamed?.())),
    }, { ...o.blows!, onWorn: () => (look(EMPTY_MS), o.blows!.onWorn?.()) }, now, land)
  }
  function next(n: Next): boolean {
    if (off || failed || !act || !film || !live || lame) return false
    const mine = ++turn, stage = live
    act.dispose()
    shade.style.opacity = '0'
    o = { ...o, ...n, known: n.known, picture: n.picture }
    learn(mine)
    named = burst = hurry = false
    clearTimeout(guard)
    missed = looks = saved = 0
    due = -1
    patience = new Patience()
    stood = stuck = 0
    Object.assign(stage, { prize: null, shine: 0 })
    stage.canvas.style.visibility = 'hidden'
    sound?.again()
    clock = performance.now()
    last = clock
    go(film.has('wait2') ? 'wait2' : 'wait0')
    prize = bring(Promise.resolve())
    play(clock)
    return true
  }
  const nap = (ms: number) => new Promise<void>((ok) => setTimeout(ok, Math.max(0, ms)))
  const start = async () => {
    // Лучший ролик, который эта машина на деле раскодировала: обещаниям браузера верим только до первого кадра.
    /** Плёнка готова — true, на этой связи не успеет — false. */
    const take = async (first: string, slow = false): Promise<Film | null> => {
      for (;;) {
        const got = await alive(preload(o.base, o.id, o.small, { bare: o.bare, press: first, slow }))
        if (off || failed) return null
        if (got.lag > IDLE_S && !slow) return null
        if (got.how === 'tape') {
          tape = new Tape(got.pack, o.base + got.cut.src)
          await tape.ready()
          return off || failed ? null : tape
        }
        const x = await boxOf(o.base, o.id), own = x.primed
        x.primed = undefined
        const same = own?.file === got.file && first === 'wait0'
        if (!same) own?.reel.dispose()
        const reel = same ? own!.reel : new Reel(got.pack, got.cut, got.file!, (from) => lighter(o.base, o.id, got.cut, from))
        try {
          await reel.open(first)
          if (off || failed) return reel.dispose(), null
          return reel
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
    const hand = !!o.blows && !o.bare && ['wait0', 'boom'].every((n) => p.segs.some((s) => s.name === n))
    if (hand) again = false
    story = hand && storyFirst(p, !!o.short, !!o.blows!.weak)
    const first = o.bare ? burstOf(p).name : story ? 'intro' : hand ? 'wait0' : again ? (sure ? 'charge' : 'wait2') : 'intro'
    // The prize is there from the first frame: nothing to show until it is known. A film with a playing hero starts with him alone.
    if (whole && !hand && !(p.track.body && o.self)) await o.known
    if (off) return
    handed = hand && !story
    if (handed) return void cast(p), byHand(p, take)
    const waitedFrom = whole ? performance.now() : born
    const stage = cast(p)
    film = await Promise.race([take(first), nap(IDLE_S * 1000 - (performance.now() - waitedFrom)).then(() => null)])
    if (off) return
    // Сборку героя первый кадр не ждёт: до взрыва ещё вход и удары. A film from the burst has nothing before it.
    if (hand) await Promise.race([Promise.all([sound!.ready, stage]), nap((o.blows!.weak ? READY_WEAK_MS : READY_MS) - (performance.now() - born))])
    else if (o.bare || whole) await Promise.race([Promise.all([sound!.ready, stage]), nap(3000)])
    else await Promise.race([sound!.ready, nap(TRACK_MS)])
    if (off) return
    if (!film) return fall(new Error('ролик не успевает'), true)
    skipTo = burstOf(p).count / p.fps
    move.prepend((film as Film).canvas, layer)
    hits = o.bare ? steps.length : again ? steps.indexOf('charge') + (first === 'charge' ? 1 : 0) : 0
    last = since = clock = performance.now()
    if (hand) hits = steps.length
    patience = new Patience(Math.max(0, (last - waitedFrom) / 1000 - 1))
    go(first)
    rolling = true
    if (hand) {
      layout(last)
      if (!story) play(last)
      box.style.visibility = ''
    }
    if (hand) (shown = true), tellShown()
    raf = requestAnimationFrame(loop)
  }
  /**
   * The chest under the hand is there at once: its picture grows out of the window, lands, and takes the blows. The film comes when it
   * comes and slides under them (cover.ts); by the last blow it is not here — the opening ends without it, but it ends.
   */
  async function byHand(p: Pack, take: (first: string, slow: boolean) => Promise<Film | null>) {
    const scene = new Cover(p, `${o.base}${o.id}-1.jpg`, `${o.base}${o.id}-0.jpg`, o.base + p.poster, markOf(p))
    void take('wait0', true).then((f) => (f ? (off || failed ? f.dispose() : scene.give(f)) : scene.settle()), (e) => (scene.settle(), o.onError?.(e)))
    await Promise.race([scene.ready().catch(() => {}), nap(FRONT_MS)])
    if (off || failed) return
    film = scene
    skipTo = burstOf(p).count / p.fps
    move.prepend(scene.canvas, shade, layer)
    hits = steps.length
    last = since = clock = performance.now()
    patience = new Patience()
    go('wait0')
    rolling = true
    layout(last)
    box.style.visibility = ''
    shown = true
    // The blows are taken from the first moment, while it still grows: the hand waits for nothing.
    play(last, LAND_MS)
    for (; early > 0; early--) act!.press(last)
    raf = requestAnimationFrame(loop)
    await grow(p)
  }
  /** Out of the chest in the window: at the first moment the two chests are one. */
  async function grow(p: Pack) {
    const f = o.from, w = box.clientWidth, h = box.clientHeight, at = markOf(p), cut = p.cuts[0]!, k = Math.max(w / cut.w, h / cut.h), fw = cut.w * k, fh = cut.h * k
    const x = at.x * fw - Math.min(fw - w, Math.max(0, focus * fw - w / 2)), y = at.y * fh - (fh - h) / 2, cw = at.w * fw, ch = at.h * fh, r = box.getBoundingClientRect()
    const s = f ? Math.min(1, f.h / ch) : 0.6, dx = f ? f.x + f.w / 2 - r.left - x : 0, dy = f ? f.y + f.h / 2 - r.top - y : 0
    const edge = (n: number) => `inset(${Math.max(0, y - ch * n).toFixed(1)}px ${Math.max(0, w - x - cw * n).toFixed(1)}px ${Math.max(0, h - y - ch * n).toFixed(1)}px ${Math.max(0, x - cw * n).toFixed(1)}px)`
    const a = box.animate(
      [
        { transformOrigin: `${x}px ${y}px`, transform: `translate(${dx}px,${dy}px) scale(${s})`, clipPath: edge(0.62), opacity: f ? 1 : 0 },
        { transformOrigin: `${x}px ${y}px`, transform: 'none', clipPath: 'inset(0px 0px 0px 0px)', opacity: 1 },
      ],
      { duration: GROW_MS, easing: 'cubic-bezier(.3,.1,.1,1)' },
    )
    await Promise.race([a.finished.catch(() => {}), nap(GROW_MS + 200)])
    if (!off) tellShown()
  }
  function close() {
    if (off) return
    off = true
    clearInterval(watch)
    act?.dispose()
    clearTimeout(guard)
    rested?.()
    calm(150)
    // Машина не успевала за роликом — следующему сундуку даём лёгкий.
    const reel = film instanceof Cover ? film.film : film
    if (reel instanceof Reel && reel.behind > 1) tired()
    const went = reel instanceof Reel ? reel.went : null
    if (went) o.onWent?.(went)
    void packs.get(o.base + o.id)?.then((x) => (x.busy = undefined), () => {})
    document.removeEventListener('visibilitychange', seen)
    removeEventListener('pointerdown', touched, true)
    removeEventListener('keydown', touched, true)
    cancelAnimationFrame(raf)
    unveil()
    film?.dispose()
    tape?.dispose()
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
    hit, skip, next,
    get named() { return named },
    dispose: close,
  }
}
