import {
  AddEquation, BufferGeometry, Color, CustomBlending, DynamicDrawUsage, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh,
  OctahedronGeometry, OneFactor, PlaneGeometry, Quaternion, ShaderMaterial, Vector3, Vector4, ZeroFactor, type Camera, type Texture,
} from 'three'
import { PLINTH_LIFT } from '../../lib/heroRoom'
import type { SkinViewEngine } from '../../vendor/mine3d'
import { calmLight } from '../pet/light'
import { PLATE, plate } from './number'
import { rankOf, type Rank } from './rank'
import { BASALT, BEAM, BEAM_VERTEX, GEM, GLASS, GOLD, MOTE, MOTE_VERTEX, SHADE, SLATE, VERTEX } from './shaders'
import { carveTiers, round, slab, type Tier } from './shape'

/**
 * Пьедестал с номером вещи под героем: у обычного номера — ступень полированного сланца, у красивого — золотой постамент с
 * резьбой, у первого — маяк с лучом за спиной. Верх — подошвы героя, поэтому рост и поза его не меняются. «Играть» —
 * пьедестал вместе с ним уходит в пол, как лифт, и возвращается после.
 */

/** Подошвы фигуры. */
const FEET = -16
/** Высота от подножия до подошв: у всех одна, чтобы кадр не прыгал. */
const RISE = 4.85
/** Пол лобби ниже подошв: камера смотрит сверху, поэтому он дальше, чем подножие. */
const LOW = 32 * PLINTH_LIFT
/** Передний край подножия. */
const FRONT = 9
/** Навершия над плитой: уходя в пол, прячутся и они. */
const CREST = 3.4
const SINK_S = 0.42
const RAISE_S = 0.6
const MOTES = 26

const LIGHT: Record<Rank, Color> = { plain: new Color(0.16, 0.86, 0.78), fine: new Color(0.9, 0.03, 0.07), first: new Color(0.3, 0.92, 1) }
const TIERS: Record<Rank, readonly Tier[]> = {
  plain: [
    { y0: -3.35, y1: 0, has: round(10, 8) },
    { y0: -3.95, y1: -3.35, has: round(9, 7) },
    { y0: -RISE, y1: -3.95, has: round(11, FRONT) },
  ],
  fine: [
    { y0: -0.7, y1: 0, has: slab(9, 7, 3) },
    { y0: -3.6, y1: -0.7, has: slab(8, 6, 3) },
    { y0: -4.35, y1: -3.6, has: slab(9, 7, 3) },
    { y0: -RISE, y1: -4.35, has: slab(10, 8, 3) },
  ],
  first: [{ y0: -RISE, y1: -3.9, has: slab(10, 8, 3) }],
}
/** Середина номера по высоте, высота цифр, наибольшая длина. */
const TEXT: Record<Rank, readonly [number, number, number]> = { plain: [-1.7, 2.15, 9.4], fine: [-2.15, 1.95, 7.1], first: [-1.95, 2.5, 9.6] }

/** Призма маяка: полуширина, полуглубина, срез углов. */
const PRISM = { x: 8.2, z: 6.4, w: (8.2 + 6.4) * Math.SQRT1_2 - 1.6, y0: -3.9, y1: 0 }
const ADD = { transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor } as const

function prism(): BufferGeometry {
  const { x, z, w, y0, y1 } = PRISM
  const cz = w * Math.SQRT2 - x
  const cx = w * Math.SQRT2 - z
  const ring = [[x, -cz], [x, cz], [cx, z], [-cx, z], [-x, cz], [-x, -cz], [-cx, -z], [cx, -z]] as const
  const pos: number[] = []
  const nor: number[] = []
  const tri = (n: readonly number[], ...p: readonly (readonly number[])[]) => p.forEach((v) => (pos.push(...v), nor.push(...n)))
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % 8]!
    const l = Math.hypot(bx - ax, bz - az)
    const n = [(bz - az) / l, 0, -(bx - ax) / l]
    tri(n, [ax, y0, az], [ax, y1, az], [bx, y1, bz], [ax, y0, az], [bx, y1, bz], [bx, y0, bz])
    tri([0, 1, 0], [0, y1, 0], [bx, y1, bz], [ax, y1, az])
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3))
  return g
}

type Mote = { at: Vector3; vel: Vector3; age: number; life: number; size: number }
const M = new Matrix4()
const S = new Vector3()
const NO = new Quaternion()
const UNDER = new Vector3()
const ease = (t: number) => t * t * (3 - 2 * t)
const calm = ({ light, color, power, at }: ReturnType<typeof calmLight>['rim']) => {
  light.color.copy(color)
  light.intensity = power
  light.position.copy(at)
}

