import { AmbientLight, Box3, DirectionalLight, Group, Mesh, PerspectiveCamera, SRGBColorSpace, Scene, WebGLRenderer, type Material, type MeshLambertMaterial, type Object3D } from 'three'
import { actor } from '../chest/fx/hero'
import { dropAll } from '../chest/fx/item3d'
import { hasParticles, particlesOf } from '../../lib/cosmeticParticleData'
import { wearParticles } from '../../lib/cosmeticParticles'
import { DARK_EDGE } from '../../lib/darkMaterial'
import { pieceCover } from '../../lib/cosmeticCover'
import { buildCosmetic, type CosmeticPiece } from '../../lib/cosmeticModel'
import { cosmeticModel } from '../../lib/characterStage'
import { loadCosmeticCatalog } from '../../lib/gameProfile'
import { keepWingsOpen } from '../../lib/wingsOpen'
import { cancelBeat, requestBeat } from '../../lib/renderGate'

/** Кто стоит на сцене: скин и надетое. */
export interface Person { id: string; url: string; slim: boolean; codes: readonly string[] }
/** Место в точках сцены: середина, линия ног и рост. `back` — стоит позади остальных, `dim` — в тени. */
export interface Spot { x: number; feet: number; tall: number; yaw: number; dim: number; back?: boolean }

/** Угол шире — фигуры объёмные: у стоящих с краю виден бок. */
const FOV = 30
const MOVE_MS = 260
const WAVE_S = 1.9
/** Холст выше сцены: рога, питомцы и поднятая рука не режутся. */
export const HEADROOM = 90
const MAX_PIXELS = 3.2e6

const ease = (k: number) => 1 - (1 - k) ** 3
const mix = (a: number, b: number, k: number) => a + (b - a) * k

interface Figure {
  person: Person
  key: string
  root: Group
  inner: Group
  skin: Record<'head' | 'rightArm' | 'leftArm' | 'rightLeg' | 'leftLeg', Object3D>
  /** Рост тела в единицах модели. */
  high: number
  /** Во сколько раз с вещами он выше самого тела: рога, корона, питомец на голове. */
  top: number
  /** Сколько ещё секунд снимать светлую кайму с тёмных вещей: она для карточек магазина и ложится, когда доедет картинка. */
  rims: number
  mats: MeshLambertMaterial[]
  shows: { advance(dt: number): void; dispose(): void }[]
  phase: number
  from: Spot
  to: Spot
  at: number
  /** Секунды от начала взмаха; −1 — не машет. */
  wave: number
}

const keyOf = (p: Person) => p.url + '|' + p.slim + '|' + p.codes.join(',')

/** Фигура в своих вещах. Не приехала вещь — стоит без неё, а не ждёт. */
async function build(p: Person): Promise<Omit<Figure, 'from' | 'to' | 'at' | 'wave' | 'phase' | 'rims'>> {
  const a = await actor({ skin: p.url, slim: p.slim, cape: null })
  const inner = new Group()
  inner.add(a.spot)
  const body = new Box3().setFromObject(inner)
  const high = body.max.y - body.min.y
  inner.position.y = -body.min.y
  const root = new Group()
  root.add(inner)
  const parts = a.skin as unknown as Record<string, Object3D | undefined>
  const shows: Figure['shows'] = []
  if (p.codes.length) {
    const { items } = await loadCosmeticCatalog().catch(() => ({ items: [] }))
    const outfit = p.codes.flatMap((c) => items.find((i) => i.id === c) ?? items.find((i) => i.id === c.split('~')[0]) ?? []).filter((i) => i.slot !== 'EMOTE' && i.model)
    await Promise.all(
      outfit.map(async (item, n) => {
        const tint = p.codes[n]?.split('~')[1]
        const paint = (tint && item.variants?.find((v) => v.name === tint)) || undefined
        const texture = paint?.texture ?? item.texture
        const glow = paint?.emissive ?? item.emissive ?? undefined
        if (!texture) return
        try {
          const file = await cosmeticModel(item.model as string)
          if (file?.geometry) {
            const pieces: CosmeticPiece[] = buildCosmetic((p.slim && file.geometrySlim) || file.geometry, texture, item.slot, file.animations, item.animation, undefined, pieceCover(outfit, item), glow)
            if (item.slot === 'WINGS') keepWingsOpen(item.id + '|' + p.slim, pieces)
            for (const x of pieces) (parts[x.anchor] ?? a.body).add(x.object)
          }
          if (!hasParticles(item.slot, file?.animations)) return
          const raw = await particlesOf(item.model, file?.animations)
          const show = raw ? wearParticles(raw, file?.geometry, texture, item.animation ?? undefined, { still: false, warm: 0 }, (anchor, o) => void (parts[anchor] ?? a.body).add(o)) : null
          if (show) shows.push(show)
        } catch (e) {
          console.warn('[friends] item', item.id, e)
        }
      }),
    )
  }
  const mats = new Set<MeshLambertMaterial>()
  root.traverse((n) => {
    const m = n as Mesh
    if (!m.isMesh) return
    m.frustumCulled = false
    for (const x of (Array.isArray(m.material) ? m.material : [m.material]) as Material[]) if ((x as MeshLambertMaterial).color) mats.add(x as MeshLambertMaterial)
  })
  // Частицы эффекта разлетаются далеко — рост считаем по самим вещам.
  const tall = new Box3()
  root.updateWorldMatrix(true, true)
  root.traverse((n) => {
    const m = n as Mesh
    if (!m.isMesh || !(m.material as MeshLambertMaterial).isMeshLambertMaterial) return
    m.geometry.computeBoundingBox()
    tall.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld))
  })
  const top = Math.min(2, Math.max(1, tall.max.y / high))
  return { person: p, key: keyOf(p), top, root, inner, skin: a.skin as unknown as Figure['skin'], high, mats: [...mats], shows }
}

