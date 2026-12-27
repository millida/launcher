import { Color, Vector3 } from 'three'
import type { CaseReward, Rarity } from '../../../lib/rubies'
import type { CaseSound } from '../caseSound'
import { rarityRank } from '../../shop/rarity'
import { inQuad, inOut, linear, outBack, outCubic, type Clock, type Ease } from './clock'
import type { Swarm } from './cubes'
import type { Item3D } from './item3d'
import { patternOf, type Pattern, type Room } from './room'

/**
 * Подарок (23.12.2026, владелец: «сундук должен очень круто выглядеть, с крутой анимацией появления»).
 * Награда падает сверху с тяжестью: тень на полу → удар и стоп-кадр → волна блоков и пыли → отскок.
 * Сундук после этого дышит и сам просится открыться; вещь, рубины и осколки падают так же, без сундука.
 * Сила эффекта — уровень 0…3: уровень сундука или редкость вещи.
 */
export interface Look {
  tone: string
  spark: string[]
  beam: [string, string]
}

export type Frame = 'chest' | 'gift' | 'giftRow' | 'giftGrid'
export type PoseKey = 'y' | 'squash' | 'roll' | 'lid' | 'slit' | 'jitter' | 'lamp'

/** Что сцена даёт этим шагам. */
export interface Kit {
  clock: Clock
  room: Room
  bits: Swarm
  st: Record<PoseKey, number>
  calm: boolean
  look: (l: Look) => void
  shake: (amp: number, ms?: number) => void
  sound: (s: CaseSound) => void
  move: (to: Frame, ms: number, ease?: Ease) => Promise<void>
  num: (key: PoseKey, to: number, ms: number, ease?: Ease) => Promise<void>
  roomTo: (key: 'level' | 'glow' | 'show' | 'quiet', to: number, ms: number) => Promise<void>
  /** Столб маяка за наградой; null — убрать. */
  beam: (l: Look | null) => void
  hold: (item: Item3D, size: number) => { holder: { position: Vector3; scale: Vector3 }; spin: number }
  put: (i: number, s: ReturnType<Kit['hold']>) => void
  gem: (r: CaseReward) => Item3D
  spill: (r: CaseReward, at: Vector3) => void
  spot: (i: number, at: Vector3, w: number) => void
  dead: () => boolean
}

export interface DropInput {
  /** Модель вещи; null — рисунок поверх сцены (скин, плащ, значок). */
  item: Promise<Item3D | null> | null
  gem?: CaseReward
  look: Look
  rank: number
}

export interface DropHooks {
  onFall?: (i: number) => void
  onLand?: (i: number) => void
  onCount?: (k: number) => void
}

export const GIFT_MS = { shadow: 130, fall: 340, hop: 330, settle: 240, drop: 300, rise: 320, next: 190 } as const
/** Стоп-кадр удара по уровням. */
export const SLAM_STOP = [60, 80, 100, 130] as const
/** Такт ожидания: вдох-выдох, присед, прыжок, посадка. */
export const BEG = { breathe: 1500, crouch: 190, hop: 330, rest: 480 } as const
const BEG_MS = BEG.breathe + BEG.crouch + BEG.hop + BEG.rest
const SHOW = [0.85, 0.9, 1, 1] as const
/** Комната темнее самой награды: она должна светиться на фоне, а не тонуть в нём. */
const glowOf = (rank: number) => 0.45 + rank * 0.1
const STONE = ['#7b8290', '#565d69', '#9aa1ad', '#3c424d'].map((c) => new Color(c))
const FALL_FROM = 58

/** Уровень силы по редкости вещи: обычная и необычная тише всех, легендарная и выше — в полную. */
export const forceOf = (r?: Rarity | null) => (r ? [0, 0, 1, 2, 3, 3, 3][rarityRank(r)] ?? 0 : 0)
export const giftPattern = (rank: number): Pattern => (['sun', 'rings', 'vortex', 'sun'] as const)[rank] ?? 'sun'

