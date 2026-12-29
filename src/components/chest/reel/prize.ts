import { AmbientLight, Box3, Color, DirectionalLight, Group, PerspectiveCamera, Scene, Vector3, type Object3D } from 'three'
import { FAR, FOV, type Show } from './card'

/**
 * What fell out, by itself: first a black shadow that turns in the light, then the thing in colour, then it flies to the hero.
 * It stands over the film with a camera of its own: places are shares of the window, not of the world the film was shot in.
 */
export interface Thing {
  root: Object3D
  /** Turned to the viewer by this: wings and capes show their outer side. */
  yaw: number
  tilt?: number
  /** An emote or an effect: it is the hero himself who turns there, and he does not come twice. */
  figure?: boolean
  tick?(ms: number): void
  dispose(): void
}

export class Prize implements Show {
  readonly scene = new Scene()
  readonly cam = new PerspectiveCamera(FOV, 1.6, 0.1, 20)
  private readonly at = new Group()
  readonly figure: boolean
  /** A cape, a card: from the side there is nothing to see, so it swings and does not go round. */
  readonly flat: boolean
  /** How much of its square it takes, turned any way: wings are wide and low, a hat is small in it. */
  readonly room: { w: number; h: number }
  constructor(private readonly thing: Thing, tone: string) {
    this.figure = !!thing.figure
    this.cam.position.z = FAR
    const key = new DirectionalLight(0xffffff, 2.6), rim = new DirectionalLight(new Color(tone), 2.4), low = new DirectionalLight(0xbfd4ff, 0.7)
    key.position.set(0.5, 0.9, 1.4)
    rim.position.set(-1, 0.4, -0.9)
    low.position.set(-0.8, -0.5, 1)
    this.scene.add(this.at, key, rim, low, new AmbientLight(0xffffff, 0.95))
    this.at.rotation.order = 'YXZ'
    this.at.add(thing.root)
    const size = new Box3().setFromObject(thing.root).getSize(new Vector3())
    this.flat = !this.figure && size.z < 0.3 * size.x
    this.room = this.figure ? { w: 1, h: 1 } : { w: Math.max(size.x, size.z) || 1, h: size.y || 1 }
  }
  aspect(k: number) {
    if (Math.abs(this.cam.aspect - k) < 1e-3) return
    this.cam.aspect = k
    this.cam.updateProjectionMatrix()
  }
  place(x: number, y: number, size: number, turn: number) {
    this.at.position.set((x - 0.5) * this.cam.aspect, 0.5 - y, 0)
    this.at.scale.setScalar(Math.max(1e-4, size))
    this.at.rotation.set(this.thing.tilt ?? 0.1, this.thing.yaw + turn, 0)
  }
  /** Only the outline is seen (live.ts): nothing in the thing itself changes, its glow and its particles are black too. */
  ink = 1
  lit(k: number) {
    this.ink = 1 - k
  }
  tick(dt: number) {
    this.thing.tick?.(dt * 1000)
  }
  dispose() {
    this.thing.dispose()
  }
}
