import { useSyncExternalStore } from 'react'
import { frameSeen } from './strain'

/**
 * Один выключатель жизни окна: кадры, бесконечные CSS-циклы и таймеры слушают его, а не решают каждый за себя.
 *
 * Четыре хода (`Pace`):
 *  - `full`  — человек трогает окно (мышь, клавиши, колесо): всё 60 раз в секунду и чаще, как даёт монитор;
 *  - `calm`  — `CALM_MS` без рук: тот же вид, но всё шевелится в одном такте, 30 раз в секунду. Окно собирается
 *              заново вдвое реже, а нагрузка вдвое меньше (24.12.2026: 36–43 % ядра → 17–22 %). Дорого не то, что
 *              движется, а то, что окно собирается ради каждого движения отдельно;
 *  - `still` — минута без рук или окно без фокуса: картинка стоит, часы и списки (liveInterval) молчат;
 *  - `away`  — окна не видно, поверх идёт игра или оно минуту без фокуса: не тикает ничего, кроме `awakeInterval`.
 *
 * Жалоба игрока 25.09.2026: «месяц назад 100+ FPS, сейчас не больше 50» — окно рисовало лобби поверх идущей игры.
 * 09.12.2026: «Millida Test» 47 минут держал 111 % CPU на Mac, пока окно просто стояло открытым.
 * Пока в лаунчере работают руками, он живой и при запущенной игре: Minecraft без фокуса сам сбрасывает кадры.
 *
 * Модуль ничего не знает о лаунчере: игру, фокус и видимость окна ему сообщает renderGateInit.ts. Поэтому таймер или
 * такт отсюда может взять любой модуль, не притянув за собой полприложения.
 */
export type Pace = 'full' | 'calm' | 'still' | 'away'

interface GateState {
  hidden: boolean
  /** Окно показано нативно (трей прячет окно без visibilitychange). */
  shown: boolean
  focused: boolean
  game: boolean
  /** Глушить и без игры, когда окно без фокуса (Linux: WebKitGTK жжёт ядро, issues #36, #39; с 09.12.2026 — везде на ПК). */
  blurQuiet?: boolean
  /** Окно в фокусе, но к нему давно не прикасались: мышь, клавиши, колесо — молчат `IDLE_MS`. */
  idle?: boolean
  /** Руки ушли с окна только что: `CALM_MS` тишины. */
  calm?: boolean
  /** Окно без фокуса дольше `COVERED_MS`: человек занят другим. */
  covered?: boolean
  /** A scene plays to its end without the focus: a chest that has been opened. */
  through?: boolean
}

export const CALM_MS = 3_000
/** Нажал — жди движения: сундук, раскрытие плитки и показ награды доигрывают на полном ходу. */
export const ACT_MS = 10_000
export const IDLE_MS = 60_000
export const COVERED_MS = 60_000

/** WebKitGTK (Linux): окно без фокуса не должно рисовать вовсе. */
export function isLinuxDesktop() {
  if (typeof navigator === 'undefined') return false
  return /Linux/i.test(navigator.userAgent) && !/Android/i.test(navigator.userAgent)
}

const state: GateState = {
  hidden: typeof document !== 'undefined' ? document.hidden : false,
  shown: true,
  focused: true,
  game: false,
  blurQuiet: isLinuxDesktop(),
  idle: false,
  calm: false,
  covered: false,
  through: false,
}

export function paceFor(s: GateState): Pace {
  if (s.hidden || !s.shown || (!s.focused && (s.game || s.covered))) return 'away'
  if (s.idle || (s.blurQuiet && !s.focused && !s.through)) return 'still'
  return s.calm ? 'calm' : 'full'
}
export const quietFor = (s: GateState) => paceFor(s) === 'still' || paceFor(s) === 'away'

let pace = paceFor(state)
/** Сколько сцен просят полный ход без рук: сундук открывается сам, и на его кульминации рука уже лежит спокойно. */
let smooth = 0
const subs = new Set<() => void>()

