import { AdditiveBlending, BoxGeometry, Color, Group, Mesh, MeshBasicMaterial, PlaneGeometry, RepeatWrapping, type Scene, type Texture } from 'three'
import type { Clock } from './clock'
import { Props } from './cubes'
import { pixelTexture, shadedCube } from './voxels'

/** Столб маяка: полосы, как у маяка Minecraft. */
const beamTexture = () => {
  const t = pixelTexture(4, 16, (x, y) => {
    const v = [255, 232, 246, 214, 255, 238, 222, 250][(y + x * 3) % 8]!
    return [v, v, v, 1]
  })
  t.wrapS = t.wrapT = RepeatWrapping
  t.repeat.set(1, 6)
  return t
}
/** Вспышка удара: крест и ромб точками, гаснут ступенями от середины. Подделка засветки — одна плоскость вместо постобработки. */
const flareTexture = () =>
  pixelTexture(32, 32, (x, y) => {
    const dx = Math.abs(x - 15.5)
    const dy = Math.abs(y - 15.5)
    const ray = Math.max(0, 1 - (dx + dy * 5) / 16, 1 - (dy + dx * 5) / 16)
    const core = Math.max(0, 1 - (dx + dy) / 8)
    const slant = Math.max(0, 0.7 - (Math.abs(dx - dy) * 3 + (dx + dy) * 0.5) / 12)
    return [255, 255, 255, Math.ceil(Math.max(ray, core, slant) * 5) / 5]
  })

const FLARE_MS = 240

/** Небо сцены: маяк, молния и вспышка удара. */
export class Bolts {
  readonly beam = new Group()
  private readonly core: MeshBasicMaterial
  private readonly skin: MeshBasicMaterial
  private readonly map: Texture = beamTexture()
  private readonly beamGeo = new BoxGeometry(1, 110, 1)
  private readonly bolt: Props
  private readonly boltMat = new MeshBasicMaterial({ color: 0xffffff })
  private readonly flareMap = flareTexture()
  private readonly flareMat: MeshBasicMaterial
  private readonly flareMesh: Mesh
  private flareAt = -1e9
  private flareSize = 0
  private readonly white = new Color(1, 1, 1)

  constructor(
    scene: Scene,
    private readonly clock: Clock,
    private readonly rnd: () => number,
  ) {
    this.core = new MeshBasicMaterial({ map: this.map })
    this.skin = new MeshBasicMaterial({ transparent: true, opacity: 0.3, depthWrite: false })
    this.beamGeo.translate(0, 55, 0)
    const core = new Mesh(this.beamGeo, this.core)
    core.scale.set(4, 1, 4)
    const skin = new Mesh(this.beamGeo, this.skin)
    skin.scale.set(7, 1, 7)
    this.beam.add(core, skin)
    this.beam.visible = false
    this.bolt = new Props(24, shadedCube(), this.boltMat)
    this.flareMat = new MeshBasicMaterial({ map: this.flareMap, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending })
    this.flareMesh = new Mesh(new PlaneGeometry(1, 1), this.flareMat)
    this.flareMesh.renderOrder = 5
    this.flareMesh.visible = false
    scene.add(this.beam, this.bolt.mesh, this.flareMesh)
  }

  light(core: string, skin: string, y: number, z: number, w = 1) {
    this.core.color.set(core)
    this.skin.color.set(skin)
    this.beam.position.set(0, y, z)
    this.beam.visible = true
    void this.clock.tween(200, (k) => {
      const s = (Math.ceil(k * 5) / 5) * w
      this.beam.scale.set(s, 1, s)
    })
  }

  /** Вещь показана: столб сужается и уходит на второй план. */
  narrow() {
    if (this.beam.visible) void this.clock.tween(260, (k) => this.beam.scale.set(1 - Math.ceil(k * 4) / 8, 1, 1 - Math.ceil(k * 4) / 8))
  }

  /** Молния: ломаная из брусьев от неба до сундука, с одной веткой. */
  strike(color: string) {
    this.boltMat.color.set(color)
    this.bolt.begin()
    let x = -6 + this.rnd() * 12
    let y = 84
    while (y > 9) {
      const len = 6 + this.rnd() * 8
      const nx = y - len < 12 ? 0 : x * 0.72 + (this.rnd() - 0.5) * 16
      this.bolt.box((x + nx) / 2, y - len / 2, -2, 2.4, Math.hypot(len, nx - x) + 1, 2.4, this.white, 0, Math.atan2(nx - x, len))
      if (this.rnd() > 0.55) {
        const s = this.rnd() > 0.5 ? 1 : -1
        this.bolt.box(nx + s * 4, y - len - 2, -3, 1.3, 9, 1.3, this.white, 0, s * 0.9)
      }
      x = nx
      y -= len
    }
    this.bolt.end()
  }
  strikeOff() {
    this.bolt.begin()
    this.bolt.end()
  }

  flare(size: number, color: Color, x: number, y: number, z: number) {
    this.flareAt = this.clock.now
    this.flareSize = size
    this.flareMat.color.copy(color)
    this.flareMesh.position.set(x, y, z)
  }

  update(now: number) {
    if (this.beam.visible) {
      this.beam.rotation.y = Math.floor(now / 83) * 0.06
      this.map.offset.y = -(Math.floor(now / 50) / 16) % 1
    }
    const k = (now - this.flareAt) / FLARE_MS
    this.flareMesh.visible = k < 1
    if (k >= 1) return
    // Раскрывается за кадр, гаснет четырьмя ступенями.
    const step = Math.ceil((1 - k) * 4) / 4
    this.flareMesh.scale.setScalar(this.flareSize * (0.6 + 0.4 * step) * (k < 0.08 ? 0.8 : 1))
    this.flareMat.opacity = step
  }

  dispose() {
    this.beamGeo.dispose()
    this.bolt.dispose()
    this.flareMesh.geometry.dispose()
    for (const m of [this.core, this.skin, this.boltMat, this.flareMat]) m.dispose()
    this.map.dispose()
    this.flareMap.dispose()
  }
}
