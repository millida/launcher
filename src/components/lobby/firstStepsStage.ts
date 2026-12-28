import {
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Vector3,
  type Object3D,
} from 'three'
import type { SkinAnimId, SkinViewEngine } from '../../vendor/mine3d'
import type { Mine3dModule } from '../../lib/mine3d'
import { MILLIDA_LIGHT, cosmeticModel, paintStill } from '../../lib/characterStage'
import { catalogKnowing } from '../../lib/gameProfile'
import { buildCosmetic, type CosmeticPiece } from '../../lib/cosmeticModel'
import { defaultVariant } from '../../lib/cosmeticVariants'
import { stand } from '../../lib/facing'
import { heroSpot, type HeroSpot } from './lobbyKeep'

/**
 * Сцена первых шагов — та же, что в лобби: движок и герой её, здесь только то, что стоит вокруг.
 * Скин — ряд героев по бокам, выбранный выбегает в центр, прежний встаёт на его место; нимб висит над головой и садится;
 * друг — второй рядом; игра — герой один. Лёгкий режим и reduced motion: всё сразу на местах.
 */
export interface Fighter {
  skin: HTMLImageElement
  slim: boolean
}
/** Где фигура на экране, в пикселях сцены: по этим местам лежат кнопки и таблички. */
export interface FigureBox {
  x: number
  y: number
  w: number
  h: number
}

/** Камера движка смотрит с азимута (-0.58, 0.78): сцена доворачивается к ней лицом. */
const FACE_CAMERA = Math.atan2(-0.58, 0.78)
/** Ступни фигуры и пол — на 16 единиц ниже её начала. */
const FEET = 16
const HOME: HeroSpot = { x: 0, y: 0, z: 0, yaw: 0 }
/** Герой и друг рядом: пара по центру кадра. */
const PAIR = 11.5
const RUN_MS = 260
/** Пока новый скин ложится на героя, его заслоняет выбежавший. */
const MEET_MS = 140
/** Насколько выше головы висит нимб, пока его не забрали. */
const HALO_UP = 2.2
const STEP_MS = 340

/** Ряд бойцов: ближе к герою — ближе к камере; `k` ширины сцены сводит крайних в узком окне. */
const LINE: readonly HeroSpot[] = [
  { x: -21, y: 0, z: -7, yaw: 0.3 },
  { x: 21, y: 0, z: -7, yaw: -0.3 },
  { x: -38, y: 0, z: -17, yaw: 0.42 },
  { x: 38, y: 0, z: -17, yaw: -0.42 },
  { x: -56, y: 0, z: -28, yaw: 0.52 },
  { x: 56, y: 0, z: -28, yaw: -0.52 },
]

const smooth = (u: number) => u * u * (3 - 2 * u)
const out = (u: number) => 1 - (1 - u) ** 3
/** Посадка с одним лёгким отскоком. */
const land = (u: number) => (u < 0.72 ? (u / 0.72) ** 2 : 1 - 0.12 * Math.sin(((u - 0.72) / 0.28) * Math.PI))
const mix = (a: HeroSpot, b: HeroSpot, u: number): HeroSpot => ({
  x: a.x + (b.x - a.x) * u,
  y: a.y + (b.y - a.y) * u,
  z: a.z + (b.z - a.z) * u,
  yaw: a.yaw + (b.yaw - a.yaw) * u,
})

let blotMap: CanvasTexture | null = null
/** Мягкое пятно под ногами: штатная тень движка стоит в центре и за героем не ходит. */
function blot(): Mesh {
  if (!blotMap) {
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const g = c.getContext('2d')!
    const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    fade.addColorStop(0, 'rgba(0,0,0,0.5)')
    fade.addColorStop(0.55, 'rgba(0,0,0,0.24)')
    fade.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = fade
    g.fillRect(0, 0, 64, 64)
    blotMap = new CanvasTexture(c)
  }
  const mesh = new Mesh(new PlaneGeometry(24, 18), new MeshBasicMaterial({ map: blotMap, transparent: true, depthWrite: false }))
  mesh.rotation.x = -Math.PI / 2
  mesh.renderOrder = -1
  return mesh
}

