import { Vector3 } from 'three'
import type { PoseHookContext } from '../vendor/mine3d'

/**
 * Взгляд за мышкой (владелец 24.09.2026): в покое голова персонажа плавно
 * поворачивается к курсору — где бы он ни был на экране. Корпус не трогаем:
 * он поворачивался за мышью, пока человек тянулся к кнопкам, — «персонаж
 * скачет» (23.09.2026). Во время эмоции, клипа и вращения фигуры голова
 * своя; после — плавно возвращается к курсору.
 *
 * Работает через поправку позы движка (setPoseHook): она идёт после анимации
 * и до отрисовки, поэтому покой не перетирает поворот головы.
 */

/** Вбок: ±0.7 рад от направления на камеру, всего — не больше ±1.0 */
const YAW_AIM = 0.7
const YAW_MAX = 1.0
/** Вверх-вниз: ±0.45 рад */
const PITCH_MAX = 0.45
/** Пикселей на радиан: курсор в полэкрана от головы — уже почти предел */
const PX_PER_RAD_X = 500
const PX_PER_RAD_Y = 600
/** Как быстро голова догоняет курсор и как быстро включается/гаснет взгляд */
const AIM_RATE = 9
const WEIGHT_RATE = 5
/** Быстрее этого голова не поворачивается, рад/с. */
const NECK_RATE = 4

let pointer: { x: number; y: number } | null = null
let listening = false
function listen() {
  if (listening || typeof window === 'undefined') return
  listening = true
  window.addEventListener(
    'pointermove',
    (e) => {
      pointer = { x: e.clientX, y: e.clientY }
    },
    { passive: true },
  )
}

const clamp = (v: number, a: number) => Math.max(-a, Math.min(a, v))

/** 1 — фигура лицом к камере, 0 — отвернулась: к экрану ей не повернуться, взгляд гасим. */
const frontOf = (facing: number) => Math.max(0, Math.min(1, (1.6 - Math.abs(facing)) / 0.6))

/** Куда повернуть голову (рад) при курсоре в (mx,my) и голове в (hx,hy) на экране. */
export function aimAt(mx: number, my: number, hx: number, hy: number): { yaw: number; pitch: number } {
  return {
    yaw: clamp((mx - hx) / PX_PER_RAD_X, YAW_AIM),
    pitch: clamp((my - hy) / PX_PER_RAD_Y, PITCH_MAX),
  }
}

interface LookOptions {
  /** Доля взгляда за курсором: в магазине курсор всегда на карточках, а смотреть фигура должна на игрока. */
  reach?: number
  /** Стойка витрины: дальше этих углов корпус от своей стойки и голова от взгляда на игрока не уходят, рад. */
  steady?: { body: number; head: number }
}

/**
 * Поправка позы для движка: `engine.setPoseHook(headLook(() => занят))`.
 * `busy` — сейчас голову не трогаем (эмоция, человек крутит фигуру).
 */
export function headLook(busy: () => boolean = () => false, { reach = 1, steady }: LookOptions = {}): (ctx: PoseHookContext) => void {
  listen()
  const v = new Vector3()
  let yaw = 0
  let pitch = 0
  let weight = 0
  /** Место холста на экране. Спрашивать его в каждом кадре — пересчитывать всю вёрстку; взгляду хватает четырёх раз в секунду. */
  let box: DOMRect | null = null
  let age = 0
  const look = ({ head, camera, canvas, dt, facing, idle }: PoseHookContext) => {
    const k = (rate: number) => 1 - Math.exp(-rate * Math.max(0, Math.min(dt, 0.1)))
    const front = frontOf(facing)
    const want = busy() ? 0 : idle ? front : 0
    weight += (want - weight) * k(WEIGHT_RATE)
    if (weight < 0.002 && want === 0) {
      weight = 0
      // Стартуем потом из позы анимации, а не из старого взгляда.
      yaw = head.rotation.y
      pitch = head.rotation.x
      return
    }
    let ty = facing
    let tp = 0
    if (pointer) {
      head.getWorldPosition(v)
      v.project(camera)
      age += dt
      if (!box?.width || age > 0.25) (box = canvas.getBoundingClientRect()), (age = 0)
      const r = box
      if (r.width && r.height) {
        const a = aimAt(pointer.x, pointer.y, r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height)
        ty += a.yaw * reach
        tp = a.pitch * reach
      }
    }
    ty = clamp(ty, YAW_MAX)
    yaw += (ty - yaw) * k(AIM_RATE)
    pitch += (tp - pitch) * k(AIM_RATE)
    // Смешиваем с позой анимации: при weight=1 голова целиком наша.
    head.rotation.y += (yaw - head.rotation.y) * weight
    head.rotation.x += (pitch - head.rotation.x) * weight
    head.rotation.z += (yaw * 0.05 - head.rotation.z) * weight
  }
  let hold = 1
  let shift = 0
  return (ctx) => {
    const { body, head, facing } = ctx
    const dt = Math.max(0, Math.min(ctx.dt, 0.1))
    const own = head.rotation.y
    look(ctx)
    if (steady) {
      // Крутят мышью — голова идёт вместе с телом; отпустили — взгляд возвращается плавно и только пока тело к игроку лицом
      // (владелец 24.12.2026: «он вращается, а голова нет»).
      hold += ((busy() ? 0 : 1) - hold) * (1 - Math.exp(-WEIGHT_RATE * dt))
      // Движения покоя («осмотрелся») разворачивали фигуру почти боком (владелец 23.12.2026: «всегда лицом ко мне»).
      body.rotation.y += (clamp(body.rotation.y, steady.body) - body.rotation.y) * hold
      const eyes = facing + clamp(head.rotation.y - facing, steady.head)
      head.rotation.y += (eyes - head.rotation.y) * hold * frontOf(facing)
    }
    // Тело вернулось лицом рывком, а голова догоняет его не быстрее шеи — поворот добавляем к позе анимации постепенно.
    shift += clamp(clamp(head.rotation.y, YAW_MAX) - own - shift, NECK_RATE * dt)
    if (Math.abs(shift) < 0.001) shift = 0
    head.rotation.y = own + shift
  }
}
