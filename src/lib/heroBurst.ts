import { Color, Group, MeshBasicMaterial, Vector3, type Object3D } from 'three'
import { Swarm } from '../components/chest/fx/cubes'
import { shadedCube } from '../components/chest/fx/voxels'
import type { Landing } from '../state/buyMoment'

/** Ноги фигуры в её осях: пол, от которого отскакивают кубики. */
const FLOOR = -16
const COUNT = [16, 54, 96] as const

/** Кубики вокруг героя, когда на него села вещь. Рой — тот же, что в сценах сундуков. */
export class HeroBurst {
  private readonly root = new Group()
  private swarm: Swarm | null = null
  private readonly mat = new MeshBasicMaterial({ vertexColors: true })
  private now = 0

  constructor(private readonly host: Object3D) {
    this.root.position.y = FLOOR
  }

  fire({ tone, power }: Landing) {
    if (!this.swarm) {
      this.swarm = new Swarm(shadedCube(), this.mat, 200, Math.random)
      this.root.add(this.swarm.mesh)
      this.host.add(this.root)
    }
    const c = new Color(tone)
    this.swarm.emit({
      n: COUNT[power], at: new Vector3(0, 18, 0), around: 7, tall: 16, side: 26 + power * 18, up: 26 + power * 22, g: 120,
      colors: [c, c.clone().multiplyScalar(0.55), c.clone().lerp(new Color(1, 1, 1), 0.6), new Color(1, 1, 1)],
      size: [0.7, 1.3 + power * 0.35], life: power ? [620, 1250] : [260, 460],
    })
  }

  tick(seconds: number) {
    const ms = Math.min(60, seconds * 1000)
    this.now += ms
    this.swarm?.update(ms, this.now)
  }

  dispose() {
    this.root.removeFromParent()
    this.swarm?.mesh.geometry.dispose()
    this.swarm?.mesh.dispose()
    this.mat.dispose()
    this.swarm = null
  }
}
