import { AdditiveBlending, Color, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, Mesh, MeshBasicMaterial, PlaneGeometry, type Material, type Texture, type Vector3 } from 'three'
import { buildBbRig, type BbModel, type BbRig } from '../../daily/bbModel'
import { Props, writeBox } from './cubes'
import { pixelTexture, shadedCube } from './voxels'
import type { Pose } from './themes/kit'

/** Свет в открытом сундуке: квадраты ступенями, ярче к середине. */
const poolTexture = () =>
  pixelTexture(12, 12, (x, y) => {
    const d = Math.max(Math.abs(x - 5.5), Math.abs(y - 5.5))
    return [255, 255, 255, d < 2 ? 1 : d < 4 ? 0.86 : d < 5 ? 0.62 : 0.4]
  })
/** Луч из щели: клетки гаснут к концу. */
const shaftTexture = () =>
  pixelTexture(4, 10, (x, y) => {
    const k = y / 9
    const edge = x === 0 || x === 3
    return [255, 255, 255, Math.round((edge ? 0.35 : 0.8) * k * 4) / 4]
  })
/** Тень под сундуком: два квадрата ступенями, без размытия. */
const shadowTexture = () => pixelTexture(10, 10, (x, y) => [0, 0, 0, Math.max(Math.abs(x - 4.5), Math.abs(y - 4.5)) < 4 ? 0.55 : 0.28])

const SHAFTS = [-1.15, -0.78, -0.4, -0.06, 0.3, 0.7, 1.1]
const DETAILS = 150

/** Сундук на сцене: модель, свет внутри, лучи из щели, тень и живые детали темы. Поза приходит целиком каждый кадр. */
export class Body {
  readonly root = new Group()
  readonly shadow: Mesh
  /** Детали, что двигаются вместе с сундуком. */
  readonly skin: Props
  readonly rig: BbRig
  /** Насколько открыт, 0…1: им же светит щель на пол и стены. */
  open = 0
  private readonly body = new Group()
  private readonly pool: Mesh
  private readonly poolMat: MeshBasicMaterial
  private readonly shafts: InstancedMesh
  private readonly shaftMat: MeshBasicMaterial
  private readonly at: Float32Array
  private readonly maps: Texture[]

  constructor(model: BbModel, tint: string | undefined, cubes: Material) {
    this.root.rotation.y = -0.42
    this.root.add(this.body)
    this.rig = buildBbRig(model, tint, { merge: true })
    this.rig.root.rotation.y = Math.PI
    this.body.add(this.rig.root)

    this.maps = [poolTexture(), shaftTexture(), shadowTexture()]
    this.poolMat = new MeshBasicMaterial({ map: this.maps[0], transparent: true, depthWrite: false })
    this.pool = new Mesh(new PlaneGeometry(12.6, 12.6), this.poolMat)
    this.pool.rotation.x = -Math.PI / 2
    this.pool.position.y = 8.15
    this.body.add(this.pool)

    const geo = new PlaneGeometry(2.4, 1)
    geo.translate(0, 0.5, 0)
    this.shaftMat = new MeshBasicMaterial({ map: this.maps[1], transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending })
    this.shafts = new InstancedMesh(geo, this.shaftMat, SHAFTS.length)
    this.shafts.instanceMatrix.setUsage(DynamicDrawUsage)
    this.shafts.frustumCulled = false
    this.at = this.shafts.instanceMatrix.array as Float32Array
    this.shafts.position.set(0, 8.4, 5)
    this.body.add(this.shafts)

    this.shadow = new Mesh(new PlaneGeometry(20, 20), new MeshBasicMaterial({ map: this.maps[2], transparent: true, depthWrite: false }))
    this.shadow.rotation.x = -Math.PI / 2
    this.shadow.position.y = 0.12

    this.skin = new Props(DETAILS, shadedCube(), cubes)
    this.body.add(this.skin.mesh)
  }

  /** Свет и тень: в чёрно-белый кадр удара не попадают. */
  get soft(): Mesh[] {
    return [this.pool, this.shafts, this.shadow]
  }

  /** Точка на сундуке — в мир. */
  point(local: Vector3, out: Vector3) {
    this.root.updateMatrixWorld()
    return this.body.localToWorld(out.copy(local))
  }

  tone(c: Color, hot: Color) {
    this.poolMat.color.copy(hot)
    this.shaftMat.color.copy(hot).lerp(c, 0.35)
  }

  pose(st: Pose, now: number) {
    this.rig.pose(null, 0)
    this.rig.glow(st.heat)
    const lid = this.rig.lid
    if (lid) {
      lid.visible = st.lidOff < 1
      lid.rotation.x += st.lid + st.lidTurn
      lid.rotation.z += st.lidRoll
      lid.position.y += st.lidUp
      lid.position.z += st.lidBack
    }
    this.root.position.set(st.x, 0, st.z)
    this.root.rotation.y = -0.42 + st.turn
    this.rig.root.visible = st.gone < 1
    this.shadow.position.set(st.x, 0.12, st.z)
    const j = st.jitter
    this.body.position.set(j ? (Math.floor(now / 28) % 2 ? j : -j) : 0, st.y, 0)
    this.body.rotation.z = st.roll
    const wide = 1 + (1 - st.squash) * 0.55
    this.body.scale.set(wide, st.squash, wide)
    this.shadow.scale.setScalar(st.gone ? 0.001 : Math.max(0.4, 1 - st.y / 60))

    const open = (this.open = st.gone ? 0 : st.lidOff || st.lidUp > 1 ? 1 : Math.min(1, st.lid / 0.35))
    this.pool.visible = open > 0.02
    this.poolMat.opacity = Math.min(1, open * 1.2)
    const k = Math.min(1, st.slit) * open
    this.shafts.visible = k > 0.03
    if (!this.shafts.visible) return
    this.shaftMat.opacity = Math.ceil(k * 4) / 4
    const wideS = 1 + st.slit * 0.4
    for (let i = 0; i < SHAFTS.length; i++) writeBox(this.at, i, 0, 0, 0, wideS, (9 + ((i * 5) % 7)) * (0.35 + st.slit * 0.75), 1, 0, 0, -SHAFTS[i]!)
    this.shafts.instanceMatrix.needsUpdate = true
  }

  dispose() {
    this.rig.dispose()
    this.skin.dispose()
    this.shafts.dispose()
    for (const m of [this.pool, this.shafts, this.shadow]) (m.geometry.dispose(), (m.material as Material).dispose())
    this.maps.forEach((m) => m.dispose())
  }
}