function update(patch: Partial<GateState>) {
  Object.assign(state, patch)
  const asked = paceFor(state)
  const next = asked === 'calm' && smooth > 0 ? 'full' : asked
  if (next === pace) return
  const wasQuiet = !renderLive()
  const wasAway = pace === 'away'
  pace = next
  const quiet = !renderLive()
  if (typeof document !== 'undefined') document.documentElement.classList.toggle('m-quiet', quiet)
  if (!quiet) wakeLoops()
  syncLoops()
  if (!quiet) flushParked()
  if (wasQuiet !== quiet) holdVideos(quiet)
  watchFrames()
  if (wasAway !== (pace === 'away')) paceTimers()
  // Полный ход и такт для подписчиков одно и то же: окно живое. Зовём их, только когда оно замерло или ожило.
  if (wasQuiet !== quiet) subs.forEach((f) => f())
}

/**
 * Полный ход, пока сцена играет сама: открытие сундука, показ награды. Вернёт отпускание.
 * Не для фона: снег, волна и персонаж в покое обязаны идти в общем такте.
 */
export function keepSmooth(): () => void {
  smooth++
  feedStopped()
  update({})
  let held = true
  return () => {
    if (!held) return
    held = false
    smooth--
    update({})
  }
}

let throughs = 0
/**
 * The scene plays to its end while the window is visible, focused or not: a click on the chat of another monitor froze an opened
 * chest without its prize (25.12.2026). With the game on top or a minute without the focus the window stops as always.
 */
export function playThrough(): () => void {
  throughs++
  update({ through: true })
  let held = true
  return () => {
    if (!held) return
    held = false
    update({ through: --throughs > 0 })
  }
}

/**
 * Сцена во всё окно (сундук, показ награды): она на полном ходу, а всё под ней — фон, снег, персонаж, плитки —
 * стоит, его не видно. Вернёт отпускание. Фоновые циклы спрашивают `backdropLive()`, CSS-циклы вне `root` держит шлюз.
 */
let stage: Element | null = null
export function takeStage(root: Element): () => void {
  const release = keepSmooth()
  const was = stage
  stage = root
  syncLoops()
  subs.forEach((f) => f())
  let on = true
  return () => {
    if (!on) return
    on = false
    release()
    if (stage === root) stage = was
    syncLoops()
    subs.forEach((f) => f())
  }
}
/** Сцена во всё окно идёт: сундук открывается сам, рука уже лежит — но это не простой (idle.ts). */
export const stageTaken = () => !!stage
/** Можно ли рисовать фон-волну, снег, персонажа лобби: окно живое, и сцена во всё окно их не закрыла. `el` внутри сцены живёт с ней. */
export const backdropLive = (el?: Element | null) => renderLive() && (!stage || (!!el && stage.contains(el)))

/**
 * Кадры анимаций — только пока окно живое. Каждый цикл на requestAnimationFrame (фон лобби, снег, витрины, 3D)
 * в тишине паркуется и продолжается с того же места, когда окно оживает: так не нужно, чтобы каждый экран
 * помнил про паузу сам, и новый цикл не забудет её. В такте (`calm`) все они идут одним кадром на двоих.
 */
interface Ticket {
  cb: FrameRequestCallback
  at: number
  /** Номер у браузера; нет — кадр ждёт такта или пробуждения окна. */
  native?: number
  /** Просил такт, а не кадр монитора: в покое и под рукой идёт 30 раз в секунду. */
  slow?: boolean
  /** Фигура, фон, витрина эффектов: пока едет лента, ждёт. */
  scenery?: boolean
}
const FIRST_TICKET = 1_000_000_000
const tickets = new Map<number, Ticket>()
let lastTicket = FIRST_TICKET
let lastFrame = 0
/** Окно на виду, а кадров нет дольше этого — браузер про него забыл. */
const FRAMES_LOST_MS = 500
/** Пауза перед следующим тактом: 60 Гц → 30 кадров/с, 144 Гц → 36. Спящий таймер дешевле пустых кадров монитора. */
const BEAT_WAIT_MS = 24
const SLOW_BEAT_MS = 50
let nativeRaf: ((cb: FrameRequestCallback) => number) | null = null
let nativeCancel: ((id: number) => void) | null = null
let beatWaits = false
let lastBeat = 0