/**
 * Компания друзей: один холст на всех — игрок и до четырёх друзей в своих вещах. Дышат, машут, выходят вперёд.
 * Места в точках страницы: подписи и кнопки над холстом — обычная вёрстка на тех же числах.
 */
export class CompanyScene {
  private readonly gl: WebGLRenderer
  private readonly scene = new Scene()
  private readonly cam = new PerspectiveCamera(FOV, 1, 10, 20000)
  private readonly figures = new Map<string, Figure>()
  private want: { person: Person; spot: Spot }[] = []
  private readonly pending = new Map<string, string>()
  private readonly greeted = new Set<string>()
  private w = 1
  private h = 1
  private raf = 0
  private last = 0
  private t = 0
  private off = false
  private hovered = ''
  /** Столько кадров ещё рисуем неподвижную сцену: картинки вещей доезжают позже фигуры. */
  private fresh = 60

  constructor(readonly canvas: HTMLCanvasElement, private readonly still: boolean, private readonly onReady: (id: string, top: number) => void) {
    this.gl = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' })
    this.gl.outputColorSpace = SRGBColorSpace
    this.scene.add(new AmbientLight(0xffffff, 1.5))
    const sun = new DirectionalLight(0xffffff, 2.3)
    sun.position.set(-0.7, 0.8, 1)
    this.scene.add(sun)
    canvas.addEventListener('webglcontextlost', this.lost)
    this.raf = requestBeat(this.tick)
  }

  /** Холст забрали — на его месте встают снимки. */
  onLost: (() => void) | null = null
  private readonly lost = (e: Event) => {
    e.preventDefault()
    this.onLost?.()
  }

