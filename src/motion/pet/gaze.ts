import { Vector3, type Camera, type Object3D } from 'three'
import { calling, pointer, type Mood } from './interest'

/**
 * Взгляд: сперва голова, потом плечи. За курсором — пока он жив; замер или ушёл из окна — герой смотрит по сторонам
 * сам. На кнопку, что его тянет, смотрит на неё, а не на стрелку.
 */

/** Точек на радиан: курсор на полэкрана от головы — уже заметный поворот. */
const FAR_X = 560
const FAR_Y = 640
/** Дальше голова от плеч не поворачивается, рад. */
const NECK = 0.95
const UP = 0.5
const DOWN = 0.42
/** Курсор молчит дольше — герою неинтересно. */
const BORED_MS = 6500
/** Пружины: голова быстрая, плечи ленивые. */
const HEAD_W = 13
const TORSO_W = 5
const FADE = 5

export interface GazeOptions {
  /** Доля взгляда за курсором: 1 — весь. */
  reach?: number
  /** Доля поворота, которую берут плечи. */
  shoulders?: number
}

export interface Look {
  yaw: number
  pitch: number
  roll: number
  weight: number
  /** Доворот плеч. */
  turn: number
  mood: Mood | null
  /** Куда зовёт: −1 — влево от игрока, 1 — вправо. */
  side: number
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
/** 1 — фигура лицом к камере, 0 — отвернулась: на экран ей не посмотреть. */
const frontOf = (facing: number) => clamp((1.7 - Math.abs(facing)) / 0.6, 0, 1)

export class Gaze {
  private readonly o: Required<GazeOptions>
  private readonly random: () => number
  private readonly v = new Vector3()
  private box: DOMRect | null = null
  private mark: DOMRect | null = null
  private marked: Element | null = null
  private age = 9
  private yaw = 0
  private pitch = 0
  private vy = 0
  private vp = 0
  private weight = 0
  private turn = 0
  private vt = 0
  private own = { yaw: 0, pitch: 0, left: 0 }
  /** Голова на экране: середина и полширины, точек. Свежее не нужно — берётся с последнего взгляда. */
  readonly seen = { x: 0, y: 0, r: 0 }
  readonly look: Look = { yaw: 0, pitch: 0, roll: 0, weight: 0, turn: 0, mood: null, side: 0 }

  constructor(o: GazeOptions = {}, random = Math.random) {
    this.o = { reach: o.reach ?? 1, shoulders: o.shoulders ?? 0.32 }
    this.random = random
  }

  /** `on` — голова свободна; `eyes` — сколько взгляда оставляет чувство. */
  step(dt: number, head: Object3D, camera: Camera, canvas: HTMLCanvasElement, facing: number, on: boolean, eyes: number): Look {
    const front = frontOf(facing)
    const want = on ? front * eyes : 0
    this.weight += (want - this.weight) * (1 - Math.exp(-FADE * dt))
    const aim = this.aim(dt, head, camera, canvas)
    const all = clamp(facing + aim.yaw, -1.5, 1.5)
    const share = this.o.shoulders * front * (on ? 1 : 0)
    const n = Math.max(1, Math.ceil(dt / 0.012))
    const h = dt / n
    const pitch = clamp(aim.pitch, -UP, DOWN)
    for (let i = 0; i < n; i++) {
      // Плечи доворачиваются следом за курсором; спину игроку они не правят — это дело кручения.
      this.vt += ((aim.yaw * share - this.turn) * TORSO_W * TORSO_W - 2 * TORSO_W * this.vt) * h
      this.turn += this.vt * h
      const goal = clamp(all, -NECK + this.turn, NECK + this.turn)
      this.vy += ((goal - this.yaw) * HEAD_W * HEAD_W - 1.75 * HEAD_W * this.vy) * h
      this.yaw += this.vy * h
      this.vp += ((pitch - this.pitch) * HEAD_W * HEAD_W - 1.75 * HEAD_W * this.vp) * h
      this.pitch += this.vp * h
    }
    const l = this.look
    l.yaw = clamp(this.yaw, -1.3, 1.3)
    // Быстрый поворот живая голова делает дугой, через лёгкий кивок.
    l.pitch = this.pitch + Math.min(0.13, Math.abs(this.vy) * 0.018)
    l.roll = this.yaw * 0.06 - this.vt * 0.02
    l.weight = this.weight
    l.turn = this.turn
    l.mood = on && front > 0.5 ? aim.mood : null
    l.side = aim.side
    return l
  }

  private aim(dt: number, head: Object3D, camera: Camera, canvas: HTMLCanvasElement): { yaw: number; pitch: number; mood: Mood | null; side: number } {
    this.age += dt
    const over = calling()
    // Место холста и кнопки на экране: спрашивать каждый кадр — пересчитывать всю вёрстку.
    if (this.age > 0.25 || !this.box?.width || over?.el !== this.marked) {
      this.box = canvas.getBoundingClientRect()
      this.marked = over?.el ?? null
      this.mark = this.marked?.getBoundingClientRect() ?? null
      this.age = 0
    }
    const b = this.box
    head.getWorldPosition(this.v)
    const deep = this.v.applyMatrix4(camera.matrixWorldInverse).z
    this.v.applyMatrix4(camera.projectionMatrix)
    this.seen.x = b.left + ((this.v.x + 1) / 2) * b.width
    this.seen.y = b.top + ((1 - this.v.y) / 2) * b.height
    // Голова — куб в восемь единиц.
    this.seen.r = Math.abs((4 * camera.projectionMatrix.elements[5]!) / (deep || -1)) * (b.height / 2)
    const alive = pointer.inside && (over || performance.now() - pointer.at < BORED_MS)
    if (!alive || !b.width) return { ...this.wander(dt), mood: null, side: 0 }
    const m = over ? this.mark : null
    const x = m ? m.left + m.width / 2 : pointer.x
    const y = m ? m.top + m.height / 2 : pointer.y
    const dx = x - this.seen.x
    const dy = y - this.seen.y
    this.own.left = 0
    return { yaw: Math.atan2(dx, FAR_X) * this.o.reach, pitch: Math.atan2(dy, FAR_Y) * this.o.reach, mood: over?.mood ?? null, side: Math.sign(dx) }
  }

  /** Сам по себе: глянул туда, сюда, на игрока. */
  private wander(dt: number): { yaw: number; pitch: number } {
    const o = this.own
    o.left -= dt
    if (o.left <= 0) {
      const back = Math.abs(o.yaw) > 0.05 && this.random() < 0.45
      o.yaw = back ? 0 : (0.25 + 0.55 * this.random()) * (this.random() < 0.5 ? -1 : 1)
      o.pitch = back ? 0 : -0.22 + 0.36 * this.random()
      o.left = back ? 2 + 2.5 * this.random() : 0.9 + 1.9 * this.random()
    }
    return { yaw: o.yaw * Math.min(1, this.o.reach + 0.2), pitch: o.pitch }
  }
}