export function giftSteps(k: Kit) {
  const { clock, room, bits, st } = k
  let begAt = -1
  let beat = -1
  let phase = 0
  let level = 0
  let sparks: Color[] = []
  let tone = new Color('#fff')

  const paint = (l: Look, rank: number) => {
    level = rank
    sparks = l.spark.map((c) => new Color(c))
    tone = new Color(l.tone)
    k.look(l)
  }

  /** Удар о землю: блоки пола идут волной, следом — цвет; пыль низом, камни вверх. */
  function slam(at: Vector3, rank: number, k1 = 1, back = 0) {
    room.wave(STONE[2]!, clock.now, (7 + rank * 1.5) * k1, 0.17, 13, 950)
    room.wave(tone, clock.now + 110, (4 + rank) * k1, 0.15, 18, 1100)
    const low = new Vector3(at.x, 1, at.z - back)
    bits.emit({ n: Math.round((40 + rank * 12) * k1), at: low, around: 9, side: 86, up: 20, g: 70, colors: STONE, size: [0.8, 2.2], life: [420, 900] })
    bits.emit({ n: Math.round((9 + rank * 4) * k1), at: low, around: 8, side: 46, up: 92, g: 210, colors: STONE, size: [1.8, 3.2], life: [900, 1500] })
    k.shake((1.9 + rank * 0.5) * k1, 460)
  }

  async function present(l: Look, rank: number, onLand: () => void) {
    paint(l, rank)
    room.pattern = giftPattern(rank)
    room.side(false, -14)
    room.eye(9)
    void k.move('gift', 0)
    if (k.calm) {
      st.y = 0
      st.lid = 0.1
      st.slit = 0.6
      st.lamp = 0.6
      room.show = SHOW[rank]!
      room.glow = glowOf(rank)
      room.quiet = 1
      return onLand()
    }
    // Тёмная комната и растущая тень: что-то летит сверху.
    room.level = 0.55
    st.y = FALL_FROM
    await clock.wait(GIFT_MS.shadow)
    st.squash = 1.18
    st.roll = 0.09
    await clock.tween(GIFT_MS.fall, (q) => ((st.y = FALL_FROM * (1 - q)), (st.roll = 0.09 * (1 - q))), inQuad)
    // Удар: самая сплющенная поза и стоп.
    st.y = st.roll = 0
    st.squash = 0.56
    st.slit = 2
    st.lid = 0.14
    room.level = 1.8
    room.glow = 1.2
    k.sound({ t: 'slam', rank })
    slam(new Vector3(), rank)
    // Два кадра разлёта и стоп: на стоп-кадре камни уже в воздухе.
    await clock.wait(40)
    clock.freeze(SLAM_STOP[rank]!)
    await clock.wait(1)
    void k.roomTo('level', 1, 220)
    void k.roomTo('show', SHOW[rank]!, 280)
    void k.roomTo('glow', glowOf(rank), 220)
    void k.num('lamp', 0.8, 120)
    // Крышку подбрасывает отдачей: из щели бьёт свет.
    void k.num('lid', 0.62 + rank * 0.06, 130).then(() => k.num('lid', 0, 200, inQuad))
    bits.emit({ n: 24 + rank * 24, at: new Vector3(0, 11, 4), around: 6, side: 44 + rank * 6, up: 70 + rank * 8, colors: sparks, size: [0.7, 1.7 + rank * 0.12], life: [600, 1300] })
    if (rank >= 3) k.beam(l)
    void k.num('squash', 1.15, 130)
    await clock.tween(GIFT_MS.hop, (q) => (st.y = Math.sin(q * Math.PI) * (5.5 + rank * 0.6)), linear)
    st.y = 0
    st.squash = 0.84
    slam(new Vector3(), rank, 0.3)
    k.sound({ t: 'hit', i: 0, last: false })
    onLand()
    await k.num('squash', 1, GIFT_MS.settle, outBack(3))
    begAt = clock.now
    beat = -1
    phase = 0
  }

  /** Покой подарка: дышит, из щели светит, раз в два с половиной такта подпрыгивает — просится открыться. */
  function idle() {
    if (begAt < 0 || k.dead()) return
    const at = clock.now - begAt
    const p = at % BEG_MS
    const n = Math.floor(at / BEG_MS)
    if (n !== beat) (beat = n), (phase = 0)
    const hopAt = BEG.breathe + BEG.crouch
    if (p < BEG.breathe) {
      const s = Math.sin((p / BEG.breathe) * Math.PI * 4 - Math.PI / 2)
      st.squash = 1 + s * 0.022
      st.lid = 0.07 + s * 0.045
      st.slit = 0.75 + s * 0.35
      st.y = st.roll = st.jitter = 0
      room.glow = glowOf(level) + s * 0.08
    } else if (p < hopAt) {
      const q = (p - BEG.breathe) / BEG.crouch
      st.squash = 1 - outCubic(q) * 0.17
      st.lid = 0.025 * (1 - q)
      st.jitter = q * (0.3 + level * 0.1)
    } else if (p < hopAt + BEG.hop) {
      if (phase < 1) {
        phase = 1
        bits.emit({ n: 10 + level * 7, at: new Vector3(0, 11, 5), around: 6, side: 30, up: 62, colors: sparks, size: [0.7, 1.5], life: [520, 980] })
      }
      const q = (p - hopAt) / BEG.hop
      const up = Math.sin(q * Math.PI)
      st.jitter = 0
      st.y = up * (4 + level * 0.4)
      st.squash = 1 + up * 0.08
      st.roll = (n % 2 ? -1 : 1) * up * 0.08
      st.lid = up * 0.44
      st.slit = 1 + up * 0.8
    } else {
      if (phase < 2) {
        phase = 2
        room.wave(tone, clock.now, 3 + level * 0.6, 0.14, 13, 800)
        bits.emit({ n: 9, at: new Vector3(0, 0.6, 0), around: 9, side: 40, up: 14, g: 70, colors: STONE, size: [0.6, 1.4], life: [360, 700] })
      }
      const q = (p - hopAt - BEG.hop) / BEG.rest
      st.y = st.roll = 0
      st.squash = 0.86 + 0.118 * outBack(2.4)(Math.min(1, q * 1.4))
      st.lid = 0.025 * q
      st.slit = 0.4
    }
  }

  /** «Открыть»: сундук отзывается на нажатие сразу, комната уходит в темноту перед толчками. */
  async function take() {
    begAt = -1
    st.jitter = st.roll = 0
    k.beam(null)
    if (k.calm) return
    k.sound({ t: 'hit', i: 1, last: false })
    void k.roomTo('show', 0, 200)
    void k.roomTo('glow', 0.45, 220)
    void k.num('lamp', 0, 200)
    void k.num('slit', 0.2, 120)
    void k.num('lid', 0, 90)
    void k.num('y', 0, 80)
    void k.move('chest', 300, inOut)
    room.wave(tone, clock.now, 4, 0.16, 14, 700)
    await k.num('squash', 0.8, 90)
    await k.num('squash', 1, 170, outBack(3))
  }

  /* ── Награда без сундука ── */
  const placeOf = (i: number, n: number) => {
    if (n === 1) return { at: new Vector3(0, 11.4, 6), size: 17, w: 60 }
    if (n <= 4) {
      const gap = n > 3 ? 20 : 24
      return { at: new Vector3((i - (n - 1) / 2) * gap, 9.6, 26), size: 14, w: gap }
    }
    const cols = Math.ceil(n / 2)
    const low = i >= cols
    const inRow = low ? n - cols : cols
    return { at: new Vector3(((i % cols) - (inRow - 1) / 2) * 17.4, low ? 14.6 : 35.4, 14), size: 12.4, w: 17.4 }
  }

  async function drop(list: DropInput[], best: DropInput, bestRarity: Rarity | null, hooks: DropHooks) {
    const n = list.length
    paint(best.look, best.rank)
    room.pattern = bestRarity && rarityRank(bestRarity) >= rarityRank('RARE') ? patternOf(bestRarity) : 'sun'
    room.side(false, n > 1 ? 10 : -14)
    room.eye(n === 1 ? 12 : 22)
    void k.move(n === 1 ? 'gift' : n <= 4 ? 'giftRow' : 'giftGrid', 0)
    const show = n > 1 ? SHOW[best.rank]! * 0.6 : SHOW[best.rank]!
    for (let i = 0; i < n; i++) {
      const p = placeOf(i, n)
      k.spot(i, p.at.clone().add(new Vector3(0, -p.size / 2 - (n > 1 ? 1.9 : 0.8), 0)), p.w)
    }
    if (!k.calm) room.level = 0.55
    if (!k.calm) await clock.wait(GIFT_MS.shadow)
    const flights: Promise<void>[] = []
    for (let i = 0; i < n && !k.dead(); i++) {
      flights.push(one(list[i]!, i, n, i === n - 1, show, hooks))
      if (i < n - 1 && !k.calm) await clock.wait(GIFT_MS.next)
    }
    await Promise.all(flights)
    if (best.rank >= 3 && n === 1) k.beam(best.look)
  }

  async function one(d: DropInput, i: number, n: number, last: boolean, show: number, hooks: DropHooks) {
    const got = d.gem ? k.gem(d.gem) : d.item ? await d.item : null
    if (k.dead()) return got?.dispose()
    const { at, size } = placeOf(i, n)
    const s = got ? k.hold(got, size) : null
    if (s) k.put(i, s)
    const lit = () => {
      room.show = show
      room.glow = glowOf(d.rank)
      room.level = 1
    }
    if (k.calm) {
      s?.holder.position.copy(at)
      lit()
      room.quiet = 1
      hooks.onFall?.(i)
      hooks.onCount?.(1)
      return hooks.onLand?.(i)
    }
    // Один оборот за полёт, дальше лицом к зрителю.
    const ground = n > 4 ? at.y - 1.5 : size * 0.46
    if (s) s.holder.position.set(at.x, 999, at.z)
    hooks.onFall?.(i)
    await clock.tween(
      GIFT_MS.drop,
      (q) => {
        if (n === 1) st.y = 60 * (1 - q)
        if (!s) return
        s.holder.position.set(at.x, ground + 66 * (1 - q), at.z)
        s.holder.scale.set(size * 0.92, size * 1.14, size * 0.92)
        s.spin = -Math.PI * 2 * (1 - q)
      },
      inQuad,
    )
    if (s) s.spin = 0
    s?.holder.scale.set(size * 1.24, size * 0.62, size * 1.24)
    if (n === 1) (room.level = 1.8), (room.glow = 1.2)
    k.sound(last ? { t: 'slam', rank: d.rank } : { t: 'hit', i, last: false })
    slam(new Vector3(at.x, 0, n > 4 ? 0 : at.z), d.rank, n === 1 ? 0.6 : 0.35, 9)
    bits.emit({ n: (n === 1 ? 26 : 10) + d.rank * (n === 1 ? 24 : 8), at: new Vector3(at.x, ground, at.z - 7), around: 6, side: 52, up: 74, colors: d.look.spark.map((c) => new Color(c)), size: [0.7, 1.7], life: [600, 1300] })
    if (d.gem) {
      k.spill(d.gem, new Vector3(at.x, 6, at.z))
      void clock.tween(620, (q) => hooks.onCount?.(q), outCubic, 60)
    }
    await clock.wait(34)
    if (last || n === 1) clock.freeze(SLAM_STOP[d.rank]!)
    await clock.wait(1)
    void k.roomTo('level', 1, 220)
    void k.roomTo('show', show, 280)
    void k.roomTo('glow', glowOf(d.rank), 220)
    hooks.onLand?.(i)
    const up = outBack(2.2)
    await clock.tween(
      GIFT_MS.rise,
      (q) => {
        if (n === 1) st.y = 6 * q
        if (!s) return
        const e = up(q)
        s.holder.position.y = ground + (at.y - ground) * e
        s.holder.scale.set(size * (1.24 - 0.24 * e), size * (0.62 + 0.38 * e), size * (1.24 - 0.24 * e))
      },
      linear,
    )
    if (last) k.sound(d.gem ? { t: 'reveal', kind: d.gem.kind === 'rubies' ? 'rubies' : 'shards' } : { t: 'reveal', kind: 'item', rarity: (['COMMON', 'RARE', 'EPIC', 'LEGENDARY'] as const)[d.rank] })
  }

  return { present, idle, take, drop }
}
