import type { PoseHookContext, SkinViewEngine } from '../../vendor/mine3d'
import { isTap } from '../../lib/heroTap'
import type { ClipId } from './clips'
import { Dance, type Playing } from './dance'
import { Feelings } from './feelings'
import { Gaze, type GazeOptions } from './gaze'
import { calling, listenPointer, pointer } from './interest'
import { Moods } from './moods'
import { apply, type Figure } from './rig'
import { Spin } from './spin'
import { Stroke } from './stroke'
import { Toy } from './toy'
import { wearing, type Worn } from './wear'

/**
 * Живой герой: крутится за рукой, сам возвращается, следит за курсором головой и плечами, тянется к тому, на что навели. Одна вещь на все места, где фигура стоит
 * крупно: лобби, магазин, «Мои вещи», кабинет скинов на сайте. Своих кадров и таймеров нет — живёт поправкой позы
 * движка (setPoseHook), поэтому в остановленной сцене не тратит ничего.
 */
export interface PetOptions {
  keepDragYaw?: boolean
  /** Радиан на точку: ход фигуры за рукой. */
  perPixel: number
  /** Куда фигура смотрит в покое. */
  home(): number
  /** Идёт сцена или клип: голову и чувства не трогаем. */
  busy?(): boolean
  /** Игрок позвал посреди чужого клипа: клип пора кончать, герой отвечает. */
  onCalled?(): void
  /** Фигуру ведёт сцена запуска: поворот считаем, но не ставим. */
  led?(): boolean
  gaze?: GazeOptions
  /** Что играет: под музыку герой кивает и танцует. */
  music?(): Playing | null
  /** Можно ли двигаться самому, без повода: выбор игрока и системы. */
  lively?(): boolean
  /** Правая рука пуста: от скуки можно достать меч. Не задано — меча здесь нет. */
  emptyHand?(): boolean
  /** Дальше этого клип корпус фигуры не разворачивает, рад. */
  steady?: number
  /** Облачко над головой: гладят — сердечко, обиделся — туча. */
  onMood?(mood: 'love' | 'angry' | 'happy'): void
  /** Начала или закончила двигаться сама: сцене нужны полные кадры. */
  onMoving?(moving: boolean): void
}

/** Крутится быстрее — голова своя, за курсором не следит. */
const BLUR = 1.2
/** Раскрутили на столько оборотов — кружится голова. */
const DIZZY = 2.6
/** Отвернулся: спина и край щеки. */
const AWAY = 2.5
/** Наряд сменился позже этого после поступка игрока — сменил его не он. */
const ACTED_MS = 4000
/** Облачко над головой — не чаще. */
const CLOUD_S = 4

type Pointer = { clientX: number; clientY: number; timeStamp: number }

export class Pet {
  private readonly engine: SkinViewEngine
  private readonly o: PetOptions
  private readonly spin: Spin
  private readonly gaze: Gaze
  private readonly moods = new Moods()
  private readonly feelings = new Feelings()
  private readonly hand = new Stroke()
  private readonly dance = new Dance()
  private readonly toy: Toy
  private outfit: readonly Worn[] | null = null
  private showed: ClipId | null = null
  private readonly born = performance.now()
  /** Крутит игрок: пока летит по инерции, не до чувств. Сам поворачивается — чувствам это не мешает. */
  private thrown = false
  private away = false
  private clock = 0
  private cloud = -CLOUD_S
  private readonly figure: Figure
  private press: { x: number; y: number; at: number } | null = null
  private moving = false
  private chosenYaw: number | null = null

  constructor(engine: SkinViewEngine, o: PetOptions) {
    this.engine = engine
    this.o = o
    this.figure = (engine as unknown as { playerObject: Figure }).playerObject
    this.spin = new Spin(o.home(), o.perPixel)
    this.gaze = new Gaze(o.gaze)
    this.toy = new Toy(engine)
    listenPointer()
    this.put()
  }

  /** Куда фигура повёрнута сейчас: сама или рукой. */
  get yaw(): number {
    return this.spin.yaw
  }
  get held(): boolean {
    return this.spin.held
  }

  /** Танцует, чувствует или крутится: чужим эмоциям и снимку сейчас не место. */
  get occupied(): boolean {
    return this.dance.on || this.feelings.busy || !this.spin.calm
  }

  /** Показать чувство: сценки одна за другой. */
  feel(...ids: ClipId[]): void {
    this.answer()
    this.feelings.play(...ids)
  }
  /** Заняться чем-нибудь от скуки. Ответ — занялся. */
  fuss(): boolean {
    if (this.occupied || this.called) return false
    this.feelings.fuss(this.o.emptyHand?.() ?? false)
    return true
  }
  /** Игрок на что-то показывает: сейчас не до своих дел. */
  get called(): boolean {
    const mood = calling()?.mood
    return mood === 'ready' || mood === 'want'
  }
  private answer(): void {
    if (this.o.busy?.() && !this.o.led?.()) this.o.onCalled?.()
  }
  /** Ткнули в героя там, где щелчок никуда не ведёт. */
  poke(): void {
    this.answer()
    const was = this.feelings.now
    this.feelings.poke()
    if (this.feelings.now === 'angry' && was !== 'angry') this.puff('angry')
  }
  /** Покрутиться самому: показать обновку. */
  twirl(): void {
    if (this.spin.held) return
    this.thrown = false
    this.spin.push(8.4)
    this.tell(true)
  }
  /** Наряд сменился: показал надетое, снял — пожал плечами. Наряд, который доехал сам (вход, сеть), — просто его вид. `rare` — такой вещью ещё и любуется. */
  wear(now: readonly Worn[], quiet = false, rare = false): void {
    const was = this.outfit
    this.outfit = now
    const his = pointer.acted > this.born && performance.now() - pointer.acted < ACTED_MS
    const show = was && his && !quiet ? wearing(was, now, this.showed) : null
    if (!show) return
    this.showed = show.clip
    this.feel(show.clip, ...(rare && show.clip !== 'admire' ? (['admire'] as const) : []))
    if (show.twirl) this.twirl()
  }
  /** Вещь куплена: радуется, оборачивается и разглядывает себя. */
  bought(): void {
    this.feel('joy', 'admire')
    this.twirl()
  }