  size(w: number, h: number) {
    if (!w || !h || (w === this.w && h === this.h)) return
    this.w = w
    this.h = h
    this.gl.setPixelRatio(Math.min(devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / (w * h))))
    this.gl.setSize(w, h, false)
    // Одна единица мира у линии ног — одна точка страницы.
    this.cam.aspect = w / h
    this.cam.position.set(0, 0, h / 2 / Math.tan((FOV * Math.PI) / 360))
    this.cam.updateProjectionMatrix()
    for (const f of this.figures.values()) f.at = 1
    this.fresh = 60
  }

  /** Кто и где стоит. Новый человек встаёт, как только собран, и машет — кроме самого первого показа. */
  set(people: { person: Person; spot: Spot }[], greet: boolean) {
    this.want = people
    this.fresh = 60
    const ids = new Set(people.map((x) => x.person.id))
    for (const [id, f] of this.figures) if (!ids.has(id)) this.drop(id, f)
    for (const { person, spot } of people) {
      const f = this.figures.get(person.id)
      if (f && f.key === keyOf(person)) {
        if (f.to.x === spot.x && f.to.feet === spot.feet && f.to.tall === spot.tall && f.to.dim === spot.dim) continue
        f.from = this.now(f)
        f.to = spot
        f.at = this.still ? 1 : 0
        continue
      }
      if (this.pending.get(person.id) === keyOf(person)) continue
      this.pending.set(person.id, keyOf(person))
      const hello = greet && !f && !this.greeted.has(person.id)
      this.greeted.add(person.id)
      void build(person).then(
        (made) => {
          const now = this.want.find((x) => x.person.id === person.id)
          if (this.off || !now || this.pending.get(person.id) !== made.key) return this.junk(made)
          this.pending.delete(person.id)
          const was = this.figures.get(person.id)
          if (was) this.drop(person.id, was)
          this.figures.set(person.id, { ...made, rims: 6, phase: Math.random() * 6, from: now.spot, to: now.spot, at: 1, wave: hello && !this.still ? 0 : -1 })
          this.scene.add(made.root)
          this.fresh = 60
          this.onReady(person.id, made.top)
        },
        (e) => {
          this.pending.delete(person.id)
          console.warn('[friends] figure', e)
        },
      )
    }
  }

  wave(id: string) {
    const f = this.figures.get(id)
    if (f && !this.still) f.wave = 0
  }
  hover(id: string) {
    this.hovered = id
    this.fresh = 2
  }
  has(id: string) {
    return this.figures.has(id)
  }

  private now(f: Figure): Spot {
    const k = ease(f.at)
    return { x: mix(f.from.x, f.to.x, k), feet: mix(f.from.feet, f.to.feet, k), tall: mix(f.from.tall, f.to.tall, k), yaw: mix(f.from.yaw, f.to.yaw, k), dim: mix(f.from.dim, f.to.dim, k), back: f.to.back }
  }
  private junk(m: Pick<Figure, 'root' | 'shows'>) {
    m.shows.forEach((s) => s.dispose())
    dropAll(m.root)
  }
  private drop(id: string, f: Figure) {
    this.scene.remove(f.root)
    this.figures.delete(id)
    this.junk(f)
  }

  private readonly tick = (now: number) => {
    if (this.off) return
    this.raf = requestBeat(this.tick)
    // Слабый ПК: фигуры стоят, рисуем, только пока что-то меняется.
    if (this.still && this.fresh-- <= 0) return void (this.last = now)
    const dt = Math.min(0.05, (now - (this.last || now)) / 1000)
    this.last = now
    this.t += dt
    for (const f of this.figures.values()) this.pose(f, dt)
    this.gl.render(this.scene, this.cam)
  }

  private pose(f: Figure, dt: number) {
    if (f.rims > 0) {
      f.rims -= dt || 0.03
      const extra: Object3D[] = []
      f.root.traverse((n) => void (n.name === DARK_EDGE && extra.push(n)))
      for (const n of extra) n.removeFromParent()
    }
    if (f.at < 1) f.at = Math.min(1, f.at + (dt * 1000) / MOVE_MS)
    const s = this.now(f)
    const k = (s.tall / f.high) * (f.person.id === this.hovered ? 1.04 : 1)
    f.root.position.set(s.x - this.w / 2, this.h / 2 - s.feet, s.back ? -400 : 0)
    f.root.scale.setScalar(k)
    f.root.rotation.y = s.yaw
    for (const m of f.mats) m.color.setScalar(s.dim)
    const t = this.still ? 0 : this.t + f.phase
    const { head, rightArm, leftArm, rightLeg, leftLeg } = f.skin
    const breath = Math.sin(t * 1.7) * 0.03
    rightArm.rotation.set(Math.sin(t * 0.9) * 0.05, 0, -0.07 - breath)
    leftArm.rotation.set(-Math.sin(t * 0.9) * 0.05, 0, 0.07 + breath)
    rightLeg.rotation.set(0, 0, 0)
    leftLeg.rotation.set(0, 0, 0)
    head.rotation.set(Math.sin(t * 0.6) * 0.04, Math.sin(t * 0.37) * 0.16 - s.yaw * 0.4, 0)
    if (f.wave >= 0) {
      f.wave += dt
      const u = Math.min(1, f.wave / 0.25) * Math.min(1, Math.max(0, (WAVE_S - f.wave) / 0.3))
      rightArm.rotation.set(0, 0, mix(-0.07, -2.65 + Math.sin(f.wave * 13) * 0.32, u))
      head.rotation.z = 0.12 * u
      if (f.wave >= WAVE_S) f.wave = -1
    }
    if (dt > 0) for (const x of f.shows) x.advance(dt)
  }

  dispose() {
    this.off = true
    cancelBeat(this.raf)
    this.canvas.removeEventListener('webglcontextlost', this.lost)
    for (const [id, f] of [...this.figures]) this.drop(id, f)
    this.gl.dispose()
    this.gl.forceContextLoss()
  }
}