/**
 * Лента едет: фигура, фон и живые эффекты на карточках ждут на любом экране, кадр целиком достаётся ленте. WebKit собирает окно заново на каждый
 * их кадр, и в магазине фигура с фоном брали три четверти прокрутки (24.12.2026). Решает это одно место, сцены про
 * прокрутку не знают: их кадр просто не приходит, а потом приходит — с того же места.
 */
export const FEED_REST_MS = 200
let feedRides = false
let scrolledAt = -FEED_REST_MS
const waitsFeed = (t: Ticket) => feedRides && !!t.scenery

function feedMoved(e: Event) {
  // Длинная строка в поле ввода тоже шлёт прокрутку.
  if ((e.target as Element | null)?.matches?.('input, textarea')) return
  const now = performance.now()
  // Одно событие — прыжок к месту (открыли экран, вернули прокрутку), едет лента со второго.
  const again = now - scrolledAt < FEED_REST_MS
  scrolledAt = now
  // Сундук, награда: сцена играет сама, прокрутка её не держит.
  if (feedRides || !again || pace !== 'full' || smooth) return
  feedRides = true
  setTimeout(feedRest, FEED_REST_MS)
}

function feedRest() {
  if (!feedRides) return
  const left = scrolledAt + FEED_REST_MS - performance.now()
  if (left > 0) setTimeout(feedRest, left)
  else feedStopped()
}

function feedStopped() {
  if (!feedRides) return
  feedRides = false
  if (renderLive()) flushParked()
}
/** Стоят ли сейчас фигура и фон из-за прокрутки. */
export const feedMoving = () => feedRides

function armBeat() {
  if (beatWaits) return
  beatWaits = true
  setTimeout(() => {
    // Без шлюза (окно оверлея) такт берёт кадр у браузера напрямую.
    if (nativeRaf) nativeRaf(beat)
    else requestAnimationFrame(beat)
  }, BEAT_WAIT_MS)
}

function beat(ts: number) {
  beatWaits = false
  lastFrame = performance.now()
  if (!renderLive()) return
  // После паузы цикл продолжает с места, а не прыгает на пропущенное время.
  const gap = lastBeat ? ts - lastBeat : 0
  const dt = Math.min(100, gap)
  // Такт сам медленнее монитора: до пятидесяти миллисекунд это он, дальше — видеокарта не успевает.
  // Под рукой те же кадры уже сосчитал подряд идущий цикл: дважды — и три секунды становятся полутора.
  if (gap && !smooth && countedTs < lastBeat) frameSeen(gap > SLOW_BEAT_MS ? gap : 1000 / 60, performance.now())
  lastBeat = ts
  if (pace === 'calm') stepLoops(dt)
  for (const [id, t] of [...tickets]) {
    if (t.native !== undefined || waitsFeed(t)) continue
    // Один сломанный цикл не останавливает остальные.
    try {
      run(id, ts)
    } catch (e) {
      console.error('[beat]', e)
    }
  }
  if (beatNeeded()) armBeat()
  else lastBeat = 0
}

/** Есть ли кому тикать: такт без дела не заводится, и окно спит по-настоящему. */
function beatNeeded() {
  if (!renderLive()) return false
  if (pace === 'calm' && held.size) return true
  for (const t of tickets.values()) if ((t.slow || pace === 'calm') && !waitsFeed(t)) return true
  return false
}

/**
 * Как requestAnimationFrame, но на ближайший такт: для того, что шевелится само — герой в покое, снег, волна.
 * Под рукой окно идёт с частотой монитора, а они остаются на 30: разницы не видно, нагрузка вдвое меньше.
 */
export function requestBeat(cb: FrameRequestCallback): number {
  const id = ++lastTicket
  tickets.set(id, { cb, at: performance.now(), slow: true, scenery: true })
  if (renderLive() && !feedRides) armBeat()
  return id
}
export const cancelBeat = (id: number) => void tickets.delete(id)

/** Кадр монитора для фигуры, фона и витрины эффектов: как requestAnimationFrame, но, пока едет лента, ждёт. Отменяет cancelAnimationFrame. */
export function requestSceneryFrame(cb: FrameRequestCallback): number {
  // Окно оверлея живёт без шлюза, ленты в нём нет.
  return nativeRaf ? askFrame({ cb, at: performance.now(), scenery: true }) : requestAnimationFrame(cb)
}

