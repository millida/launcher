import { Color, Vector3, type Group } from 'three'
import type { Rarity } from '../../../../lib/rubies'
import type { CaseSound, Hand } from '../../caseSound'
import type { Chains } from '../chains'
import type { Clock, Ease } from '../clock'
import type { Cracks } from '../cracks'
import type { Props, Swarm } from '../cubes'
import type { Look } from '../gift'
import type { Ground } from '../grounds'
import type { Room } from '../room'

/**
 * Что тема ящика получает от сцены и что обязана сыграть. Ритм у всех один: появление → дразнилка → тишина →
 * удар → взрыв → вещь → редкость; длительности — plan.ts, тема решает, чем именно заполнен каждый шаг.
 */
export interface Pose {
  /** Место сундука, сжатие, крен и угол крышки. */
  x: number
  y: number
  z: number
  squash: number
  roll: number
  /** Поворот вокруг себя. */
  turn: number
  lid: number
  /** Свет из щели и дрожь. */
  slit: number
  jitter: number
  lamp: number
  /** Крышка отдельно от сундука: вверх, назад, кувырок, крен; 1 — её нет. */
  lidUp: number
  lidBack: number
  lidTurn: number
  lidRoll: number
  lidOff: number
  /** 1 — самого сундука ещё нет: его собирают, рисуют или достают из дыма. */
  gone: number
  /** Собственное свечение модели и внешний свет на ней: 0 — чёрный силуэт. */
  heat: number
  key: number
}

export interface Kit {
  clock: Clock
  room: Room
  st: Pose
  bits: Swarm
  /** Живые детали в комнате и на самом сундуке (его поза и сжатие — их поза). */
  air: Props
  skin: Props
  rnd: () => number
  bone: (name: string) => Group | null
  shake: (amp: number, ms?: number) => void
  /** Толчок камеры к сундуку. */
  punch: (k: number) => void
  /** Вспышка-звезда из щели. */
  flare: (size: number, color: Color, y?: number) => void
  sound: (s: CaseSound) => void
  /** Записанный слой своего сундука (bank.ts). */
  layer: (s: Hand) => void
  num: (key: keyof Pose, to: number, ms: number, ease?: Ease) => Promise<void>
  roomTo: (key: 'level' | 'glow' | 'show' | 'quiet' | 'spread' | 'groundLit', to: number, ms: number) => Promise<void>
  /** Свет щели и комнаты — в цвет редкости. */
  tone: (r: Rarity) => void
  toneOf: (r: Rarity) => Color
  sparksOf: (r: Rarity) => Color[]
  bolt: (color: string) => void
  boltOff: () => void
  beam: (look: Look | null, w?: number) => void
  /** Дальше — только у сундуков, которые разбивает сам игрок (plan.HAND). */
  chains: Chains | null
  cracks: Cracks | null
  /** Молния в точку удара. */
  hit: (to: Vector3, tone: Color, power: number, thin?: number) => void
  /** Наклон и облёт камеры, рад; ближе к сундуку — доля пути. */
  cam: { roll: number; orbit: number; push: number }
}

export interface Theme {
  /** Оттенок окружающего и направленного света: тёплый или холодный. */
  sky: string
  sun: string
  /** Свет темы, пока редкость не показана. */
  look: Look
  rock: string
  ground: Ground
  groundA: string
  groundB: string
  /** Насколько далеко достаёт свет: меньше единицы — углы комнаты тонут в темноте. */
  reach: number
  /** Свет на сундуке до раскрытия. */
  key: number
  /** Обычный взрыв кубиков уместен: у «Тьмы» вместо него тишина. */
  bang: boolean
}

export interface Acts {
  arrive(ms: number): Promise<void>
  /** `at` — куда ударил игрок, в мире; у сундука, что открывается сам, его нет. */
  knock(rarity: Rarity, ms: number, i: number, of: number, at?: Vector3): Promise<void>
  /** Тишина и замах перед ударом. `bolt` — двойная молния мифики между ними. */
  charge(hush: number, squash: number, rank: number, bolt: boolean): Promise<void>
  /** Кадр удара: на нём сцена замирает. */
  strike(rank: number, tone: Color): void
  /** Чем сундук открывается: запускает движения и возвращается сразу. */
  open(rank: number, tone: Color): void
  /** Следующая награда того же ящика: крышка возвращается на место за ms. */
  close(ms: number): Promise<void>
  /** Живые детали: ставятся заново каждый кадр. Ничего не выделять. */
  frame?(ms: number, now: number): void
}

export const AT = new Vector3()
export const at = (x: number, y: number, z: number) => AT.set(x, y, z)
export const cols = (list: string[]) => list.map((c) => new Color(c))
/** Ступенями: пиксельный мир не знает плавных переходов. */
export const steps = (k: number, n: number) => Math.round(Math.min(1, Math.max(0, k)) * n) / n
export const clamp = (k: number) => Math.min(1, Math.max(0, k))
/** Один и тот же «случай» для детали i в такт t. */
export const flick = (i: number, t: number) => {
  const v = Math.sin(i * 127.1 + t * 311.7) * 43758.5453
  return v - Math.floor(v)
}