function free(root: Object3D, keep?: CanvasTexture | null) {
  root.parent?.remove(root)
  root.traverse((node) => {
    const mesh = node as Mesh
    mesh.geometry?.dispose()
    const list = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
    for (const m of list as MeshBasicMaterial[]) {
      if (m.map && m.map !== keep) m.map.dispose()
      m.dispose()
    }
  })
}

type Worn = { part: Object3D; object: Object3D }

export class FirstStepsStage {
  private readonly root = new Group()
  private readonly heroBlot = blot()
  private readonly blots: Mesh[] = []
  private spots: HeroSpot[] = []
  private swap: { i: number; old: Fighter; wear: () => void; worn: boolean; back: boolean } | null = null
  private halo: { piece: CosmeticPiece; base: number }[] = []
  /** Номер показа: шаг сменился, пока грузился прежний, — прежний на сцену уже не выходит. */
  private show = 0
  private readonly tweens = new Map<string, { from: number; ms: number; step: (u: number) => void; done?: () => void }>()
  private raf = 0
  private late: ReturnType<typeof setTimeout> | undefined
  private rest: ReturnType<typeof setTimeout> | undefined
  private bob = false
  private closed = false
  /** Куда сообщать места фигур: кнопки над ними. */
  onBoxes: ((boxes: (FigureBox | null)[]) => void) | null = null

  constructor(
    private readonly engine: SkinViewEngine,
    private readonly m3d: Mine3dModule,
    private readonly still: boolean,
  ) {
    engine.setStageYaw(FACE_CAMERA)
    stand(engine, 'face', 0)
    engine.setContactShadowVisible(false)
    engine.addStageProp(this.root)
    this.root.add(this.heroBlot)
    this.hero(HOME)
    this.pose('idle')
  }

  /** Есть ли движение: в лёгком режиме всё встаёт сразу. */
  get lively(): boolean {
    return !this.still && this.engine.running
  }

  // ── общее ──────────────────────────────────────────────────────────────────

  private hero(at: HeroSpot) {
    heroSpot.at = at
    this.engine.setMainSpot(at)
    this.heroBlot.position.set(at.x, -FEET + 0.05, at.z)
  }

  private pose(id: SkinAnimId, ms = 0) {
    clearTimeout(this.rest)
    this.engine.setAnimation(this.m3d.createSkinAnimation(this.still ? 'idle' : id))
    if (ms && !this.still) this.rest = setTimeout(() => this.pose('idle'), ms)
    this.paint()
  }

  /** Отзыв героя на сделанный шаг. */
  cheer(id: SkinAnimId = 'victory', ms = 1700) {
    this.pose(id, ms)
  }

  private paint() {
    if (this.engine.running || this.engine.disposed) return
    // Сцена стоит (лёгкий режим, поверх игра): кадр один, перехода к позе нет — рисуем сразу её.
    ;(this.engine as unknown as { _blendFrom?: unknown })._blendFrom = null
    paintStill(this.engine)
  }

  private tween(name: string, ms: number, step: (u: number) => void, done?: () => void) {
    this.tweens.delete(name)
    if (this.still) {
      step(1)
      done?.()
      this.paint()
      return
    }
    step(0)
    this.tweens.set(name, { from: performance.now(), ms, step, done })
    this.wake()
  }

  private wake() {
    if (this.closed) return
    if (!this.raf) this.raf = requestAnimationFrame(this.tick)
    // Окну за игрой браузер кадров не даёт: движение всё равно доводится до конца.
    clearTimeout(this.late)
    const left = Math.max(0, ...[...this.tweens.values()].map((t) => t.from + t.ms - performance.now()))
    if (this.tweens.size) this.late = setTimeout(() => this.advance(performance.now() + 1e6), left + 260)
  }

