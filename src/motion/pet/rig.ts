import { Euler, Quaternion, Vector3, type Object3D } from 'three'

/**
 * Поза чувства поверх спокойной стойки: углы в радианах, сдвиги в единицах фигуры (рост 32). Корпус гнётся в поясе и
 * ведёт за собой руки и голову, ноги стоят. Стойку движок каждый кадр ставит заново, поэтому здесь только прибавка.
 */
export interface Pose {
  /** Голова относительно взгляда: наклон, поворот, крен. */
  hx: number
  hy: number
  hz: number
  /** Корпус от пояса. */
  bx: number
  by: number
  bz: number
  /** Правая и левая рука. */
  rx: number
  ry: number
  rz: number
  lx: number
  ly: number
  lz: number
  /** Ноги: вперёд и в сторону. */
  rlx: number
  rlz: number
  llx: number
  llz: number
  /** Вся фигура: вбок, вверх, крен, наклон. */
  sx: number
  sy: number
  sz: number
  roll: number
  tip: number
  /** Сколько взгляда остаётся за курсором: 1 — весь. */
  eyes: number
}

export const calm = (): Pose => ({ hx: 0, hy: 0, hz: 0, bx: 0, by: 0, bz: 0, rx: 0, ry: 0, rz: 0, lx: 0, ly: 0, lz: 0, rlx: 0, rlz: 0, llx: 0, llz: 0, sx: 0, sy: 0, sz: 0, roll: 0, tip: 0, eyes: 1 })
const KEYS = Object.keys(calm()) as (keyof Pose)[]

/** out ← a·(1−k) + b·k; чего в `b` нет — покой. */
export function blend(out: Pose, a: Pose, b: Partial<Pose>, k: number): Pose {
  for (const key of KEYS) {
    const rest = key === 'eyes' ? 1 : 0
    out[key] = a[key] + ((b[key] ?? rest) - a[key]) * k
  }
  return out
}

type Part = Object3D
export interface Figure {
  position: Vector3
  rotation: Euler
  skin: Record<'head' | 'body' | 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg', Part>
  cape: { rotation: Euler }
}

/** Пояс: вокруг него гнётся корпус. */
const HIP = new Vector3(0, -12, 0)
const Q = new Quaternion()
const E = new Euler()
const V = new Vector3()

/** `look` — куда смотрит голова от прямо стоящего тела; `turn` — доворот плеч. */
export function apply(f: Figure, p: Pose, look: { yaw: number; pitch: number; roll: number; weight: number }, turn: number): void {
  const { head, body, leftArm, rightArm, leftLeg, rightLeg } = f.skin
  rightArm.rotation.x += p.rx
  rightArm.rotation.y += p.ry
  rightArm.rotation.z += p.rz
  leftArm.rotation.x += p.lx
  leftArm.rotation.y += p.ly
  leftArm.rotation.z += p.lz
  rightLeg.rotation.x += p.rlx
  rightLeg.rotation.z += p.rlz
  leftLeg.rotation.x += p.llx
  leftLeg.rotation.z += p.llz

  // Голова наша целиком, пока взгляд включён: у стойки свой, медленный.
  const w = look.weight
  head.rotation.y += (look.yaw - head.rotation.y) * w
  head.rotation.x += (look.pitch - head.rotation.x) * w
  head.rotation.z += (look.roll - head.rotation.z) * w
  head.rotation.x += p.hx
  head.rotation.y += p.hy
  head.rotation.z += p.hz

  const by = p.by + turn
  if (p.bx || by || p.bz) {
    Q.setFromEuler(E.set(p.bx, by, p.bz, 'YXZ'))
    for (const part of [body, leftArm, rightArm]) {
      part.position.copy(V.copy(part.position).sub(HIP).applyQuaternion(Q).add(HIP))
      part.quaternion.premultiply(Q)
    }
    head.position.copy(V.copy(head.position).sub(HIP).applyQuaternion(Q).add(HIP))
    f.cape.rotation.x += Math.max(0, p.bx) * 0.8
  }
  f.position.x += p.sx
  f.position.y += p.sy
  f.position.z += p.sz
  f.rotation.x += p.tip
  f.rotation.z += p.roll
}