export class Plinth {
  readonly group = new Group()
  readonly rank: Rank
  /** 0 — стоит, 1 — ушёл в пол. */
  private down: number
  private readonly engine: SkinViewEngine
  private readonly map: Texture
  private readonly beam: Mesh | null = null
  private readonly motes: InstancedMesh
  private readonly ink = new InstancedBufferAttribute(new Float32Array(MOTES * 4), 4)
  private readonly pool: Mote[] = []
  private owed = 0
  private next = 0
  private readonly made: { dispose(): void }[] = []
  private readonly u = {
    time: { value: 0 }, floorY: { value: -RISE }, yaw: { value: 0 }, eye: { value: new Vector3() }, tint: { value: new Color() }, plate: { value: null as Texture | null },
    panel: { value: new Vector4(0, 0, PLATE.w, PLATE.h) }, metal: { value: new Color(1, 0.655, 0.2) }, ornate: { value: 1 }, power: { value: 1 }, tall: { value: 74 }, screen: { value: 1 },
  }

  /** `up` — уже стоит: герой ещё не показан, выезжать не перед кем. */
  constructor(engine: SkinViewEngine, number: number, font: string, up: boolean) {
    this.engine = engine
    this.down = up ? 0 : 1
    const rank = (this.rank = rankOf(number))
    const [y, cap, wide] = TEXT[rank]
    this.map = plate(number, font, cap, wide, rank === 'fine')
    const u = this.u
    u.tint.value.copy(LIGHT[rank])
    u.plate.value = this.map
    u.panel.value.set(0, y, PLATE.w, PLATE.h)
    const add = (g: BufferGeometry, fragmentShader: string, extra: object = {}, vertexShader = VERTEX) => {
      const mat = new ShaderMaterial({ uniforms: u, vertexShader, fragmentShader, ...extra })
      const mesh = new Mesh(g, mat)
      this.made.push(g, mat)
      this.group.add(mesh)
      return mesh
    }
    const shade = add(new PlaneGeometry(31, 25).rotateX(-Math.PI / 2).translate(0, -RISE + 0.02, 0), SHADE, { transparent: true, depthWrite: false }, BEAM_VERTEX)
    shade.renderOrder = -3
    add(carveTiers(TIERS[rank]), rank === 'plain' ? SLATE : rank === 'fine' ? GOLD : BASALT)
    if (rank === 'fine')
      for (const x of [-7.5, 7.5])
        for (const z of [-4.5, 4.5]) {
          add(carveTiers([{ y0: 0, y1: 0.8, has: (a, b) => Math.abs(a - x) < 0.6 && Math.abs(b - z) < 0.6 }]), GOLD)
          add(new OctahedronGeometry(0.95).scale(1, 1.25, 1).translate(x, 2.05, z), GEM)
        }
    if (rank === 'first') {
      const { x, z, w, y0, y1 } = PRISM
      const d = Math.SQRT1_2
      const walls = [[1, 0, x], [-1, 0, x], [0, 1, z], [0, -1, z], [d, d, w], [-d, d, w], [d, -d, w], [-d, -d, w]].map(([a, b, c]) => new Vector4(a!, 0, b!, c!))
      Object.assign(u, { walls: { value: walls }, caps: { value: { x: y0, y: y1 } } })
      add(prism(), GLASS)
      const tall = u.tall.value
      this.beam = add(new PlaneGeometry(40, tall).translate(0, tall / 2, -4.4), BEAM, { ...ADD, side: 2 }, BEAM_VERTEX)
      this.beam.renderOrder = 3
    }
    const speck = new PlaneGeometry(1, 1)
    speck.setAttribute('ink', this.ink)
    this.ink.setUsage(DynamicDrawUsage)
    const dots = new ShaderMaterial({ vertexShader: MOTE_VERTEX, fragmentShader: MOTE, ...ADD })
    this.motes = new InstancedMesh(speck, dots, MOTES)
    this.motes.renderOrder = 4
    this.made.push(speck, dots, this.motes, this.map)
    this.group.add(this.motes)
    for (let i = 0; i < MOTES; i++) this.pool.push({ at: new Vector3(), vel: new Vector3(), age: 9, life: 1, size: 0 })
    engine.addStageProp(this.group)
    this.group.traverse((o) => void ((o.castShadow = o.receiveShadow = false), (o.frustumCulled = false)))
    calmLight(engine)
    this.place()
    this.seat()
  }

  /** Насколько подошвы ниже верха плиты: герой едет вместе с ней до пола. */
  get stand(): number {
    return -Math.min(LOW, (LOW + CREST) * ease(this.down))
  }
  /** Кадр меряют по герою с вещами: пьедестал и луч на это время убираются. */
  park(): () => void {
    this.group.visible = false
    return () => void (this.group.visible = this.down < 1)
  }
  /** Едет: снимок лобби сейчас не делать. */
  get moving(): boolean {
    return this.down > 0
  }

  private seat(): void {
    this.engine.setMainSpot({ x: 0, y: this.stand, z: 0, yaw: 0 })
    // Пятно под ногами рисует страница на полу: на пьедестале тень своя.
    this.engine.canvas.parentElement?.style.setProperty('--foot-o', this.stand > -LOW ? '0' : '1')
  }

