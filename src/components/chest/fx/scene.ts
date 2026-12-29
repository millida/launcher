import { trackSharedParts } from '../../../vendor/mine3d/core/shared-parts'
import {
  AmbientLight,
  BoxGeometry,
  Color,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PointLight,
  Scene,
  Vector3,
  WebGLRenderer,
  Vector4,
  type Texture,
} from 'three'
import type { CaseReward, ChestTier, Rarity } from '../../../lib/rubies'
import { RARITY_PALETTE } from '../../../lib/rarityPalette'
import { rarityRank } from '../../shop/rarity'
import { currentDeviceTier, fieldPixelRatio } from '../../../lib/deviceTier'
import { noteContextCreated, noteContextLost } from '../../../lib/gpuLite'
import { onRenderGate, renderLive } from '../../../lib/renderGate'
import { chestModel, themeModel } from '../../daily/chestModels'
import type { Theme as ThemeId } from '../../daily/chestThemes'
import { playCase, type CaseSound, type Hand } from '../caseSound'
import { Bank, CHORD_LEAD, loadBank } from './bank'
import { Body } from './body'
import { Bolts } from './bolts'
import { Chains } from './chains'
import { Clock, inOut, inQuad, linear, outBack, outCubic, stretch, type Ease } from './clock'
import { Cracks } from './cracks'
import { Props, Swarm } from './cubes'
import { giftSteps, forceOf, type DropHooks, type DropInput, type Look } from './gift'
import { loadItem3D, loadWorn, voxItem, type Item3D, type Worn } from './item3d'
import { AUTO_MS, batchBeats, BOLT_MS, fragPieces, FRAG_STEP_MS, gemCount, HAND, SLOW_RATE, stageRarity, showOf, type Place, type Plan } from './plan'
import { patternOf, Room, EYE } from './room'
import { actsOf, THEME, type Kit, type Pose } from './themes'
import { blockVox, pixelTexture, rubyVox, shadedCube, shardVox, voxGeometry } from './voxels'

/**
 * Сцена открытия сундука (23.12.2026). Комната из блоков, сундук на петле, вещь — 3D-моделью.
 * Грузится только отсюда: three.js не попадает в стартовый код. Время — clock.ts, числа — plan.ts.
 * Единица мира — тексель сундука (сундук 14×16×14), как в Minecraft.
 * Ритм один у всех сундуков; чем заполнен каждый шаг, решает тема ящика (themes/).
 */
const FOV = 32
const SKY = 1.7
const SUN = 1.9
const LID_OPEN = 1.86
const HERO_Y = 30
/** Мельче резкость не бывает: дальше кубики не читаются. */
const MIN_RATIO = 0.5
/** Единственный оборот вещи на вылете и покачивание после него, рад (5°). */
const TURN_MS = 480
const SWAY = 0.09
/** Доля полёта, на которой вещь уже видно целиком: имя называем здесь, а не когда она замерла. */
const NEAR = 0.65
const HERO_SIZE = 19.5
/** Рост героя, который ловит вещь: вдвое выше сундука, как в игре. */
const WORN_SIZE = 29
/** Кадр удара: сцена вспыхивает чёрным по белому, следом белым по чёрному. Одна вспышка, не мигание. */
const IMPACT_MS = 84
/** Сколько взрыв летит до замедления. */
const BLAST_MS = 110
/** Свет редкости. У Реликвии заливка тёмная — светит она фиолетом, а искрит золотом. */
const LIGHT: Record<Rarity, Look> = {
  COMMON: { tone: '#c3c9d1', spark: ['#eef1f5', '#9da3aa', '#6d737b'], beam: ['#dfe4ea', '#c3c9d1'] },
  UNCOMMON: { tone: RARITY_PALETTE.UNCOMMON.tone, spark: ['#d6f7c9', '#5bcb3f', '#2f7d1f'], beam: ['#b9f0a6', '#5bcb3f'] },
  RARE: { tone: RARITY_PALETTE.RARE.tone, spark: ['#cfe5ff', '#2f8cff', '#1656b0'], beam: ['#a9d2ff', '#2f8cff'] },
  EPIC: { tone: RARITY_PALETTE.EPIC.tone, spark: ['#ead2ff', '#a447ff', '#6a1fc0'], beam: ['#d9b0ff', '#a447ff'] },
  LEGENDARY: { tone: RARITY_PALETTE.LEGENDARY.tone, spark: ['#fff6d8', '#ffb020', '#c97500'], beam: ['#ffe48a', '#ffb020'] },
  MYTHIC: { tone: RARITY_PALETTE.MYTHIC.tone, spark: ['#ffe1dc', '#ff3b3b', '#8f0d12'], beam: ['#ff8a78', '#ff3b3b'] },
  RELIC: { tone: '#6a2fc0', spark: ['#ffd36a', '#6a2fc0', '#2a1148', '#ffd36a'], beam: ['#ffd36a', '#8b46ff'] },
}
const SHARD_LOOK: Look = { tone: '#3fb0ff', spark: ['#e2f4ff', '#7fd0ff', '#3fb0ff', '#2287e0'], beam: ['#a9dcff', '#3fb0ff'] }
const RUBY_LOOK: Look = { tone: '#ff4a62', spark: ['#ffc2cb', '#ff8292', '#f23a54', '#9e1230'], beam: ['#ff9aa8', '#ff4a62'] }
/** Свет подарка по уровню сундука: обычный — патина меди (серым не светим), дальше цвет редкости. */
const GIFT_LOOK: Record<ChestTier, Look> = {
  COMMON: { tone: '#2fbf97', spark: ['#ffe3b8', '#ff9d57', '#46d6ac', '#c96a3a'], beam: ['#ffd9a0', '#46d6ac'] },
  RARE: LIGHT.RARE,
  EPIC: LIGHT.EPIC,
  LEGEND: LIGHT.LEGENDARY,
}
const FROST: Look = { tone: '#6fb8ff', spark: ['#ffffff', '#d6ecff', '#8cc8ff'], beam: ['#e6f3ff', '#8cc8ff'] }
const TIER_RANK: Record<ChestTier, number> = { COMMON: 0, RARE: 1, EPIC: 2, LEGEND: 3 }
const TONES = Object.fromEntries(Object.entries(LIGHT).map(([r, l]) => [r, new Color(l.tone)])) as Record<Rarity, Color>
const SPARKS = Object.fromEntries(Object.entries(LIGHT).map(([r, l]) => [r, l.spark.map((c) => new Color(c))])) as Record<Rarity, Color[]>
const gemLook = (r: CaseReward) => (r.kind === 'rubies' ? RUBY_LOOK : SHARD_LOOK)

export interface Hooks {
  /** Фрагмент долетел: сколько уже добавлено (0…1 прироста). */
  onPiece?: (k: number) => void
  /** Валюта считается: 0…1 суммы. */
  onCount?: (k: number) => void
  /** Повтор рассыпался. */
  onCrumble?: () => void
  /** Вещь видна в цвете: можно показывать имя. */
  onSeen?: () => void
  /** Сундук ждёт удара игрока; false — бить больше не нужно. */
  onTurn?: (on: boolean) => void
  /** Рубины и осколки, что лежали вместе с вещью: 0…1 суммы. */
  onCoins?: (k: number) => void
  /** Герой надел вещь; true — она широкая, подписи нужно подвинуться. */
  onWorn?: (wide: boolean) => void
}

export interface ShowInput {
  r: CaseReward
  plan: Plan
  item: Promise<Item3D | null>
  back?: number
  /** Валюта того же ящика: высыпается вместе с главной вещью. */
  coins?: CaseReward[]
  /** Герой, на котором эта вещь надета: он её ловит. */
  worn?: Promise<Worn | null>
}

export interface CellInput {
  r: CaseReward
  item: Promise<Item3D | null>
}

export interface Spot {
  /** Середина подписи по ширине и низ вещи, px окна. */
  x: number
  y: number
  /** Сколько места подписи до соседа, px. */
  w: number
}

/** Награда без сундука: вещь каталога, валюта или рисунок поверх сцены (`item: null`). */
export interface DropReward {
  item: Promise<Item3D | null> | null
  gem?: CaseReward
  rarity?: Rarity | null
  /** Свой цвет, если редкости нет. */
  tone?: string
}

export interface Opening {
  /** Подарок: сундук падает сверху и просится открыться. */
  present(onLand: () => void): Promise<void>
  /** «Открыть» нажато: дальше обычный сценарий. */
  take(): Promise<void>
  drop(list: DropReward[], hooks: DropHooks): Promise<void>
  arrive(ms: number): Promise<void>
  /** Сундук подрагивает, пока ответ в пути. */
  wait(until: Promise<unknown>): Promise<void>
  show(input: ShowInput, hooks: Hooks): Promise<void>
  /** Вещь уходит на своё место на полу, сундук готов отдать следующую. */
  shelve(slot: number): Promise<void>
  lineup(row: Place[], rewardOf: (i: number) => CaseReward): Promise<void>
  batch(cells: CellInput[], plan: Plan, repeat: boolean, onOpen: (i: number) => void, onStar: (on: boolean) => void): Promise<void>
  rush(until: Promise<unknown>): Promise<void>
  /** Удар игрока в точку окна, px; без точки — по середине. false — бить некого. */
  hit(x?: number, y?: number): boolean
  /** Где на экране подпись вещи в ряду или клетке. */
  place(i: number): Spot
  /** Насколько вещь сдвинута от середины окна под подпись: доля ширины влево, доля высоты вверх. */
  setShift(x: number, y: number): void
  resize(w: number, h: number): void
  dispose(): void
}