function askFrame(t: Ticket): number {
  const id = ++lastTicket
  tickets.set(id, t)
  if (waitsFeed(t)) return id
  if (pace === 'full') ask(id, t)
  else if (pace === 'calm') armBeat()
  return id
}

function flushParked() {
  lastBeat = 0
  if (beatNeeded()) armBeat()
  if (pace === 'calm') return
  for (const [id, t] of tickets) if (t.native === undefined && !t.slow && !waitsFeed(t)) ask(id, t)
}

function ask(id: number, t: Ticket) {
  // Попросили сразу после прошлого кадра — цикл идёт подряд, и время до следующего кадра говорит, успевает ли видеокарта.
  if (performance.now() - frameAt < CHAIN_MS) chained = true
  t.native = nativeRaf!((ts) => {
    countFrame(ts)
    run(id, ts)
  })
}

/** Кадр собирается быстрее: просьба, что пришла позже, — новый цикл, а не продолжение прошлого. */
const CHAIN_MS = 8
let frameTs = 0
let frameAt = Number.NEGATIVE_INFINITY
let chained = false
/** Последний кадр, что сосчитал countFrame. */
let countedTs = Number.NEGATIVE_INFINITY
function countFrame(ts: number) {
  if (ts === frameTs) return
  const now = performance.now()
  // Сундук и награда играют сами: посреди сцены окно не разгружается и не возвращается, герой дёрнулся бы на призе.
  if (chained && pace === 'full' && !smooth) {
    frameSeen(ts - frameTs, now)
    countedTs = ts
  }
  frameTs = ts
  frameAt = now
  chained = false
}

function run(id: number, ts: number) {
  const t = tickets.get(id)
  if (!t) return
  tickets.delete(id)
  lastFrame = performance.now()
  t.cb(ts)
}

/**
 * Бесконечные CSS-циклы (огоньки, дрейф света, покачивание). Короткие появления (экран, картинка, окно) идут
 * своим ходом всегда: пауза ловила их на полпрозрачном кадре, и страница без фокуса оставалась блёклой (16.12).
 * Держим скоростью 0, а не `pause()`: после `pause()`/`play()` браузер перестаёт слушать `animation-play-state`,
 * и цикл, ушедший за край экрана (`data-off`), больше не останавливался никогда.
 */
interface HeldLoop {
  rate: number
  time: number
  /** Идёт в такте; остановленный своим стилем (за краем экрана, под курсором) ждёт стиль, а не нас. */
  on: boolean
  /** Раз в сколько тактов двигать. Цикл из ступеней (`steps`) меняется пару раз в секунду, а каждая запись времени
   *  перерисовывает его элемент: 90 лишних перерисовок в секунду в спокойном лобби. */
  every: number
}
const held = new Map<Animation, HeldLoop>()
/** Раз в столько тактов перечитываем, кто ещё идёт: спросить состояние цикла значит пересчитать стили страницы. */
const RECOUNT_BEATS = 30
const STEPPED_BEATS = 4
let beats = 0

const targetOf = (a: Animation) => (a.effect as KeyframeEffect | null)?.target ?? null
/**
 * Цикл ушёл: элемент сняли со страницы или спрятали. Запись времени в такую анимацию оживляет её — браузер ставит её на
 * паузу и держит до конца жизни окна вместе с элементом и всем снятым экраном (24.12.2026: магазин, открытый в покое,
 * оставлял так до 2 600 узлов на заход). `cancel()` отпускает.
 */
function letGo(a: Animation) {
  held.delete(a)
  a.cancel()
}
const gone = (a: Animation) => !targetOf(a)?.isConnected
const cancelled = (e: AnimationEvent) => {
  // Старшая первой: стиль мог уже завести на том же элементе новую с тем же именем.
  for (const a of held.keys())
    if (targetOf(a) === e.target && (a as CSSAnimation).animationName === e.animationName && ((a.effect as KeyframeEffect).pseudoElement ?? '') === e.pseudoElement) return letGo(a)
}
/** Цикл под сценой во всё окно: стоит, даже когда окно на полном ходу. */
const behind = (a: Animation) => !!stage && !stage.contains(targetOf(a))