  private advance(now: number) {
    for (const [name, t] of [...this.tweens]) {
      const u = Math.min(1, Math.max(0, (now - t.from) / t.ms))
      t.step(u)
      if (u < 1 || this.tweens.get(name) !== t) continue
      this.tweens.delete(name)
      t.done?.()
    }
  }

  private readonly tick = (now: number) => {
    this.raf = 0
    if (this.closed) return
    this.advance(now)
    if (this.bob) {
      for (const h of this.halo) h.piece.object.position.y = h.base + HALO_UP + Math.sin(now / 420) * 0.5
      this.hideTwin()
    }
    if (this.tweens.size || this.bob) this.raf = requestAnimationFrame(this.tick)
  }

  /** Места фигур на экране: после расстановки и смены размера окна. */
  measure = () => {
    if (this.closed || !this.onBoxes) return
    const camera = this.engine.stageCamera
    const canvas = (this.engine as unknown as { renderer?: { domElement?: HTMLCanvasElement } }).renderer?.domElement
    const w = canvas?.clientWidth || 0
    const h = canvas?.clientHeight || 0
    if (!w || !h) return
    camera.updateMatrixWorld()
    this.root.updateWorldMatrix(true, true)
    const v = new Vector3()
    const at = (x: number, y: number, z: number) => {
      this.root.localToWorld(v.set(x, y, z)).project(camera)
      return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h }
    }
    this.onBoxes(
      this.spots.map((s) => {
        const top = at(s.x, 17, s.z)
        const foot = at(s.x, -FEET, s.z)
        const tall = foot.y - top.y
        return { x: top.x, y: top.y, w: tall * 0.52, h: tall }
      }),
    )
  }

  private async cast(list: { skin: HTMLImageElement | string; slim: boolean }[], spots: HeroSpot[], show: number, first: SkinAnimId = 'idle') {
    this.spots = spots
    for (const b of this.blots.splice(0)) free(b, blotMap)
    await this.engine.setExtras(
      list.map((f, i) => {
        const animation = this.m3d.createSkinAnimation(this.still ? 'idle' : first)
        animation.progress = i * 0.83
        return { skin: f.skin, slim: f.slim, animation, at: spots[i]! }
      }),
    )
    if (this.stale(show)) return
    for (const s of spots.slice(0, list.length)) {
      const b = blot()
      b.position.set(s.x, -FEET + 0.05, s.z)
      this.root.add(b)
      this.blots.push(b)
    }
    this.measure()
    this.paint()
  }

  private stale(show: number): boolean {
    return this.closed || show !== this.show
  }

  /** Убрать со сцены всё, кроме героя, и вернуть его в центр. */
  private async clear() {
    this.settlePick()
    this.dropHalo()
    this.spots = []
    this.onBoxes?.([])
    for (const b of this.blots.splice(0)) free(b, blotMap)
    await this.engine.setExtras([])
    const from = heroSpot.at ?? HOME
    if (from.x || from.z) this.tween('hero', STEP_MS, (u) => this.hero(mix(from, HOME, smooth(u))))
  }

  // ── скин ───────────────────────────────────────────────────────────────────

  async line(list: Fighter[]) {
    const show = ++this.show
    if (this.halo.length || (heroSpot.at?.x ?? 0) !== 0) await this.clear()
    if (this.stale(show)) return
    const k = this.fit()
    const spots = LINE.slice(0, list.length).map((s) => ({ ...s, x: s.x * k }))
    await this.cast(list, spots, show)
  }

  /** Крайний боец не выходит за край окна. */
  private fit(): number {
    const camera = this.engine.stageCamera
    const edge = LINE[LINE.length - 1]!
    camera.updateMatrixWorld()
    this.root.updateWorldMatrix(true, true)
    const x = this.root.localToWorld(new Vector3(edge.x + 9, 0, edge.z)).project(camera).x
    return Math.min(1.12, Math.max(0.62, 0.97 / Math.max(0.01, x)))
  }

  wave(i: number, on: boolean) {
    if (this.still || i === this.swap?.i) return
    this.engine.setExtraAnimation(i, this.m3d.createSkinAnimation(on ? 'wave' : 'idle'))
  }

  /** Боец выбегает к игроку и становится героем (`wear` надевает его скин), прежний герой бежит на его место. */
  pick(i: number, old: Fighter, wear: () => void) {
    this.settlePick()
    const spot = this.spots[i]
    if (!spot) return wear()
    const job = (this.swap = { i, old, wear, worn: false, back: false })
    const front: HeroSpot = { x: 0, y: 0, z: 1.5, yaw: 0 }
    const total = RUN_MS + MEET_MS + RUN_MS
    this.engine.setExtraAnimation(i, this.m3d.createSkinAnimation('run'))
    if (this.blots[i]) this.blots[i]!.visible = false
    this.tween(
      'pick',
      total,
      (u) => {
        const ms = u * total
        this.engine.setExtraSpot(i, mix(spot, front, out(Math.min(1, ms / RUN_MS))))
        if (ms < RUN_MS) return
        this.meet(job)
        if (ms < RUN_MS + MEET_MS) return
        this.part(job)
        this.engine.setExtraSpot(i, mix({ ...HOME, z: -3 }, spot, smooth((ms - RUN_MS - MEET_MS) / RUN_MS)))
      },
      () => this.settlePick(),
    )
  }

  private meet(job: NonNullable<typeof this.swap>) {
    if (job.worn) return
    job.worn = true
    job.wear()
  }

  private part(job: NonNullable<typeof this.swap>) {
    if (job.back) return
    job.back = true
    this.engine.swapExtra(job.i, { skin: job.old.skin, slim: job.old.slim, animation: this.m3d.createSkinAnimation(this.still ? 'idle' : 'run'), at: this.spots[job.i]! })
    this.cheer()
  }

  /** Обмен местами доведён до конца, даже если его прервали. */
  private settlePick() {
    const job = this.swap
    if (!job) return
    this.swap = null
    this.tweens.delete('pick')
    this.meet(job)
    this.part(job)
    this.engine.setExtraSpot(job.i, this.spots[job.i]!)
    this.engine.setExtraAnimation(job.i, this.m3d.createSkinAnimation('idle'))
    if (this.blots[job.i]) this.blots[job.i]!.visible = true
  }

  /** Свой файл: герой меняется на месте, ряд не трогаем. */
  dress(wear: () => void) {
    this.settlePick()
    wear()
    this.cheer()
  }

  // ── нимб ───────────────────────────────────────────────────────────────────

  async hover(code: string) {
    const show = ++this.show
    await this.clear()
    const cat = await catalogKnowing([code]).catch(() => null)
    const item = (cat?.items || []).find((c) => c.id === code || c.baseId === code)
    const file = item?.model ? await cosmeticModel(item.model) : null
    if (!item || !file || this.stale(show)) return
    const variant = item.variants?.length ? defaultVariant(item.variants) : null
    const texture = variant?.texture ?? item.texture
    if (!texture) return
    for (const piece of buildCosmetic(file.geometry, texture, item.slot, file.animations, item.animation, undefined, undefined, variant?.emissive ?? item.emissive)) {
      this.engine.attachCosmetic(piece.anchor, piece.object)
      this.halo.push({ piece, base: piece.object.position.y })
      piece.object.position.y += HALO_UP
    }
    this.hideTwin()
    this.bob = !this.still
    this.wake()
    this.paint()
  }

  private worn(): Worn[] {
    const mine = new Set<Object3D>(this.halo.map((h) => h.piece.object))
    return ((this.engine as unknown as { _cosmetics?: Worn[] })._cosmetics ?? []).filter((w) => !mine.has(w.object))
  }

  /** Служба надела такой же: пока висит этот, второго не видно. */
  private hideTwin() {
    const parts = new Set<Object3D | null>(this.halo.map((h) => h.piece.object.parent))
    for (const w of this.worn()) if (parts.has(w.object.parent)) w.object.visible = false
  }

  /** Нимб забран: садится на голову. Надетый службой стоит спрятанным, пока летит этот. */
  settleHalo(done: () => void) {
    if (!this.halo.length) {
      this.cheer('look', 1500)
      done()
      return
    }
    this.bob = false
    const list = this.halo
    this.hideTwin()
    this.tween(
      'halo',
      620,
      (u) => {
        this.hideTwin()
        for (const h of list) h.piece.object.position.y = h.base + HALO_UP * (1 - land(u))
      },
      () => {
        const real = this.worn()
        if (real.length) {
          real.forEach((w) => (w.object.visible = true))
          this.dropHalo()
        }
        this.cheer('victory', 1700)
        done()
      },
    )
  }

  private dropHalo() {
    this.bob = false
    this.tweens.delete('halo')
    if (!this.halo.length) return
    const mine = new Set<Object3D>(this.halo.map((h) => h.piece.object))
    this.halo = []
    this.worn().forEach((w) => (w.object.visible = true))
    const engine = this.engine as unknown as { _cosmetics?: Worn[] }
    if (engine._cosmetics) engine._cosmetics = engine._cosmetics.filter((w) => !mine.has(w.object))
    for (const object of mine) free(object)
  }

  // ── друг ───────────────────────────────────────────────────────────────────

  async pair(friend: { skin: HTMLImageElement | string; slim: boolean }, hello = false) {
    const show = ++this.show
    this.settlePick()
    this.dropHalo()
    const from = heroSpot.at ?? HOME
    const to: HeroSpot = { x: -PAIR, y: 0, z: 0, yaw: 0.14 }
    if (from.x !== to.x) this.tween('hero', STEP_MS, (u) => this.hero(mix(from, to, smooth(u))))
    await this.cast([friend], [{ x: PAIR, y: 0, z: 0, yaw: -0.14 }], show, hello ? 'wave' : 'idle')
    if (this.stale(show)) return
    if (hello) this.rest = setTimeout(() => this.engine.setExtraAnimation(0, this.m3d.createSkinAnimation('idle')), 2600)
  }

  /** Друг отзывается: ссылка у него. */
  hail() {
    if (this.still) return
    this.engine.setExtraAnimation(0, this.m3d.createSkinAnimation('wave'))
    this.cheer('wave', 2200)
    setTimeout(() => !this.closed && this.spots.length === 1 && this.engine.setExtraAnimation(0, this.m3d.createSkinAnimation('idle')), 2400)
  }

  // ── игра ───────────────────────────────────────────────────────────────────

  /** Шаг «Играть»: герой один, по центру. Портал здесь был и ушёл 25.12.2026: остался в лобби у того, кто давно играет. */
  async solo() {
    ++this.show
    await this.clear()
  }

  // ── уход ───────────────────────────────────────────────────────────────────

  close() {
    if (this.closed) return
    this.dropHalo()
    this.closed = true
    this.onBoxes = null
    cancelAnimationFrame(this.raf)
    clearTimeout(this.late)
    clearTimeout(this.rest)
    this.tweens.clear()
    heroSpot.at = null
    if (this.engine.disposed) return
    void this.engine.setExtras([]).catch(() => {})
    this.engine.removeStageProp(this.root)
    free(this.root, blotMap)
    this.engine.setMainSpot(HOME)
    this.engine.setStageYaw(0)
    stand(this.engine, 'face', 0)
    this.engine.setContactShadowVisible(true)
    this.engine.applyLightSettings(MILLIDA_LIGHT)
    this.engine.setAnimation(this.m3d.createSkinAnimation('idle'))
    this.paint()
  }
}