const col = (hex: string) => new Color(hex)

/** Блок-загадка ×10: рамка и ромб. */
const mysteryTexture = () =>
  pixelTexture(8, 8, (x, y) => {
    const edge = x === 0 || y === 0 || x === 7 || y === 7
    const d = Math.abs(x - 3.5) + Math.abs(y - 3.5)
    const v = edge ? 120 : d < 1.5 ? 255 : d < 3.5 ? 236 : 178 + ((x * 5 + y * 3) % 4) * 8
    return [v, v, v, 1]
  })

interface ShelfItem {
  holder: Group
  item: Item3D
  /** Поворот вылета; после него вещь стоит лицом. */
  spin: number
}

export interface SceneOptions {
  tier: ChestTier
  tint?: string
  /** Свой сундук ящика: материал и способ открыться. */
  theme?: ThemeId
  /** Цвет ящика: им светит щель, пока редкость не известна. */
  color: string
  calm: boolean
  /** Комната без сундука: награда падает сама. */
  bare?: boolean
  onLost: () => void
  /** Кадры не держатся и на самом лёгком уровне. Ответ `true` — дальше не рисовать. */
  onSlow?: () => boolean
}

export function createOpening(canvas: HTMLCanvasElement, opts: SceneOptions): Opening | null {
  const theme = opts.theme && THEME[opts.theme]
  const model = (opts.theme && themeModel(opts.theme)) ?? chestModel(opts.tier) ?? chestModel('COMMON')
  if (!model) return null
  // Сглаживание краёв — вчетверо больше точек на кадр: только сильным. Встроенной графике и слабым кубики рисуем как есть.
  const device = currentDeviceTier()
  let gl: WebGLRenderer
  try {
    gl = new WebGLRenderer({ canvas, alpha: false, antialias: device === 'high', powerPreference: 'low-power' })
    noteContextCreated()
  } catch {
    return null
  }
  const releaseShared = trackSharedParts(gl)
  gl.setClearColor(0x050608, 1)

  const clock = new Clock()
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const timers: number[] = []
  const bank = opts.theme && HAND.has(opts.theme) && !opts.calm && !opts.bare ? new Bank() : null
  const sound = (s: CaseSound) => !clock.hurry && !opts.calm && playCase(s, timers)
  /** Слои своего сундука; у остальных этих шагов нет. */
  const layer = (s: Hand) => void (clock.hurry || bank?.cue(s))

  const scene = new Scene()
  const camera = new PerspectiveCamera(FOV, 1, 1, 500)
  const sky = new AmbientLight(theme ? theme.sky : 0xffffff, SKY)
  const sun = new DirectionalLight(theme ? theme.sun : 0xffffff, SUN)
  sun.position.set(18, 40, 46)
  scene.add(sky, sun)
  const lamp = new PointLight(0xffffff, 0, 70, 1.4)
  lamp.position.set(0, 11, 1)
  scene.add(lamp)

  const room = new Room()
  scene.add(room.mesh)
  if (theme) room.dress(theme)

  /* ── Сундук ── */
  const cubes = new MeshBasicMaterial({ vertexColors: true })
  /** Тихое место под подпись действует и на кубики темы: граница и шаг в точках кадра, сила, сторона (1 — справа, 2 — снизу). */
  const hush = { value: new Vector4(0, 1, 0, 1) }
  cubes.onBeforeCompile = (s) => {
    s.uniforms.uHush = hush
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uHush;').replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>
float hushAt = uHush.w < 1.5 ? gl_FragCoord.x - uHush.x : uHush.x - gl_FragCoord.y;
gl_FragColor.rgb *= 1.0 - uHush.z * clamp(ceil(hushAt / uHush.y) / 5.0, 0.0, 1.0) * 0.92;`,
    )
  }
  const body = new Body(model.model, opts.theme ? undefined : opts.tint, cubes)
  const { root: chest, shadow } = body
  scene.add(chest, shadow)
  const bolts = new Bolts(scene, clock, rnd)
  /** Сундук разбивает сам игрок: цепи, трещины и чёрно-белый кадр удара есть только у него. */
  const hand = !!opts.theme && HAND.has(opts.theme) && !opts.calm && !opts.bare
  const chains = hand ? new Chains() : null
  const cracks = hand ? new Cracks(body.rig.root) : null
  if (chains) scene.add(chains.mesh)
  if (cracks) scene.add(cracks.rays)

  /* ── Кубики и камни ── */
  const bits = new Swarm(shadedCube(), cubes, 340, rnd)
  const air = new Props(260, shadedCube(), cubes)
  scene.add(bits.mesh, air.mesh)
  const gems: Swarm[] = []

  /* ── Блоки ×10 ── */
  let mystery: { geo: BoxGeometry; map: Texture; mats: MeshBasicMaterial[]; cubes: Mesh[] } | null = null

  /* ── Состояние кадра ── */
  const st: Pose = { x: 0, y: 0, z: 0, squash: 1, roll: 0, turn: 0, lid: 0, slit: 0, jitter: 0, lamp: 0, lidUp: 0, lidBack: 0, lidTurn: 0, lidRoll: 0, lidOff: 0, gone: 0, heat: 1, key: theme?.key ?? 1 }
  const cam = { pos: new Vector3(0, 21, 74), look: new Vector3(0, 11, 0), side: 0, punch: 0, roll: 0, orbit: 0, push: 0 }
  const shift = { x: 0, y: 0 }
  /** Подарок и награда стоят посередине: тихое место у них своё, размер окна его не трогает. */
  let centred = false
  let shakeAt = -1e9
  let shakeAmp = 0
  let shakeMs = 1
  const shelf = new Map<number, ShelfItem>()
  let hero: ShelfItem | null = null
  let opened = false
  /** Размер вещи в полёте: камень мельче вещи. */
  let heroFull = HERO_SIZE

  /** Свет из сундука на самой вещи. */
  const heatTone = new Color(1, 1, 1)
  /** Свет редкости: `hot` — раскалённая середина, им светит сам сундук. */
  const setTone = (c: Color, hot: Color = c.clone().lerp(new Color(1, 1, 1), 0.3)) => {
    room.tone.copy(c)
    room.slitTone.copy(hot).lerp(c, 0.6)
    lamp.color.copy(c)
    body.tone(c, hot)
    cracks?.tone.copy(c)
    heatTone.copy(room.slitTone)
  }
  /** Серый свет обычной вещи у своего сундука подкрашен темой: комната не гаснет в разгар огня. */
  const mood = theme && new Color(theme.look.tone)
  const lookTo = (l: Look) => setTone(mood && l === LIGHT.COMMON ? col(l.tone).lerp(mood, 0.38) : col(l.tone), col(l.beam[0]))
  const toneTo = (r: Rarity) => lookTo(LIGHT[r])
  if (theme) lookTo(theme.look)
  else setTone(col(opts.color))

  const shake = (amp: number, ms = 280) => {
    if (opts.calm) return
    shakeAt = clock.now
    shakeAmp = amp
    shakeMs = ms
  }

  /** Кадр камеры: точка, взгляд; едет за ms. */
  const FRAMES = {
    chest: { pos: new Vector3(0, 21, 74), look: new Vector3(0, 11, 0) },
    close: { pos: new Vector3(0, 18, 64), look: new Vector3(0, 11, 0) },
    hero: { pos: new Vector3(0, 34, 74), look: new Vector3(0, 24.5, 0) },
    gift: { pos: new Vector3(0, 21, 80), look: new Vector3(0, 5, 0) },
    giftRow: { pos: new Vector3(0, 30, 116), look: new Vector3(0, 3, 8) },
    giftGrid: { pos: new Vector3(0, 28, 136), look: new Vector3(0, 14, 14) },
    row: { pos: new Vector3(0, 30, 112), look: new Vector3(0, 11, 8) },
    hang: { pos: new Vector3(0, 19, 78), look: new Vector3(0, 14.5, 0) },
    boom: { pos: new Vector3(0, 15, 86), look: new Vector3(0, 19, 0) },
    worn: { pos: new Vector3(0, 19, 74), look: new Vector3(0, 15.5, 0) },
    grid: { pos: new Vector3(0, 26, 122), look: new Vector3(0, 21, 14) },
  }
  const move = (to: keyof typeof FRAMES, ms: number, ease = inOut) => {
    const a = cam.pos.clone()
    const b = cam.look.clone()
    const s = cam.side
    const side = to === 'hero' || to === 'worn' ? 1 : 0
    void roomTo('quiet', to === 'gift' || to === 'row' ? 1 : side, ms)
    return clock.tween(
      ms,
      (k) => {
        cam.pos.lerpVectors(a, FRAMES[to].pos, k)
        cam.look.lerpVectors(b, FRAMES[to].look, k)
        cam.side = s + (side - s) * k
      },
      ease,
    )
  }

  const punch = (k: number) => {
    if (!opts.calm) void clock.tween(320, (q) => (cam.punch = k * (1 - q)), outCubic)
  }

  const num = (key: keyof Pose, to: number, ms: number, ease: Ease = outCubic) => {
    const from = st[key]
    return clock.tween(ms, (k) => (st[key] = from + (to - from) * k), ease)
  }
  const roomTo = (key: 'level' | 'glow' | 'show' | 'quiet' | 'spread' | 'groundLit', to: number, ms: number) => {
    const from = room[key]
    // Свет комнаты меняется ступенями.
    return clock.tween(ms, (k) => (room[key] = from + (to - from) * (Math.round(k * 6) / 6)))
  }

  function lightBeam(l: Look, y: number, z: number, w = 1) {
    // У Реликвии столб фиолетовый: золото остаётся жилам и искрам.
    bolts.light(l.beam[l === LIGHT.RELIC ? 1 : 0], l.beam[1], y, z, w)
  }

  /* ── Шаги ── */
  const kit: Kit = {
    clock, room, st, bits, air, rnd, shake, punch, sound, layer, num, roomTo,
    skin: body.skin,
    bone: (name) => body.rig.bone(name),
    flare: (size, c, y = 11) => bolts.flare(size, c, 0, y, 9),
    tone: toneTo,
    toneOf: (r) => TONES[r],
    sparksOf: (r) => SPARKS[r],
    bolt: (c) => bolts.strike(c),
    boltOff: () => bolts.strikeOff(),
    beam: (l, w) => (l ? lightBeam(l, 0, -3, w) : void (bolts.beam.visible = false)),
    chains, cracks, cam,
    hit: (to, c, power, thin) => bolts.hit(to, c, power, thin),
  }
  const acts = actsOf(opts.theme, kit)

  async function arrive(ms: number) {
    if (opts.calm || ms <= 0) return
    // Первое открытие за сеанс: звук падения раскодирован раньше самого падения.
    if (bank) await Promise.race([loadBank(), new Promise((ok) => window.setTimeout(ok, 400))])
    if (dead) return
    chest.visible = true
    if (hand) {
      cam.pos.copy(FRAMES.chest.pos)
      void clock.wait(ms * 0.5).then(() => move('hang', ms * 0.5))
      gate.open = true
    }
    await acts.arrive(ms)
  }

  /* ── Удары игрока ── */
  /** Ударил раньше, чем сундук готов, — удар не пропадает, но больше двух впрок не копим. */
  const gate = { open: false, queue: [] as (Vector3 | null)[], ask: null as (() => void) | null }
  const ray = new Vector3()
  function aimAt(x: number, y: number): Vector3 {
    camera.updateMatrixWorld()
    ray.set((x / size.w) * 2 - 1, 1 - (y / size.h) * 2, 0.5).unproject(camera).sub(camera.position)
    const k = (8 - camera.position.z) / Math.min(-0.001, ray.z)
    const wx = camera.position.x + ray.x * k
    const wy = camera.position.y + ray.y * k
    // Мимо сундука не промахнуться: молния бьёт в ближайшее к курсору место на нём.
    return new Vector3(Math.max(st.x - 6.5, Math.min(st.x + 6.5, wx)), Math.max(st.y + 3, Math.min(st.y + 15, wy)), 8)
  }
  function hit(x?: number, y?: number): boolean {
    if (!gate.open) return false
    if (gate.queue.length < 2) gate.queue.push(x === undefined || y === undefined ? null : aimAt(x, y))
    gate.ask?.()
    return true
  }
  async function nextHit(i: number, hooks: Hooks): Promise<Vector3 | undefined> {
    if (!gate.queue.length && !clock.hurry) {
      hooks.onTurn?.(true)
      await Promise.race([new Promise<void>((ok) => (gate.ask = ok)), clock.wait(AUTO_MS[Math.min(i, AUTO_MS.length - 1)]!)])
      gate.ask = null
    }
    return gate.queue.shift() ?? undefined
  }

  /** Сундук, который разбивает игрок: удары, тишина, падение и взрыв. */
  async function smash(plan: Plan, rarity: Rarity, light: Look, hooks: Hooks, coins: CaseReward[]) {
    const c = col(light.tone)
    const rank = rarityRank(rarity)
    const n = plan.knocks.length
    gate.open = true
    for (let i = 0; i < n; i++) {
      const p = await nextHit(i, hooks)
      if (i === n - 1) {
        gate.open = false
        gate.queue.length = 0
        hooks.onTurn?.(false)
      }
      await acts.knock(plan.knocks[i]!.rarity, plan.knocks[i]!.ms, i, n, p)
    }
    if (plan.hush) {
      const cs = light.spark.map(col)
      for (let i = 0; i < rank * 9; i++) {
        const a = rnd() * Math.PI * 2
        const far = 24 + rnd() * 26
        bits.send(new Vector3(Math.cos(a) * far, 6 + rnd() * 30, Math.sin(a) * far * 0.6), new Vector3(0, 20, 0), plan.hush * (0.5 + rnd() * 0.5), 0.7 + rnd() * 0.8, cs[i % cs.length]!)
      }
    }
    const before = clock.mark()
    await acts.charge(plan.hush, plan.squash, rank, false)
    clock.finishSince(before)
    st.jitter = 0
    st.squash = 1.2
    st.lid = 0.85
    st.slit = 1.9
    st.key = theme?.key ?? 1
    lookTo(light)
    room.level = 0.7
    room.glow = 0.5
    room.pattern = patternOf(rarity)
    room.wave(c, clock.now, 5 + rank, 0.17, 20, 1000)
    if (rank >= rarityRank('EPIC')) room.wave(col(light.beam[0]), clock.now + 130, 4 + rank, 0.17, 9, 1000)
    layer({ t: 'boom', rank })
    bits.emit({ n: plan.cubes, at: new Vector3(0, 10, 1), around: 6, side: 110 + rank * 24, up: 130 + rank * 20, drag: 3, g: 130, colors: light.spark.map(col), size: [0.5, 1.4 + rank * 0.1], life: [700, 1600] })
    acts.strike(rank, c)
    if (rank >= rarityRank('EPIC')) impact = IMPACT_MS
    if (cracks) cracks.ray = 1.7
    // Кадр удара застаёт обломки уже в полёте.
    bits.update(30, clock.now)
    clock.freeze(plan.stop)
    await clock.wait(1)
    st.heat = 1
    if (cracks) cracks.ray = 0
    shake(plan.shake, 280 + rank * 40)
    void move('boom', BLAST_MS + 20, outCubic)
    punch(0.03 + rank * 0.012)
    if (rank >= rarityRank('LEGENDARY')) {
      // Время почти встало, а камера летит вокруг обломков.
      const way = rnd() > 0.5 ? 1 : -1
      cam.orbit = -0.3 * way
      cam.roll = 0.06 * way
      void clock.tween(plan.fly + plan.shade * 0.5, (k) => (cam.orbit = -0.3 * way + 0.42 * way * k), outCubic).then(() => {
        const from = cam.orbit
        void clock.tween(420, (k) => (cam.orbit = from * (1 - k)), inOut)
      })
    }
    void num('lid', LID_OPEN, 300, outBack(1.9))
    void num('squash', 1, 380, outBack(3.4))
    room.level = 1
    room.glow = 1.1
    if (!plan.shade) {
      void roomTo('show', 1, 260)
      void roomTo('glow', 0.6, 900)
    }
    void num('slit', 0.75, 700)
    void num('lamp', 1, 120)
    opening = clock.mark()
    acts.open(rank, c)
    if (plan.beam) lightBeam(light, st.gone ? 0 : 8, -3, 1.3)
    if (coins.length) {
      coins.forEach((r) => spill(r, new Vector3(0, 10, 2), false))
      void clock.tween(900, (k) => hooks.onCoins?.(k), outCubic, 200)
    }
    opened = true
    // Взрыв успевает раскрыться на полном ходу, и только потом время вязнет: замерзают обломки в воздухе, а не куча.
    if (plan.slow) {
      await clock.wait(BLAST_MS)
      const rate = rank >= rarityRank('LEGENDARY') ? 0.13 : SLOW_RATE
      clock.slow(rate, plan.slow, plan.slow * 0.45)
      if (plan.shade) {
        // Время вязнет — комната тонет в темноте: видно обломки и чёрную тень вещи на лучах, а не узор стены.
        room.level = 0.42
        room.groundLit = 0.3
        room.show = 0
        room.glow = 0.5
        if (cracks) cracks.ray = 0.3
        void clock.tween(plan.fly, (k) => cracks && (cracks.ray = 0.3 + 0.75 * k), outCubic)
      }
      if (plan.shade) layer({ t: 'rise', rarity, ms: stretch(plan.fly + plan.shade - CHORD_LEAD[rarity], rate, plan.slow, plan.slow * 0.45) })
    }
  }

  /** Что шло, когда сундук открылся: по этой отметке доигрывается его открытие. */
  let opening: ReadonlySet<unknown> = new Set()

  /** Всё от первого толчка до распахнутой крышки. Возвращается сразу после стоп-кадра: вещь уже летит. */
  async function burst(plan: Plan, rarity: Rarity, light: Look = LIGHT[rarity]) {
    const c = col(light.tone)
    const n = plan.knocks.length
    for (let i = 0; i < n; i++) await acts.knock(plan.knocks[i]!.rarity, plan.knocks[i]!.ms, i, n)
    const rank = rarityRank(rarity)
    const suck = (count: number, ms: number) => {
      const cs = light.spark.map(col)
      for (let i = 0; i < count; i++) {
        const a = rnd() * Math.PI * 2
        const far = 22 + rnd() * 20
        bits.send(new Vector3(Math.cos(a) * far, 4 + rnd() * 26, Math.sin(a) * far * 0.7), new Vector3(0, 9, 0), ms * (0.55 + rnd() * 0.45), 0.8 + rnd() * 0.9, cs[i % cs.length]!)
      }
    }
    if (plan.hush) {
      // Тишина: искры втягиваются в сундук, камера ближе.
      void move('close', plan.hush + plan.squash)
      suck(rank * 5, plan.hush + plan.squash)
    } else if (rank >= rarityRank('RARE')) suck(12, plan.squash)
    // Молния мифики — голос сундука уровня; у своего сундука это время уходит в его собственную тишину.
    const own = !!opts.theme
    // Повтор короче первого раза: движение замаха, не успевшее к удару, доигрывало уже после него — крылья снова закрывали приз.
    const before = clock.mark()
    await acts.charge(plan.hush + (plan.bolt && own ? BOLT_MS : 0), plan.squash, rank, plan.bolt && !own)
    clock.finishSince(before)
    // Удар. Самая сильная поза — и стоп.
    const loud = !theme || theme.bang
    st.jitter = 0
    st.squash = 1.22
    st.y = 1.5
    st.lid = 0.85
    st.slit = 1.9
    st.key = theme?.key ?? 1
    lookTo(light)
    // На стоп-кадре светит только сундук: комната темнее, и луч из щели видно. Заливка приходит следом.
    room.level = 0.6
    room.glow = 0.4
    room.pattern = patternOf(rarity)
    if (loud) {
      room.wave(c, clock.now, 4 + rank, 0.16, 20, 1000)
      if (rank >= rarityRank('EPIC')) room.wave(col(light.beam[0]), clock.now + 130, 3 + rank, 0.16, 9, 1000)
      sound({ t: 'burst' })
      bits.emit({ n: plan.cubes, at: new Vector3(0, 10, 1), around: 5, side: 40 + rank * 7, up: 78 + rank * 7, colors: light.spark.map(col), size: [0.7, 1.7 + rank * 0.08], life: [700, 1500] })
      bolts.flare(26 + rank * 8, col(light.beam[0]), 0, 11, 9)
    }
    acts.strike(rank, c)
    clock.freeze(plan.stop)
    await clock.wait(1)
    clock.slow(SLOW_RATE, plan.slow)
    shake(plan.shake, 240 + rank * 25)
    punch(0.03 + rank * 0.014)
    void num('lid', LID_OPEN, 300, outBack(1.9))
    void num('squash', 1, 380, outBack(3.4))
    void clock.tween(260, (k) => (st.y = Math.sin(Math.min(1, k) * Math.PI) * 4 + 1.5 * (1 - k)))
    void roomTo('level', 1, 200)
    void roomTo('show', 1, 260)
    room.glow = 1
    void roomTo('glow', theme ? 0.6 : 0.8, 900)
    void num('slit', 0.75, 700)
    void num('lamp', 1, 120)
    opening = clock.mark()
    acts.open(rank, c)
    if (plan.beam) lightBeam(light, 8, -3)
    opened = true
  }

  const turnAt = (ms: number) => -Math.PI * 2 * (1 - outCubic(Math.min(1, ms / TURN_MS)))
  const hold = (item: Item3D, size: number): ShelfItem => {
    const holder = new Group()
    holder.add(item.root)
    holder.scale.setScalar(size)
    scene.add(holder)
    item.cells.heatTone.value = heatTone
    return { holder, item, spin: 0 }
  }
  const warm = (item: Item3D | null) => {
    if (!item || dead) return
    gl.compile(item.root, camera, scene)
    item.root.traverse((n) => {
      const mat = (n as Mesh).material as MeshBasicMaterial | undefined
      if (mat?.map) gl.initTexture(mat.map)
    })
  }
  const drop = (s: ShelfItem | null) => {
    if (!s) return
    scene.remove(s.holder)
    s.item.dispose()
  }

  /** Полёт из сундука: вверх с перелётом и один оборот. Дальше вещь стоит лицом (приказ владельца 23.12: «пусть всегда смотрят лицом»). */
  async function fly(s: ShelfItem, ms: number, near?: () => void) {
    s.holder.position.set(0, 9, 1)
    const full = heroFull
    heroFull = HERO_SIZE
    void move('hero', ms + 120, outCubic)
    await clock.tween(
      ms,
      (k) => {
        const up = outBack(1.5)(k)
        s.holder.position.set(0, 9 + (HERO_Y - 9) * up, 1 + 9 * outCubic(k))
        s.holder.scale.setScalar(full * Math.max(0.06, outCubic(Math.min(1, k * 1.25))))
        s.spin = turnAt(k * ms)
        if (k >= NEAR) near?.()
      },
      linear,
    )
  }

  async function light(s: ShelfItem, ms: number) {
    // Силуэт висит, потом загорается клетками.
    await clock.wait(ms * 0.42)
    await clock.tween(ms * 0.58, (k) => (s.item.cells.lit.value = Math.ceil(k * 14) / 14), inQuad)
    s.item.cells.lit.value = 1
    bolts.narrow()
  }

  async function show({ r, plan, item, back, coins = [], worn }: ShowInput, hooks: Hooks) {
    const rarity = stageRarity(r)
    const kind = showOf(r)
    if (opts.calm) {
      hooks.onCoins?.(1)
      return still(r, rarity, item, back, hooks)
    }
    if (opened) await reload(plan)
    const waiting = rattle(item)
    const got = await item
    await waiting
    if (dead) return
    // Шейдер и текстура вещи готовятся, пока сундук ещё закрыт: рывок в полёте был бы заметен.
    warm(got)
    const wearer = plan.worn && worn ? await worn : null
    // Звук раскодирован до первого удара; не успел за секунду — открываем без него.
    if (bank) await Promise.race([loadBank(), new Promise((ok) => window.setTimeout(ok, 1000))])
    if (dead) return wearer?.item.dispose()
    warm(wearer?.item ?? null)
    const glowing = kind === 'gem' ? gemLook(r) : LIGHT[rarity]
    if (plan.hand) await smash(plan, rarity, glowing, hooks, coins)
    else await burst(plan, rarity, glowing)
    if (kind === 'gem') return gemShow(r, hooks)
    const at3d = got ?? plain(r.item!.rarity)
    hero = hold(at3d, HERO_SIZE)
    const cells = at3d.cells
    if (kind === 'fragment') return fragmentShow(r, hero, rarity, hooks)
    if (plan.shade) {
      cells.lit.value = 0
      // Тень Реликвии — золотая: чёрную на обсидиане не видно.
      cells.shade.value.set(rarity === 'RELIC' ? '#ffd36a' : '#07080c')
      await fly(hero, plan.fly)
      void clock.wait(Math.max(0, plan.shade - CHORD_LEAD[rarity])).then(() => layer({ t: 'chord', rarity }))
      await light(hero, plan.shade)
      const l = LIGHT[rarity]
      room.wave(col(l.beam[0]), clock.now, 7, 0.17, 10, 1000)
      bits.emit({ n: 44, at: hero.holder.position, around: 8, tall: 12, side: 96, up: 44, g: 90, colors: l.spark.map(col), size: [0.7, 1.7], life: [700, 1400] })
      if (plan.hand) {
        // Вещь в цвете — комната вспыхивает вместе с аккордом, лучи отступают.
        void roomTo('level', 1, 120)
        void roomTo('show', 1, 160)
        void roomTo('groundLit', 0.8, 160)
        const from = cracks?.ray ?? 0
        void clock.tween(700, (k) => cracks && (cracks.ray = from * (1 - k)), inOut, 260)
        bolts.flare(52, col(l.beam[0]), hero.holder.position.x, HERO_Y, 9)
      } else sound({ t: 'reveal', kind: 'item', rarity })
      clock.freeze(70)
      shake(plan.shake * 0.7, 260)
      hooks.onSeen?.()
      const h = hero
      await clock.tween(240, (k) => h.holder.scale.setScalar(HERO_SIZE * (1 + 0.16 * Math.sin(k * Math.PI))))
      if (wearer) await catchIt(h, wearer, l, hooks)
    } else {
      if (!plan.hand) sound({ t: 'reveal', kind: 'item', rarity })
      let rung = !plan.hand
      const near = () => {
        if (!rung) layer({ t: 'chord', rarity })
        rung = true
        if (kind === 'item') hooks.onSeen?.()
      }
      await fly(hero, plan.fly, near)
    }
    if (kind === 'dup') return crumble(hero, back ?? 0, hooks)
    hooks.onSeen?.()
  }

  /** Герой выпрыгивает к вещи, ловит её обеими руками и приземляется уже в ней. */
  async function catchIt(h: ShelfItem, w: Worn, l: Look, hooks: Hooks) {
    await clock.wait(320)
    // Широкие крылья не заходят под подпись: герой мельче и стоит левее.
    const size = Math.max(17.5, Math.min(WORN_SIZE, 20 / Math.max(0.1, w.wide), 31 / (w.item.tall / 2 + w.high)))
    const aside = 1 + 0.6 * Math.max(0, Math.min(1, (w.wide * size - 12) / 8))
    const man = hold(w.item, size)
    const p = man.holder.position
    const half = (w.item.tall * size) / 2
    const top = HERO_Y - half - 3
    w.arms(1)
    man.spin = 0.9
    layer({ t: 'jump' })
    bolts.narrow()
    // Прыжок сбоку, из-за края окна.
    await clock.tween(360, (k) => {
      p.set(-52 * (1 - k), half + (top - half) * Math.sin((k * Math.PI) / 2) , 14 - 4 * k)
      man.spin = 0.9 * (1 - k)
    }, linear)
    // Поймал: вещь с хлопком становится надетой.
    drop(h)
    w.wear(true)
    hero = man
    hooks.onWorn?.(w.wide * size > 17)
    layer({ t: 'grab' })
    bolts.flare(46, col(l.beam[0]), p.x, HERO_Y - 2, 14)
    room.wave(col(l.beam[0]), clock.now, 6, 0.17, 10, 900)
    bits.emit({ n: 40, at: new Vector3(0, HERO_Y - 2, 10), around: 6, tall: 8, side: 84, up: 40, g: 110, colors: l.spark.map(col), size: [0.6, 1.5], life: [500, 1100] })
    clock.freeze(80)
    await clock.wait(1)
    void move('worn', 420, outCubic)
    const side0 = cam.side
    void clock.tween(420, (k) => (cam.side = side0 + (aside - side0) * k), outCubic)
    void roomTo('groundLit', 1.4, 200)
    await clock.tween(230, (k) => (p.y = top + (half - top) * k), inQuad)
    // Приземление на том месте, где стоял сундук.
    layer({ t: 'thud' })
    shake(1.5, 260)
    room.wave(col(l.tone), clock.now, 7, 0.17, 16, 900)
    bits.emit({ n: 30, at: new Vector3(0, 1, 10), around: 6, side: 70, up: 26, g: 90, colors: [col('#8d93ad'), col('#6d7390'), col(l.beam[0])], size: [0.8, 2], life: [360, 760] })
    clock.freeze(40)
    const { scale } = man.holder
    await clock.tween(300, (k) => {
      const q = 0.8 + 0.2 * outBack(3)(k)
      scale.set(size * (1 + (1 - q) * 0.5), size * q, size)
      p.y = half * q
      w.arms(1 - k * 0.45)
    }, linear)
    scale.setScalar(size)
    p.y = half
    void clock.tween(420, (k) => w.arms(0.55 * (1 - k)), inOut, 620)
  }

  /** Ответ пришёл, а модель ещё едет: сундук подрагивает, а не стоит столбом. */
  async function rattle(until: Promise<unknown>) {
    let ready = false
    const flag = () => void (ready = true)
    until.then(flag, flag)
    await Promise.resolve()
    if (clock.hurry || opts.calm) return void (await until.catch(() => {}))
    for (let i = 0; !ready && !dead; i++) {
      // Каждые полсекунды — толчок, между ними тишина; шаг мелкий, чтобы не ждать конца такта.
      const beat = i % 8
      await clock.tween(60, (k) => {
        const q = beat < 3 ? (beat + k) / 3 : 0
        st.roll = Math.sin(q * Math.PI * 2) * 0.05
        st.lid = Math.abs(Math.sin(q * Math.PI * 2)) * 0.09
      })
      if (beat === 0) sound({ t: 'hit', i: 0, last: false })
    }
    st.roll = st.lid = 0
  }

  /** Без анимаций: крышка открыта, вещь на месте. */
  async function still(r: CaseReward, rarity: Rarity, item: Promise<Item3D | null>, back: number | undefined, hooks: Hooks) {
    toneTo(rarity)
    room.pattern = patternOf(rarity)
    room.show = 1
    room.glow = 0.8
    room.spread = theme ? 1 : 0
    st.lid = LID_OPEN
    st.lamp = 1
    st.slit = 0.6
    opened = true
    cam.pos.copy(FRAMES.hero.pos)
    cam.look.copy(FRAMES.hero.look)
    cam.side = 1
    room.quiet = 1
    const kind = showOf(r)
    const got = kind === 'gem' ? gemItem(r) : kind === 'dup' && back ? voxItem(shardVox()) : ((await item) ?? plain(rarity))
    if (dead) return got.dispose()
    {
      hero = hold(got, HERO_SIZE)
      hero.holder.position.set(0, HERO_Y, 10)
      if (kind === 'fragment' && r.frag) {
        got.cells.show.value = r.frag.done ? 1 : r.frag.have / r.frag.need
        got.cells.ghost.value = 1
        got.cells.edge.value = 0
      }
    }
    if (kind === 'dup') hooks.onCrumble?.()
    hooks.onCount?.(1)
    hooks.onPiece?.(1)
    hooks.onSeen?.()
  }

  /** Крышка захлопывается перед следующей наградой. */
  async function reload(plan: Plan) {
    clock.finishSince(opening)
    bolts.beam.visible = false
    void roomTo('show', 0, 160)
    void roomTo('glow', 0.35, 160)
    void num('slit', 0.3, 160)
    void num('lamp', 0.3, 160)
    await acts.close(plan.knocks.length ? 200 : 130)
    st.squash = 0.86
    sound({ t: 'hit', i: 0, last: false })
    shake(0.3, 120)
    await num('squash', 1, 130, outBack(3))
  }

  /** Ни модели, ни картинки: блок цвета редкости, имя скажет подпись. */
  const plain = (r: Rarity) => voxItem(blockVox(LIGHT[r].tone), 0.4)
  const gemItem = (r: CaseReward) => voxItem(r.kind === 'rubies' ? rubyVox() : shardVox(), r.kind === 'rubies' ? 0.42 : 0.16)

  /** Мелкие камни высыпаются и ложатся на пол. */
  function spill(r: CaseReward, at: Vector3, alone = true) {
    const ruby = r.kind === 'rubies'
    if (alone) dropGems()
    const small = voxGeometry(ruby ? rubyVox([0, 1, 2, 3, 3, 2], false) : shardVox(true), 0.15)
    const swarm = new Swarm(small, new MeshBasicMaterial({ vertexColors: true }), 30, rnd, 0.45)
    gems.push(swarm)
    scene.add(swarm.mesh)
    const n = gemCount(r.amount ?? 0)
    const white = [new Color(1, 1, 1)]
    void (async () => {
      for (let i = 0; i < n && !dead; i++) {
        swarm.emit({ n: 1, at, around: 3, side: 38, up: 96, g: 190, size: [3.2, 4.2], life: [9999, 9999], colors: white, stay: true, upright: true })
        if (i % 3 === 0) bank ? layer({ t: 'gem' }) : sound({ t: 'coin', i: i / 3 })
        await clock.wait(34)
      }
    })()
    bits.emit({ n: 14, at, side: 40, up: 90, colors: gemLook(r).spark.map(col) })
  }

  async function gemShow(r: CaseReward, hooks: Hooks) {
    spill(r, new Vector3(0, 10, 2))
    hero = hold(gemItem(r), HERO_SIZE)
    heroFull = HERO_SIZE * 0.8
    void clock.tween(640, (k) => (k > 0 && hooks.onSeen?.(), hooks.onCount?.(k)), outCubic, 160)
    await fly(hero, 460)
    sound({ t: 'reveal', kind: r.kind === 'rubies' ? 'rubies' : 'shards' })
    await clock.wait(320)
  }

  function dropGems() {
    for (const g of gems) {
      scene.remove(g.mesh)
      g.dispose()
    }
    gems.length = 0
  }

  /** Вещь-тень поднимается, недостающие куски прилетают из сундука и встают на места. */
  async function fragmentShow(r: CaseReward, s: ShelfItem, rarity: Rarity, hooks: Hooks) {
    const { cells } = s.item
    const gain = r.amount ?? 1
    const need = r.frag?.need || Math.max(1, gain)
    const done = !!r.frag?.done
    const to = done ? 1 : Math.min(0.97, (r.frag?.have ?? gain) / need)
    const from = Math.max(0, to - gain / need)
    const full = r.item!.rarity
    cells.ghost.value = 1
    cells.show.value = from
    await fly(s, 420)
    hooks.onSeen?.()
    const n = fragPieces(gain)
    const colors = LIGHT[full].spark.map(col)
    const hits: Promise<void>[] = []
    let landed = 0
    let over = false
    for (let i = 0; i < n; i++) {
      hits.push(
        new Promise<void>((ok) => {
          const p = s.holder.position
          const a = (i / n) * Math.PI * 2
          bits.send(new Vector3(Math.cos(a) * 3, 10, 2), new Vector3(p.x + Math.cos(a) * 4, p.y + Math.sin(a) * 5, p.z), clock.hurry ? 1 : 300, 2.6, colors[(i % 2) + 1]!, ok)
        }).then(() => {
          if (over) return
          const k = ++landed / n
          cells.show.value = from + (to - from) * k
          hooks.onPiece?.(k)
          sound({ t: 'piece', i })
          bits.emit({ n: 5, at: s.holder.position, around: 6, side: 30, up: 24, g: 90, colors, size: [0.5, 1], life: [260, 520] })
          s.holder.scale.setScalar(HERO_SIZE * 1.07)
          void clock.tween(90, (q) => s.holder.scale.setScalar(HERO_SIZE * (1.07 - 0.07 * q)))
        }),
      )
      await clock.wait(FRAG_STEP_MS)
    }
    if (clock.hurry) {
      cells.show.value = to
      hooks.onPiece?.(1)
    } else await Promise.all(hits)
    over = true
    cells.edge.value = 0
    if (!done) return
    // Последний кусок: вещь собрана — теперь её праздник.
    cells.ghost.value = 0
    cells.show.value = 1
    const c = col(LIGHT[full].tone)
    toneTo(full)
    room.pattern = patternOf(full)
    room.glow = 1.1
    room.wave(c, clock.now, 7, 0.16, 20, 1000)
    bits.emit({ n: 44, at: s.holder.position, around: 8, tall: 12, side: 64, up: 50, g: 100, colors, size: [0.7, 1.6], life: [600, 1300] })
    sound({ t: 'reveal', kind: 'item', rarity: rarityRank(full) > rarityRank(rarity) ? full : rarity })
    clock.freeze(90)
    shake(1.2)
    await clock.tween(280, (k) => s.holder.scale.setScalar(HERO_SIZE * (1 + 0.18 * Math.sin(k * Math.PI))))
  }

  /** Повтор: вещь узнали, она дрогнула и рассыпалась в осколки, осколки собрались в кристалл. */
  async function crumble(s: ShelfItem, back: number, hooks: Hooks) {
    await clock.wait(420)
    const x = s.holder.position.x
    await clock.tween(180, (k) => (s.holder.position.x = x + Math.sin(k * 40) * 0.5 * k))
    s.holder.position.x = x
    sound({ t: 'crumble' })
    const colors = SHARD_LOOK.spark.map(col)
    const p = s.holder.position
    const { show: left } = s.item.cells
    let at = 0
    lookTo(SHARD_LOOK)
    hooks.onCrumble?.()
    await clock.tween(460, (k) => {
      const step = Math.ceil(k * 9)
      left.value = 1 - step / 9
      for (; at < step; at++) bits.emit({ n: 9, at: p, around: 8, tall: 13, side: 16, up: 18, g: 60, colors, size: [1, 1.9], life: [500, 900] })
    })
    drop(s)
    if (!back) return
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2
      bits.send(new Vector3(p.x + Math.cos(a) * 14, p.y - 8 + Math.sin(a * 3) * 9, p.z), p, 200 + rnd() * 160, 1.3, colors[i % 4]!)
    }
    hero = hold(voxItem(shardVox(), 0.16), HERO_SIZE)
    hero.holder.position.copy(p)
    const h = hero
    void clock.tween(620, (k) => hooks.onCount?.(k), outCubic, 120)
    await clock.tween(420, (k) => h.holder.scale.setScalar(HERO_SIZE * 0.8 * Math.max(0.02, k)), outBack(2.2), 160)
    sound({ t: 'reveal', kind: 'shards' })
  }

  /* ── Ряд ── */
  /** Пока идёт следующая награда, полученные стоят слева от сундука. */
  const parkAt = (i: number) => new Vector3(-18.5 - (i % 2) * 10, 5.6, 12 - Math.floor(i / 2) * 11 - (i % 2) * 8)
  const spots = new Map<number, { at: Vector3; w: number }>()

  const glide = (s: ShelfItem, to: Vector3, size: number, ms: number, hop: number) => {
    const from = s.holder.position.clone()
    const k0 = s.holder.scale.x
    return clock.tween(opts.calm ? 0 : ms, (k) => {
      const e = inOut(k)
      s.holder.position.lerpVectors(from, to, e)
      s.holder.position.y += Math.sin(k * Math.PI) * hop
      s.holder.scale.setScalar(k0 + (size - k0) * e)
    })
  }

  async function shelve(slot: number) {
    const s = hero
    hero = null
    gems.forEach((g) => g.sweep())
    bolts.beam.visible = false
    if (s) {
      shelf.set(slot, s)
      void glide(s, parkAt(slot), 8.4, 380, 4)
    }
    await move('chest', opts.calm ? 0 : 340)
  }

  /** Все стоят на одной полке, подписи начинаются на одной высоте. */
  async function lineup(row: Place[], rewardOf: (i: number) => CaseReward) {
    // Подписи важнее рисунка: стена притихает, пол перед вещами темнеет.
    void roomTo('show', 0.3, 300)
    void roomTo('glow', 0.45, 300)
    // Сундук своё отдал и уходит под пол: в середине встаёт вещь.
    void num('y', -34, opts.calm ? 0 : 380, inQuad).then(() => (st.gone = 1))
    void num('slit', 0, 200)
    void num('lamp', 0, 200)
    centred = true
    room.side(false, -8)
    for (const { i, x, size, w } of row) {
      spots.set(i, { at: new Vector3(x, 0, 27), w })
      const s = shelf.get(i)
      if (!s) continue
      const gem = showOf(rewardOf(i)) === 'gem'
      // Рубин шире, чем высок: по высоте он вышел бы вдвое тяжелее осколка.
      const own = gem && rewardOf(i).kind === 'rubies' ? size * 0.77 : size
      void glide(s, new Vector3(x, 2.4 + (gem ? size : s.item.tall * own) / 2, 26), own, 420, 6)
    }
    await move('row', opts.calm ? 0 : 460)
  }

  /* ── ×10 ── */
  const dim = (to: number, ms: number, but?: ShelfItem) => {
    const all = [...shelf.values()].filter((s) => s !== but).map((s) => s.item.cells.dim)
    const from = all[0]?.value ?? 1
    void clock.tween(ms, (k) => all.forEach((d) => (d.value = from + (to - from) * k)))
  }
  const cellAt = (i: number, of: number) => {
    const cols = Math.ceil(of / 2)
    const c = i % cols
    const row = Math.floor(i / cols)
    return new Vector3((c - (cols - 1) / 2) * 17.4, row ? 13.6 : 34.8, 14)
  }

  async function batch(cells: CellInput[], plan: Plan, repeat: boolean, onOpen: (i: number) => void, onStar: (on: boolean) => void) {
    const n = cells.length
    alive = false
    const rar = cells.map((c) => c.r.item?.rarity)
    const best = rar.reduce<Rarity>((b, r) => (rarityRank(r) > rarityRank(b) ? r! : b), 'COMMON')
    const toneOf = (r: CaseReward) => (r.item ? col(LIGHT[r.item.rarity].tone) : col(r.kind === 'rubies' ? '#f23a54' : '#3fb0ff'))
    const cell = 12.6
    for (let i = 0; i < n; i++) spots.set(i, { at: cellAt(i, n).add(new Vector3(0, -cell / 2 - 0.4, 0)), w: 17.4 })
    if (!opts.calm) {
      await rattle(cells[n - 1]!.item)
      await burst({ ...plan, beam: false }, rarityRank(best) > rarityRank('EPIC') ? 'EPIC' : best)
      void move('grid', 700, outCubic)
      const map = mysteryTexture()
      const geo = new BoxGeometry(1, 1, 1)
      mystery = { geo, map, mats: [], cubes: [] }
      for (let i = 0; i < n; i++) {
        const mat = new MeshBasicMaterial({ map, color: toneOf(cells[i]!.r) })
        const cube = new Mesh(geo, mat)
        cube.scale.setScalar(0.01)
        scene.add(cube)
        mystery.mats.push(mat)
        mystery.cubes.push(cube)
      }
      const flights = mystery.cubes.map((cube, i) =>
        clock.tween(
          460,
          (k) => {
            const to = cellAt(i, n)
            const e = outCubic(k)
            cube.position.set(to.x * e, 9 + (to.y - 9) * e + Math.sin(k * Math.PI) * 12, to.z * e)
            cube.rotation.set((1 - e) * 6, (1 - e) * 5 + 0.35 * (1 - e), 0)
            cube.scale.setScalar(9.4 * Math.max(0.05, Math.min(1, e * 1.2)))
            if (k === 0) sound({ t: 'coin', i })
          },
          linear,
          i * 55,
        ),
      )
      await clock.wait(n * 55 + 120)
      // Сундук своё отдал: рассыпается блоком, место — вещам.
      const cs = [toneOf(cells[0]!.r), col(opts.color), col('#6d737b')]
      bits.emit({ n: 50, at: new Vector3(0, 6, 0), around: 8, side: 40, up: 40, colors: cs, size: [1, 2.2] })
      chest.visible = shadow.visible = false
      st.lamp = 0
      sound({ t: 'crumble' })
      await Promise.all(flights)
      void roomTo('show', 0, 200)
      void roomTo('glow', 0.4, 200)
    } else {
      chest.visible = shadow.visible = false
      cam.pos.copy(FRAMES.grid.pos)
      cam.look.copy(FRAMES.grid.look)
      cam.side = 0
    }
    const beats = batchBeats(rar, repeat)
    let past = 0
    for (let i = 0; i < n; i++) {
      const { r: prize, item: coming } = cells[i]!
      // Рубин шире, чем высок: в полный размер он закрывает соседей.
      const sizeOf = prize.kind === 'rubies' && !prize.item ? cell * 0.77 : cell
      const to = cellAt(i, n)
      const last = i === n - 1
      const r = rar[i]
      const hot = !!r && rarityRank(r) >= rarityRank('EPIC')
      const c = toneOf(prize)
      const cube = mystery?.cubes[i]
      const wait = beats[i]! - past
      past = beats[i]!
      const star = last && !opts.calm && rarityRank(r) >= rarityRank('RARE')
      if (star) {
        // Лучший выходит вперёд, остальные гаснут.
        room.pattern = 'none'
        void roomTo('level', 0.35, 200)
        onStar(true)
        dim(0.22, 240)
        setTone(c)
        await clock.tween(wait * 0.5, (k) => cube!.position.lerpVectors(to, new Vector3(0, 25, 46), k), inOut)
        for (let q = 0; q < 2; q++) {
          sound({ t: 'up', rarity: r! })
          room.wave(c, clock.now, 4, 0.16, 16, 700)
          await clock.tween(wait * 0.25, (k) => {
            cube!.scale.setScalar(9.4 * (1 + Math.sin(k * Math.PI) * (0.18 + q * 0.12)))
            cube!.rotation.z = Math.sin(k * Math.PI * 4) * (0.08 + q * 0.06)
          })
        }
      } else if (cube) {
        if (hot) await clock.tween(wait, (k) => ((cube.rotation.z = Math.sin(k * 26) * 0.14 * k), cube.scale.setScalar(9.4 * (1 + 0.16 * k))))
        else await clock.wait(wait)
      }
      const got = (await coming) ?? null
      if (dead) return got?.dispose()
      if (cube) {
        cube.visible = false
        bits.emit({ n: star ? 90 : hot ? 26 : 12, at: cube.position, around: 4, side: star ? 80 : 34, up: star ? 60 : 30, g: 110, colors: [c, c.clone().multiplyScalar(0.5), new Color(1, 1, 1)], size: [0.8, star ? 2 : 1.6], life: [420, star ? 1300 : 760] })
      }
      sound(last && hot ? { t: 'best', rarity: r } : { t: 'flip', rarity: r })
      const item = got ?? (prize.item ? plain(prize.item.rarity) : gemItem(prize))
      {
        const s = hold(item, sizeOf)
        s.holder.position.copy(to)
        shelf.set(i, s)
        if (star) {
          const front = new Vector3(0, 25, 46)
          s.holder.position.copy(front)
          room.level = 1
          room.glow = 1.1
          room.pattern = patternOf(r!)
          void roomTo('show', 1, 200)
          room.wave(c, clock.now, 7, 0.17, 20, 1000)
          clock.freeze(110)
          shake(1.6)
          await clock.tween(520, (k) => {
            s.holder.scale.setScalar(20 * Math.max(0.05, outBack(1.8)(Math.min(1, k * 1.6))))
            s.spin = turnAt(k * 520)
          })
          await clock.wait(repeat ? 350 : 750)
          dim(1, 300, s)
          onStar(false)
          onOpen(i)
          await clock.tween(340, (k) => {
            s.holder.position.lerpVectors(front, to, k)
            s.holder.scale.setScalar(20 + (sizeOf - 20) * k)
          }, inOut)
          continue
        }
        if (!opts.calm) void clock.tween(200, (k) => s.holder.scale.setScalar(sizeOf * Math.max(0.05, k)), outBack(2.4))
      }
      if (hot) room.wave(c, clock.now, 4, 0.16, 16, 700)
      onOpen(i)
    }
    // Десять подписей поверх стены: она темнеет, вещи — нет.
    room.level = 1
    void roomTo('level', 0.5, 400)
    void roomTo('show', 0.28, 400)
    void roomTo('glow', 0.4, 400)
  }

  /* ── Подарок ── */
  const gift = giftSteps({
    clock, room, bits, st, shake, sound, move, num, roomTo, spill,
    hold: (item, size) => (warm(item), hold(item, size)),
    calm: opts.calm,
    look: lookTo,
    gem: gemItem,
    beam: (l) => (l ? lightBeam(l, 0, -14) : void (bolts.beam.visible = false)),
    put: (i, s) => void shelf.set(i, s as ShelfItem),
    spot: (i, at, w) => void spots.set(i, { at, w }),
    dead: () => dead,
  })
  const plainLook = (tone: string): Look => ({ tone, spark: ['#ffffff', tone, `#${col(tone).multiplyScalar(0.45).getHexString()}`], beam: [`#${col(tone).lerp(new Color(1, 1, 1), 0.55).getHexString()}`, tone] })
  const asDrop = (d: DropReward): DropInput => ({
    item: d.gem ? null : d.item && d.item.then((x) => x ?? (d.rarity ? plain(d.rarity) : null)),
    gem: d.gem,
    look: d.gem ? gemLook(d.gem) : d.rarity ? LIGHT[d.rarity] : plainLook(d.tone ?? opts.color),
    rank: d.gem ? 1 : forceOf(d.rarity),
  })

  /* ── Кадр ── */
  let raf = 0
  let last = 0
  let dead = false
  let ratio = 1
  let size = { w: 1, h: 1 }
  const aim = new Vector3()
  /** 0 — всё, 1 — вдвое меньше кубиков, 2 — и этого много: показ картинкой. */
  let level = 0
  /** Показ уже отдан картинкам: время идёт, кадры не рисуем. */
  let blind = false
  /** Эффекты и эмоции играют вживую, когда вещей немного и ПК тянет; иначе — готовым кадром. */
  let alive = !opts.calm && device !== 'low'
  const coarse = () => {
    level = 1
    bits.thin = 0.5
    if (cracks) cracks.thin = true
    alive = false
  }
  if (device === 'low') coarse()

  const turn = (s: ShelfItem, i: number) => {
    const t = clock.now / 1000
    s.item.root.rotation.y = s.item.yaw + s.spin + (opts.calm ? 0 : Math.sin(t * 1.5 + i) * SWAY)
    s.item.root.rotation.x = s.item.tilt ?? 0
    s.item.root.position.y = opts.calm ? 0 : Math.sin(t * 1.8 + i) * 0.025
    s.item.tick?.(alive ? clock.dt : 0)
  }

  function step(ms: number) {
    clock.tick(ms)
    gift.idle()
    const now = clock.now
    const dt = clock.dt
    air.begin()
    body.skin.begin()
    if (chest.visible && !opts.calm) acts.frame?.(dt, now)
    air.end()
    body.skin.end()
    body.pose(st, now)
    const { open } = body
    chains?.shade(st.key)
    chains?.update(dt, now, hook)
    cracks?.update(now, st.x, hero ? hero.holder.position.y - 8 : st.y)
    sky.intensity = SKY * st.key
    sun.intensity = SUN * st.key
    lamp.intensity = (st.lamp + open * 0.6) * 260
    lamp.position.y = 11 + st.y
    // Свет из щели: тот же, что бьёт лучами, ложится на пол, стену и вещь.
    const lit = chest.visible ? st.slit * (0.25 + 0.75 * open) : 0
    room.slitOpen = Math.min(1, st.lidOff || st.lidUp > 1 ? 1 : st.lid / 1.2)
    room.slitGain = lit * 0.5
    room.slitY = st.y
    bolts.update(now)
    bits.update(dt, now)
    for (const g of gems) g.update(dt, now)
    room.update(now)
    if (hero) {
      turn(hero, 0)
      hero.item.cells.heat.value = lit * Math.max(0, 1 - (hero.holder.position.y - 9) / 46)
    }
    shelf.forEach(turn)

    // Камера: сдвиг в сторону под подпись и тряска целыми шагами по 1/30 с.
    const high = (2 * Math.tan(((FOV / 2) * Math.PI) / 180) * cam.pos.z) / camera.zoom
    const dx = cam.side * shift.x * high * camera.aspect
    const dy = -cam.side * shift.y * high
    const age = now - shakeAt
    let sx = 0
    let sy = 0
    if (age < shakeMs || clock.held) {
      const k = clock.held ? 0.5 : (1 - age / shakeMs) ** 2
      const f = Math.floor((clock.held ? performance.now() : now) / 33)
      sx = (f % 2 ? 1 : -1) * shakeAmp * k * 0.7
      sy = (f % 3 ? 1 : -1) * shakeAmp * k
    }
    // Парящий сундук камера ведёт за собой, а приземление качает её вниз.
    const up = (1 - cam.side) * Math.min(10, Math.max(0, st.y)) * 0.55
    // Кубики темы темнеют там же, где комната, — под подписью.
    const right = shift.x > 0
    hush.value.set((right ? 0.5 * size.w : 0.36 * size.h) * ratio, 0.015 * size.w * ratio, centred ? 0 : room.quiet, right ? 1 : 2)
    aim.set(cam.look.x + dx + sx, cam.look.y + dy + sy + up, cam.look.z)
    camera.position.set(cam.pos.x + dx + sx, cam.pos.y + dy + sy + up * 0.5, cam.pos.z)
    if (cam.orbit) {
      const ox = camera.position.x - aim.x
      const oz = camera.position.z - aim.z
      const a = Math.cos(cam.orbit)
      const b = Math.sin(cam.orbit)
      camera.position.x = aim.x + ox * a + oz * b
      camera.position.z = aim.z + oz * a - ox * b
    }
    camera.position.lerp(aim, cam.punch + cam.push)
    camera.lookAt(aim)
    if (cam.roll) camera.rotateZ(cam.roll)
    if (blind) return
    if (impact > 0) return flash(ms)
    gl.render(scene, camera)
  }

  /** Угол сундука в мире: цепь держится за него, как бы он ни качался. */
  const hook = (local: Vector3, out: Vector3) => void body.point(local, out)

  let impact = 0
  const ink = new MeshBasicMaterial({ color: 0x000000 })
  /** Кадр удара: комнаты и света нет, только силуэты обломков, цепей и сундука. */
  function flash(ms: number) {
    const first = impact > IMPACT_MS / 2
    impact -= ms
    ink.color.setHex(first ? 0x000000 : 0xffffff)
    // Во второй половине из места удара расходятся белые клинья.
    if (cracks) cracks.rays.visible = !first
    gl.setClearColor(first ? room.slitTone : 0x050608, 1)
    scene.overrideMaterial = ink
    camera.layers.set(0)
    cracks?.rays.layers.set(0)
    gl.render(scene, camera)
    camera.layers.enable(1)
    cracks?.rays.layers.set(1)
    scene.overrideMaterial = null
    gl.setClearColor(0x050608, 1)
  }

  /** Все шейдеры сцены — до первого кадра, пока окно ещё чёрное: рывок посреди ударов был бы виден. */
  function prewarm() {
    const all = [bits.mesh, air.mesh, body.skin.mesh, chains?.mesh, cracks?.rays, ...bolts.all].filter((m) => !!m)
    const was = all.map((m) => m.visible)
    all.forEach((m) => (m.visible = true))
    gl.setScissorTest(true)
    gl.setScissor(0, 0, 1, 1)
    gl.render(scene, camera)
    if (hand) (impact = IMPACT_MS), flash(0)
    impact = 0
    gl.setScissorTest(false)
    all.forEach((m, i) => (m.visible = was[i]!))
  }

  /** Кадры дольше 1/50 с — сначала мельче резкость, потом меньше деталей; и этого мало — отдаём показ картинкам. */
  let slow = 0
  let seen = 0
  let bad = 0
  function pace(ms: number) {
    if (++seen < 8 || ms > 200) return
    slow = slow ? slow * 0.88 + ms * 0.12 : ms
    if (seen % 12) return
    if (slow < 21) return void (bad = 0)
    if (ratio > MIN_RATIO) ratio = Math.max(MIN_RATIO, ratio * (slow > 34 ? 0.6 : 0.78))
    else if (level < 1) coarse()
    else if (slow > 34 && ++bad >= 4) return void ((blind = opts.onSlow?.() ?? true))
    else return
    if (ratio < 0.8 && level < 1) coarse()
    slow = 0
    apply()
  }
  function apply() {
    gl.setPixelRatio(ratio)
    gl.setSize(size.w, size.h, false)
  }

  function frame(now: number) {
    raf = 0
    if (dead) return
    if (!renderLive()) return
    const real = last ? now - last : 16
    last = now
    pace(real)
    step(Math.min(50, real))
    raf = requestAnimationFrame(frame)
  }
  const wake = () => {
    if (dead || raf || manual) return
    last = 0
    raf = requestAnimationFrame(frame)
  }
  const offGate = onRenderGate(wake)

  const lost = (e: Event) => {
    e.preventDefault()
    if (dead) return
    noteContextLost()
    opts.onLost()
  }
  canvas.addEventListener('webglcontextlost', lost)

  // Раскадровка и замер (scripts вне сборки): кадр по шагам вместо rAF.
  let manual = import.meta.env.DEV && new URLSearchParams(location.search).has('manual')
  if (import.meta.env.DEV) {
    ;(window as unknown as { __chestfx?: unknown }).__chestfx = {
      manual() {
        manual = true
        cancelAnimationFrame(raf)
        raf = 0
      },
      auto() {
        manual = false
        wake()
      },
      step,
      now: () => clock.now,
      info: () => ({ ...gl.info.render, ratio, level, geometries: gl.info.memory.geometries, textures: gl.info.memory.textures }),
    }
  }

  chest.visible = !opts.bare
  if (hand) {
    // Свет, лучи и сама комната в кадр удара не попадают: там одни силуэты.
    for (const m of [room.mesh, ...body.soft, ...bolts.all, cracks!.rays]) m.layers.set(1)
    camera.layers.enable(1)
    prewarm()
  }
  if (!opts.calm) st.y = 200
  wake()

  return {
    arrive,
    present: (onLand) => ((centred = true), gift.present(opts.tint && opts.tier === 'COMMON' ? FROST : GIFT_LOOK[opts.tier], TIER_RANK[opts.tier], onLand)),
    async take() {
      await gift.take()
      centred = false
      room.eye(EYE)
      room.side(shift.x > 0)
    },
    drop(list, hooks) {
      centred = true
      const all = list.map(asDrop)
      const rankAt = (i: number) => rarityRank(list[i]!.rarity ?? undefined)
      const top = list.reduce((b, _, i) => (rankAt(i) > rankAt(b) ? i : b), 0)
      if (list.length > 1) shadow.visible = false
      else st.z = 6
      return gift.drop(all, all[top]!, list[top]!.rarity ?? null, hooks)
    },
    wait: rattle,
    show,
    shelve,
    lineup,
    batch,
    rush: (until) => clock.rush(until),
    hit,
    setShift(x, y) {
      shift.x = x
      shift.y = y
      if (!centred) room.side(x > 0)
    },
    place(i) {
      const spot = spots.get(i)
      if (!spot) return { x: size.w / 2, y: size.h / 2, w: 200 }
      camera.updateMatrixWorld()
      const v = spot.at.clone().project(camera)
      const r = spot.at.clone().add(new Vector3(spot.w, 0, 0)).project(camera)
      return { x: ((v.x + 1) / 2) * size.w, y: ((1 - v.y) / 2) * size.h, w: ((r.x - v.x) / 2) * size.w }
    },
    resize(w, h) {
      if (w < 1 || h < 1) return
      size = { w, h }
      ratio = Math.min(seen ? ratio : Infinity, device === 'high' ? Infinity : 1, fieldPixelRatio(w, h, window.devicePixelRatio || 1, device))
      camera.aspect = w / h
      // Окно выше своей ширины: отъезжаем, чтобы ряд наград и высокая вещь не резались краем.
      camera.zoom = Math.min(1, w / h / 1.5)
      camera.updateProjectionMatrix()
      apply()
      // Новый размер стирает холст, а стоящий кадр сам себя не перерисует.
      if (blind) gl.render(scene, camera)
    },
    dispose() {
      if (dead) return
      dead = true
      cancelAnimationFrame(raf)
      offGate()
      clock.dispose()
      timers.forEach((x) => window.clearTimeout(x))
      bank?.dispose()
      canvas.removeEventListener('webglcontextlost', lost)
      drop(hero)
      shelf.forEach(drop)
      shelf.clear()
      dropGems()
      bits.dispose()
      air.dispose()
      room.dispose()
      body.dispose()
      bolts.dispose()
      chains?.dispose()
      cracks?.dispose()
      ink.dispose()
      mystery?.geo.dispose()
      mystery?.mats.forEach((m) => m.dispose())
      mystery?.map.dispose()
      gl.dispose()
      releaseShared()
      gl.forceContextLoss()
    },
  }
}

export { loadItem3D, loadWorn }