/** Где цикл: `e` — сам элемент, `b` и `a` — его ::before и ::after. */
const markOf = (a: Animation) => {
  const pseudo = (a.effect as KeyframeEffect | null)?.pseudoElement
  return pseudo === '::before' ? 'b' : pseudo === '::after' ? 'a' : pseudo ? '' : 'e'
}

const LAYERED = ['transform', 'translate', 'rotate', 'scale', 'opacity', 'filter']
/**
 * Свой слой на видеокарте. Идущий цикл браузер держит на слое сам, а стоящий кладёт обратно в страницу, и каждый такт
 * перерисовывал бы её. Метка `data-held` (styles/01-base.css) оставляет слой: `e` — сам элемент, `b`/`a` — его псевдо.
 */
function layer(a: Animation, on: boolean) {
  const effect = a.effect as KeyframeEffect | null
  const el = effect?.target
  if (!(el instanceof HTMLElement || el instanceof SVGElement)) return
  if (on && !effect!.getKeyframes().some((k) => LAYERED.some((p) => p in k))) return
  const mark = markOf(a)
  if (!mark) return
  const marks = new Set((el.dataset.held ?? '').split(' ').filter(Boolean))
  if (on) marks.add(mark)
  else marks.delete(mark)
  if (marks.size) el.dataset.held = [...marks].join(' ')
  else delete el.dataset.held
}

/**
 * Тишина: циклы стоят на паузе стилем (`data-still`, styles/01-base.css). Одной скорости 0 мало — для WebKit такой цикл
 * идёт, и окно позади других пересчитывало стили на каждый кадр монитора: 5–7 % процессора ни на что (25.12.2026).
 * Именно стилем, а не `pause()`: после неё цикл перестал бы слушаться `data-off`.
 */
const stilled = new Set<HTMLElement | SVGElement>()
function stillLoops() {
  const marks = new Map<HTMLElement | SVGElement, Set<string>>()
  for (const a of held.keys()) {
    const el = targetOf(a)
    if (!(el instanceof HTMLElement || el instanceof SVGElement)) continue
    marks.set(el, (marks.get(el) ?? new Set()).add(markOf(a)))
  }
  for (const [el, own] of marks) {
    // Появление на том же элементе доигрывает само: пауза поймала бы его на полпрозрачном кадре.
    for (const a of el.getAnimations({ subtree: true })) if (targetOf(a) === el && !held.has(a) && a.playState === 'running') own.delete(markOf(a))
    own.delete('')
    if (!own.size) continue
    el.dataset.still = [...own].join(' ')
    stilled.add(el)
  }
}
function wakeLoops() {
  for (const el of stilled) delete el.dataset.still
  stilled.clear()
}

function holdOne(a: Animation) {
  if (held.has(a) || a.playState !== 'running' || a.playbackRate === 0) return
  if (pace === 'full' && !behind(a)) return
  if (a.effect?.getComputedTiming().iterations !== Infinity) return
  const stepped = (a.effect as KeyframeEffect).getKeyframes?.().every((k) => /^step/.test(k.easing ?? ''))
  held.set(a, { rate: a.playbackRate, time: Number(a.currentTime ?? 0), on: true, every: stepped ? STEPPED_BEATS : 1 })
}

/** Сначала прочитать всех, потом менять: чтение после записи заставляло считать стили заново на каждый цикл. */
function hold(list: Animation[]) {
  const before = held.size
  const fresh = list.filter((a) => (holdOne(a), held.has(a) && a.playbackRate !== 0))
  for (const a of fresh) {
    a.updatePlaybackRate(0)
    layer(a, true)
  }
  if (held.size > before && pace === 'calm') armBeat()
  if (!renderLive()) stillLoops()
}

const started = (e: Event) => {
  // Окно без рук такта не ведёт: экран, что ушёл сам, отпускаем, когда пришёл следующий.
  for (const a of [...held.keys()]) if (gone(a)) letGo(a)
  if (e.target instanceof Element) hold(e.target.getAnimations({ subtree: true }))
}