  /** Сразу лицом: первый показ, выключенные движения, остановленная сцена. */
  put(): void {
    this.chosenYaw = null
    this.spin.put(this.o.home())
    this.engine.setPlayerYaw(this.spin.yaw)
    this.tell()
  }
  /** Кадров больше не будет: не застывать вполоборота. Ответ — пришлось довернуть. */
  rest(): boolean {
    if (this.spin.calm && !this.feelings.busy) return false
    this.feelings.reset()
    this.toy.step(null)
    this.put()
    return true
  }
  /** Поза сменилась: довернуться к ней самой. */
  turn(): void {
    this.chosenYaw = null
    this.spin.go()
    this.tell(true)
  }

  grab(e: Pointer): void {
    this.thrown = true
    this.press = { x: e.clientX, y: e.clientY, at: e.timeStamp }
    this.spin.grab(e.clientX, e.timeStamp)
    this.tell(true)
  }
  /** Ответ — ведёт ли рука фигуру. */
  drag(e: Pointer): boolean {
    if (!this.spin.held) return false
    this.spin.drag(e.clientX, e.timeStamp)
    if (!this.o.led?.()) this.engine.setPlayerYaw(this.spin.yaw)
    return true
  }
  /** Ответ — это был щелчок, а не кручение. */
  drop(e: Pointer): boolean {
    const from = this.press
    this.press = null
    const tapped = !!from && isTap(from, { x: e.clientX, y: e.clientY, at: e.timeStamp })
    if (this.o.keepDragYaw && this.spin.held && !tapped) {
      this.chosenYaw = this.spin.yaw
      this.spin.put(this.chosenYaw)
      this.spin.turns = 0
      this.tell()
    } else {
      this.spin.release(e.timeStamp)
    }
    return tapped
  }

  /** Кадр: после анимации, до отрисовки. */
  step(ctx: PoseHookContext): void {
    const dt = Math.min(0.15, Math.max(0, ctx.dt))
    this.clock += dt
    const led = !!this.o.led?.()
    if (this.feelings.sulking !== this.away) {
      this.away = !this.away
      this.spin.go()
    }
    const yaw = this.spin.step(dt, (this.chosenYaw ?? this.o.home()) + (this.away ? AWAY : 0))
    if (!led) this.engine.setPlayerYaw(yaw)
    const free = ctx.idle && !led && !this.o.busy?.() && !this.spin.held && !(this.thrown && Math.abs(this.spin.vel) > BLUR)
    if (this.spin.calm) this.thrown = false
    if (free && this.spin.turns > DIZZY) this.feelings.play('dizzy')
    if (free) this.spin.turns = 0
    const look = this.gaze.step(dt, ctx.head, ctx.camera, ctx.canvas, ctx.facing, free, this.feelings.eyes)
    const { x, y, r } = this.gaze.seen
    if (!led && this.called) this.answer()
    const near = !led && !this.spin.held && pointer.inside && Math.abs(pointer.x - x) < r * 1.35 && Math.abs(pointer.y - (y - r)) < r * 1.7
    if (this.hand.step(dt, pointer.x, near)) {
      this.answer()
      this.feelings.stroke()
      this.puff('love')
    }
    const base = this.moods.step(dt, free ? look.mood : null, look.side)
    const lively = this.o.lively?.() ?? true
    const calls = look.mood === 'ready' || look.mood === 'want'
    // Музыка важнее скуки, но не важнее того, что с героем делают и на что показывают.
    const danced = this.dance.step(dt, lively ? (this.o.music?.() ?? null) : null, free && !calls && !this.feelings.now)
    if (this.dance.stopped) this.feelings.play('shrug')
    const mood = this.feelings.step(dt, danced && !calls ? danced : base, free, !look.mood && !near && lively && !danced, this.o.emptyHand?.() ?? false)
    if (this.o.steady !== undefined && !ctx.idle) ctx.body.rotation.y = Math.max(-this.o.steady, Math.min(this.o.steady, ctx.body.rotation.y))
    if (!led) apply(this.figure, mood, look, look.turn)
    this.toy.step(led ? null : this.feelings.at('juggle'))
    this.tell()
  }

  private puff(mood: 'love' | 'angry' | 'happy'): void {
    if (this.clock - this.cloud < CLOUD_S) return
    this.cloud = this.clock
    this.o.onMood?.(mood)
  }

  private tell(moving = !this.spin.calm): void {
    if (moving === this.moving) return
    this.moving = moving
    this.o.onMoving?.(moving)
  }
}