  private place(): void {
    const drop = (LOW + CREST) * ease(this.down)
    const view = this.engine.viewYaw
    const { u, group } = this
    group.position.y = FEET - drop
    group.rotation.y = view
    group.visible = this.down < 1
    u.floorY.value = drop - RISE - 0.01
    u.power.value = Math.max(0, 1 - this.down * 2.4)
    u.yaw.value = this.engine.playerYaw - view
    u.screen.value = this.engine.canvas.height
    const { camera } = this.engine as unknown as { camera: Camera }
    // Обёртка сцены стоит в нуле и повёрнута на параллакс: взгляд переводим в свои оси целиком.
    group.updateWorldMatrix(true, false)
    u.eye.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(M.copy(group.matrixWorld).invert())
  }

  /** Маяк светит на героя: луч очерчивает его сзади, призма — снизу спереди. Пока лампами правит портал, прибавляет к его свету. */
  private glow(led: boolean): void {
    if (this.rank !== 'first') return
    const k = this.u.power.value
    const { rim, fill } = calmLight(this.engine)
    if (!led) for (const l of [rim, fill]) calm(l)
    if (k <= 0) return
    rim.light.color.lerp(LIGHT.first, 0.8 * k)
    rim.light.intensity += rim.power * 1.6 * k
    fill.light.color.lerp(LIGHT.first, 0.9 * k)
    fill.light.intensity += 1.5 * k
    const a = this.engine.viewYaw - 0.35
    UNDER.set(Math.sin(a) * 13, FEET - 9, Math.cos(a) * 13)
    fill.light.position.lerp(UNDER, k)
  }

  /** Кадр: `led` — героя ведёт сцена запуска: пьедестал уходит в пол, а место героя считает она. */
  step(dt: number, led: boolean): void {
    this.u.time.value += dt
    const was = this.down
    this.down = led ? Math.min(1, this.down + dt / SINK_S) : Math.max(0, this.down - dt / RAISE_S)
    this.place()
    this.glow(led)
    if (!led && was !== this.down) this.seat()
    if (this.group.visible) this.dust(dt)
  }

  private dust(dt: number): void {
    const { rank } = this
    this.owed += this.down > 0 ? 0 : dt * (rank === 'plain' ? 5 : rank === 'fine' ? 1.1 : 9)
    while (this.owed >= 1) {
      this.owed--
      const m = this.pool[this.next]!
      this.next = (this.next + 1) % MOTES
      const r = () => Math.random() * 2 - 1
      m.age = 0
      if (rank === 'plain') {
        // Пыль в свете щели и у ног.
        const a = Math.random() * Math.PI * 2
        m.at.set(Math.cos(a) * 9.5, -3.4 + Math.random() * 3.6, Math.sin(a) * 7.6)
        m.vel.set(Math.cos(a) * 0.5 + r() * 0.5, 0.35 + Math.random() * 0.7, Math.sin(a) * 0.4)
        m.life = 2.4 + Math.random() * 2
        m.size = 0.22 + Math.random() * 0.24
      } else if (rank === 'fine') {
        // Искра вспыхивает на ребре и гаснет на месте.
        const lip = Math.random() < 0.5
        m.at.set(r() * 8.4, lip ? 0 : -3.6, 7.1)
        if (Math.random() < 0.35) m.at.set(Math.sign(r()) * 7.5, 2.6, 4.6)
        m.vel.set(0, 0, 0)
        m.life = 0.7 + Math.random() * 0.5
        m.size = 1.5 + Math.random() * 1.1
      } else {
        m.at.set(r() * 4.6, Math.random() * 3, -4 + r())
        m.vel.set(r() * 0.4, 7 + Math.random() * 9, 0)
        m.life = 2 + Math.random() * 1.6
        m.size = 0.35 + Math.random() * 0.45
      }
    }
    const c = LIGHT[rank]
    this.pool.forEach((m, i) => {
      m.age += dt
      const u = m.age / m.life
      if (u >= 1) return void this.motes.setMatrixAt(i, M.makeScale(1e-4, 1e-4, 1e-4))
      m.at.addScaledVector(m.vel, dt)
      const k = Math.sin(Math.PI * Math.min(1, u)) * this.u.power.value
      if (rank === 'fine') this.ink.setXYZW(i, 1.1 * k, 0.95 * k, 0.6 * k, 1)
      else this.ink.setXYZW(i, (0.25 + 0.5 * c.r) * k, (0.25 + 0.5 * c.g) * k, (0.25 + 0.5 * c.b) * k, 0)
      this.motes.setMatrixAt(i, M.compose(m.at, NO, S.setScalar(rank === 'fine' ? m.size * (0.5 + 0.5 * k) : m.size)))
    })
    this.motes.instanceMatrix.needsUpdate = this.ink.needsUpdate = true
  }

  dispose(): void {
    this.engine.removeStageProp(this.group)
    const { rim, fill } = calmLight(this.engine)
    calm(rim)
    calm(fill)
    this.engine.setMainSpot({ x: 0, y: 0, z: 0, yaw: 0 })
    this.engine.canvas.parentElement?.style.removeProperty('--foot-o')
    for (const x of this.made) x.dispose()
  }
}