function syncLoops() {
  if (typeof document === 'undefined' || typeof document.getAnimations !== 'function') return
  for (const [a, h] of [...held]) {
    if (gone(a)) {
      letGo(a)
      continue
    }
    if (pace !== 'full' || behind(a)) continue
    a.updatePlaybackRate(h.rate)
    layer(a, false)
    held.delete(a)
  }
  beats = 0
  document.removeEventListener('animationstart', started, true)
  document.removeEventListener('animationcancel', cancelled, true)
  if (pace === 'full' && !stage) return
  // экран, открытый в тишине, приносит новые циклы: браузер сам говорит о каждом
  document.addEventListener('animationstart', started, true)
  document.addEventListener('animationcancel', cancelled, true)
  hold(document.getAnimations())
}

function recountLoops() {
  for (const [a, h] of [...held]) {
    // Элемент ушёл со страницы или стиль снял анимацию — цикл больше не наш.
    if (gone(a)) letGo(a)
    else if (a.playState === 'idle' || a.playState === 'finished') held.delete(a)
    else h.on = a.playState === 'running' && !behind(a)
  }
}

function stepLoops(dt: number) {
  const beatNo = beats++
  if (beatNo % RECOUNT_BEATS === 0) recountLoops()
  for (const [a, h] of [...held]) {
    if (gone(a)) {
      letGo(a)
      continue
    }
    if (!h.on) continue
    h.time += dt * h.rate
    if (beatNo % h.every === 0) a.currentTime = h.time
  }
}

/**
 * Немые ролики обложек. Каждый их кадр собирает окно заново, и в спрятанном окне один ролик держал видеокарту
 * на 3,5 % (24.12.2026). Со звуком и из звонка (`srcObject`) не трогаем: их человек слушает и без окна.
 */
const heldVideos = new Set<HTMLVideoElement>()
const decor = (v: HTMLVideoElement) => v.muted && !v.srcObject
const played = (e: Event) => {
  if (renderLive() || !(e.target instanceof HTMLVideoElement) || !decor(e.target)) return
  heldVideos.add(e.target)
  e.target.pause()
}

function holdVideos(on: boolean) {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return
  document.removeEventListener('play', played, true)
  if (on) {
    document.addEventListener('play', played, true)
    for (const v of document.querySelectorAll('video')) {
      if (v.paused || !decor(v)) continue
      heldVideos.add(v)
      v.pause()
    }
    return
  }
  for (const v of heldVideos) if (v.isConnected) void v.play().catch(() => {})
  heldVideos.clear()
}

export function gateAnimationFrames(w: Window = window) {
  if (nativeRaf) return
  nativeRaf = w.requestAnimationFrame.bind(w)
  nativeCancel = w.cancelAnimationFrame.bind(w)
  w.requestAnimationFrame = (cb: FrameRequestCallback) => askFrame({ cb, at: performance.now() })
  w.cancelAnimationFrame = (id: number) => {
    if (id < FIRST_TICKET) return nativeCancel!(id)
    const t = tickets.get(id)
    tickets.delete(id)
    if (t?.native !== undefined) nativeCancel!(t.native)
  }
}

/**
 * WebKit (macOS) переставал давать кадры окну, которое постояло под другим окном: фон оставался пустым, фигура и
 * отложенные блоки магазина не появлялись вовсе (23.12.2026). Кадр, которого нет полсекунды, исполняем сами.
 */
export function rescueFrames(now = performance.now()) {
  if (!renderLive() || now - lastFrame < FRAMES_LOST_MS) return
  for (const [id, t] of [...tickets]) {
    if (now - t.at < FRAMES_LOST_MS || waitsFeed(t)) continue
    if (t.native !== undefined) nativeCancel?.(t.native)
    run(id, now)
  }
}

/** Кадры теряет только WebKit: сторож тикает на нём и только пока окно живое. */
export const webkit = () => typeof navigator !== 'undefined' && /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Edg/.test(navigator.userAgent)
let framesTimer = 0
function watchFrames() {
  if (!ready || !webkit()) return
  if (!renderLive()) {
    window.clearInterval(framesTimer)
    framesTimer = 0
  } else if (!framesTimer) framesTimer = window.setInterval(() => rescueFrames(), FRAMES_LOST_MS)
}

