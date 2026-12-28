import type { PoseHookContext, SkinViewEngine } from '../../vendor/mine3d'
import { isTap } from '../../lib/heroTap'
import { Gaze, type GazeOptions } from './gaze'
import { listenPointer } from './interest'
import { Moods } from './moods'
import { apply, type Figure } from './rig'
import { Spin } from './spin'

/**
 * Живой герой: крутится за рукой, сам возвращается, следит за курсором головой и плечами, тянется к тому, на что навели. Одна вещь на все места, где фигура стоит
 * крупно: лобби, магазин, «Мои вещи», кабинет скинов на сайте. Своих кадров и таймеров нет — живёт поправкой позы
 * движка (setPoseHook), поэтому в остановленной сцене не тратит ничего.
 */
export interface PetOptions {
  /** Радиан на точку: ход фигуры за рукой. */
  perPixel: number
  /** Куда фигура смотрит в покое. */
  home(): number
  /** Идёт сцена или клип: голову и чувства не трогаем. */
  busy?(): boolean
  /** Фигуру ведёт сцена запуска: поворот считаем, но не ставим. */
  led?(): boolean
  gaze?: GazeOptions
  /** Дальше этого клип корпус фигуры не разворачивает, рад. */
  steady?: number
  /** Начала или закончила двигаться сама: сцене нужны полные кадры. */
  onMoving?(moving: boolean): void
}

/** Крутится быстрее — голова своя, за курсором не следит. */
const BLUR = 1.2

type Pointer = { clientX: number; clientY: number; timeStamp: number }

export class Pet {
  private readonly engine: SkinViewEngine
  private readonly o: PetOptions
  private readonly spin: Spin
  private readonly gaze: Gaze
  private readonly moods = new Moods()
  private readonly figure: Figure
  private press: { x: number; y: number; at: number } | null = null
  private moving = false

  constructor(engine: SkinViewEngine, o: PetOptions) {
    this.engine = engine
    this.o = o
    this.figure = (engine as unknown as { playerObject: Figure }).playerObject
    this.spin = new Spin(o.home(), o.perPixel)
    this.gaze = new Gaze(o.gaze)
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

  /** Сразу лицом: первый показ, выключенные движения, остановленная сцена. */
  put(): void {
    this.spin.put(this.o.home())
    this.engine.setPlayerYaw(this.spin.yaw)
    this.tell()
  }
  /** Кадров больше не будет: не застывать вполоборота. Ответ — пришлось довернуть. */
  rest(): boolean {
    if (this.spin.calm) return false
    this.put()
    return true
  }
  /** Поза сменилась: довернуться к ней самой. */
  turn(): void {
    this.spin.go()
    this.tell(true)
  }

  grab(e: Pointer): void {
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
    this.spin.release(e.timeStamp)
    return !!from && isTap(from, { x: e.clientX, y: e.clientY, at: e.timeStamp })
  }

  /** Кадр: после анимации, до отрисовки. */
  step(ctx: PoseHookContext): void {
    const dt = Math.min(0.15, Math.max(0, ctx.dt))
    const yaw = this.spin.step(dt, this.o.home())
    const led = !!this.o.led?.()
    if (!led) this.engine.setPlayerYaw(yaw)
    const free = ctx.idle && !led && !this.o.busy?.() && !this.spin.held && Math.abs(this.spin.vel) < BLUR
    const look = this.gaze.step(dt, ctx.head, ctx.camera, ctx.canvas, ctx.facing, free, 1)
    const mood = this.moods.step(dt, free ? look.mood : null, look.side)
    if (this.o.steady !== undefined && !ctx.idle) ctx.body.rotation.y = Math.max(-this.o.steady, Math.min(this.o.steady, ctx.body.rotation.y))
    if (!led) apply(this.figure, mood, look, look.turn)
    this.tell()
  }

  private tell(moving = !this.spin.calm): void {
    if (moving === this.moving) return
    this.moving = moving
    this.o.onMoving?.(moving)
  }
}