/**
 * Повторяющиеся таймеры. Любой `setInterval` окна в `away` не тикает вовсе, а не просыпается проверить, не пора ли:
 * опрос списков, приглашений и цен ждёт человека. Вернулся — пропустившие свой срок тикают по одному, без залпа
 * запросов, и дальше по расписанию. Что обязано идти и без окна (звонок, очередь в комнату, удар присутствия), берёт
 * `awakeInterval`: решение видно в коде, а не получается само собой.
 */
interface HeldTimer {
  run: () => void
  ms: number
  /** Период, пока окна не видно; 0 — не тикает. */
  awayMs: number
  last: number
  /** Период, с которым тикает сейчас; 0 — стоит. */
  now: number
  native: number
}
const FIRST_TIMER = 2_000_000_000
const timers = new Map<number, HeldTimer>()
let lastTimer = FIRST_TIMER
/** Сколько ждать между таймерами, которые догоняют пропущенное. */
const CATCH_UP_GAP_MS = 60
type TimerId = ReturnType<typeof setInterval>
let nativeInterval: ((f: () => void, ms: number) => number) | null = null
let nativeClearInterval: ((id: number) => void) | null = null

function paceTimer(t: HeldTimer) {
  const ms = pace === 'away' ? t.awayMs : Math.max(1, t.ms)
  if (ms === t.now) return
  if (t.now) nativeClearInterval!(t.native)
  t.now = ms
  if (!ms) return
  t.native = nativeInterval!(() => {
    t.last = Date.now()
    t.run()
  }, ms)
}

function addTimer(run: () => void, ms: number, awayMs: number): number {
  const id = ++lastTimer
  const t: HeldTimer = { run, ms, awayMs, last: Date.now(), now: 0, native: 0 }
  timers.set(id, t)
  paceTimer(t)
  return id
}

function paceTimers() {
  if (!nativeInterval) return
  let late = 0
  for (const [id, t] of timers) {
    paceTimer(t)
    if (pace === 'away' || Date.now() - t.last < t.ms) continue
    window.setTimeout(() => {
      if (!timers.has(id) || pace === 'away') return
      t.last = Date.now()
      t.run()
    }, ++late * CATCH_UP_GAP_MS)
  }
}

export function gateTimers(w: Window = window) {
  if (nativeInterval) return
  const clearTimer = w.clearTimeout.bind(w)
  nativeInterval = w.setInterval.bind(w) as (f: () => void, ms: number) => number
  nativeClearInterval = w.clearInterval.bind(w)
  const drop = (id: number | undefined, other: (id: number) => void) => {
    if (id === undefined) return
    const t = timers.get(id)
    if (!t) return other(id)
    if (t.now) nativeClearInterval!(t.native)
    timers.delete(id)
  }
  w.setInterval = ((f: TimerHandler, ms = 0, ...a: unknown[]) => addTimer(() => void (typeof f === 'function' && f(...a)), ms, 0)) as typeof w.setInterval
  w.clearInterval = (id) => drop(id as number | undefined, nativeClearInterval!)
  // Номера таймеров у браузера общие, и часть кода гасит интервал через clearTimeout.
  w.clearTimeout = (id) => drop(id as number | undefined, clearTimer)
}

/**
 * Таймер, который идёт и в `away`; `awayMs` — реже, пока окна не видно. Только для того, что нельзя пропустить:
 * звонок, очередь, ожидание начатого человеком дела, удар присутствия. Гасит его обычный `clearInterval`.
 */
export function awakeInterval(fn: () => void, ms: number, awayMs = ms): TimerId {
  return nativeInterval ? (addTimer(fn, ms, awayMs) as unknown as TimerId) : setInterval(fn, ms)
}

let hands = Date.now()
/** Сколько окна никто не касался. Только читает часы: никого не будит и таймера не держит. */
export const untouchedMs = () => Date.now() - hands

/**
 * Руки на окне. Одно ожидание вместо проверки каждые пять секунд: касание только запоминает время, а ход меняет
 * будильник, поставленный на ближайший срок.
 */
function watchHands() {
  let last = performance.now()
  /** До этого мига ход полный. */
  let until = last + CALM_MS
  let left = last
  let alarm = 0
  const wait = () => {
    window.clearTimeout(alarm)
    alarm = 0
    const now = performance.now()
    const since = now - last
    const next: Partial<GateState> = { calm: now >= until, idle: since >= IDLE_MS, covered: !state.focused && now - left >= COVERED_MS }
    update(next)
    const due = [
      ...(next.calm ? [] : [until - now]),
      ...(next.idle ? [] : [IDLE_MS - since]),
      ...(state.focused || next.covered ? [] : [COVERED_MS - (now - left)]),
    ]
    if (due.length) alarm = window.setTimeout(wait, Math.max(50, Math.min(...due)))
  }
  const touch = (ms: number) => {
    last = performance.now()
    hands = Date.now()
    until = Math.max(until, last + ms)
    if (!state.calm && !state.idle && !state.covered) return
    left = last
    update({ calm: false, idle: false, covered: false })
    wait()
  }
  for (const ev of ['pointermove', 'wheel', 'touchmove'] as const) window.addEventListener(ev, () => touch(CALM_MS), { passive: true, capture: true })
  for (const ev of ['pointerdown', 'keydown', 'touchstart'] as const) window.addEventListener(ev, () => touch(ACT_MS), { passive: true, capture: true })
  focusMoved = (on) => {
    if (on === state.focused) return
    if (!on) left = performance.now()
    update({ focused: on, covered: false })
    if (on) touch(CALM_MS)
    wait()
  }
  wait()
}
let focusMoved = (on: boolean) => update({ focused: on })

/** Можно ли сейчас рисовать анимацию. */
export const renderLive = () => pace === 'full' || pace === 'calm'
export const windowPace = () => pace

/** Подписка на смену «рисуем / тихо / окна не видно». Возвращает отписку. */
export function onRenderGate(cb: () => void): () => void {
  subs.add(cb)
  return () => {
    subs.delete(cb)
  }
}

/** Хук: true — рисуем, false — окно не видно или игра поверх. */
export function useRenderLive(): boolean {
  return useSyncExternalStore(onRenderGate, renderLive, renderLive)
}

const open = () => backdropLive()
/** То же для витрин: под сценой во всё окно (сундук, награда) они стоят. */
export function useBackdropLive(): boolean {
  return useSyncExternalStore(onRenderGate, open, open)
}

/** Прокрутка любой ленты окна. Нажали — человек берёт фигуру или карточку: сцена оживает сразу. */
export function watchFeed(w: Window = window) {
  w.addEventListener('scroll', feedMoved, { passive: true, capture: true })
  w.addEventListener('pointerdown', feedStopped, { passive: true, capture: true })
}

let ready = false

/** Что изменилось вокруг окна: игра, видимость. Фокус — отдельно (`tellFocus`): от него ждут и «минуту в другом окне». */
export const tellGate = (patch: Partial<Pick<GateState, 'hidden' | 'shown' | 'game' | 'blurQuiet'>>) => update(patch)
export const tellFocus = (on: boolean) => focusMoved(on)

/** Вызывается один раз при старте окна лаунчера (не оверлея), после того как окно сказало о себе. */
export function startGate(now: Partial<GateState>) {
  if (ready || typeof window === 'undefined') return
  ready = true
  gateAnimationFrames()
  gateTimers()
  update(now)
  watchHands()
  watchFeed()
  watchFrames()
}

/** Только для тестов: ход без настоящего окна. */
export function _setGateForTest(patch: Partial<GateState>) {
  update(patch)
}
export function _setQuietForTest(on: boolean) {
  update({ idle: on })
}

/** Только для тестов. */
export function _resetRenderGate(patch: Partial<GateState> = {}) {
  Object.assign(state, { hidden: false, shown: true, focused: true, game: false, blurQuiet: false, idle: false, calm: false, covered: false }, patch)
  pace = paceFor(state)
  smooth = 0
  stage = null
  tickets.clear()
  beatWaits = false
  feedRides = false
  scrolledAt = -FEED_REST_MS
  countedTs = Number.NEGATIVE_INFINITY
}
