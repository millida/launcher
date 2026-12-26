import type { Object3D } from 'three'
import type { SkinAnimation, SkinViewEngine } from '../../vendor/mine3d'
import { motionNow } from '../play'
import { Portal, makeSword } from './props'
import { BLOCK, DEPTH, GONE, hop, inside, over, shrink, start, step, type Scene } from './steps'

/**
 * Герой лобби во время запуска: достаёт меч, вокруг него блок за блоком встаёт портал (столько, сколько уже
 * загружено), игра готова — портал открывается и герой уходит в неё; игра закрыта — выходит обратно.
 * Это «анимация» движка: позу и место фигуры считает её update, часов и кадров кроме движковых нет.
 */
type Part = { rotation: { set(x: number, y: number, z: number): void }; position: { y: number } }
interface Player {
  position: { y: number }
  rotation: { x: number; y: number }
  skin: Record<'head' | 'body' | 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg', Part>
  cape: { rotation: { x: number } }
}
const FLOOR = -16
const SWORD_IN_HAND = 0.45

const mix = (a: number, b: number, t: number) => a + (b - a) * t
const ease = (t: number) => t * t * (3 - 2 * t)

export class LaunchHero implements SkinAnimation {
  speed = 1
  paused = false
  progress = 0
  readonly controlsLegs = true

  private readonly engine: SkinViewEngine
  private readonly done: () => void
  private readonly portal = new Portal()
  private readonly sword = makeSword()
  private s: Scene = start()
  private rest = 0
  private view = 0
  private last = 0
  private parked = false
  private on = false
  private shade = true

  constructor(engine: SkinViewEngine, done: () => void) {
    this.engine = engine
    this.done = done
    const { frame, pane } = this.portal
    engine.addStageProp(frame)
    engine.addStageProp(pane)
    engine.handOf('right').add(this.sword)
    for (const o of [frame, pane, this.sword] as Object3D[]) o.castShadow = o.receiveShadow = false
    // Кулак — внизу руки; лезвие смотрит вперёд и чуть вверх.
    this.sword.position.set(-0.6, -9, 0.4)
    this.sword.rotation.set(Math.PI / 2 - 0.12, 0, 0)
    // Шейдеры собираются сейчас, в простое, а не в кадре нажатия.
    void engine.compileAsync()
  }

  get busy() {
    return this.on
  }
  get goal() {
    return this.s.goal
  }

  begin() {
    if (this.on) {
      if (this.s.goal === 'out') {
        // Нажали «Играть», пока герой ещё возвращается: портал заново, меч и место — какие есть.
        const { sword, way, turn } = this.s
        this.s = { ...start(), sword, way, turn }
      }
      return
    }
    this.on = true
    this.s = start()
    this.rest = this.engine.playerYaw
    this.view = this.engine.viewYaw
    this.last = motionNow()
    const dx = -Math.sin(this.view) * DEPTH
    const dz = -Math.cos(this.view) * DEPTH
    for (const mesh of [this.portal.frame, this.portal.pane]) {
      mesh.position.x = dx
      mesh.position.z = dz
      mesh.rotation.y = this.view
    }
    this.portal.frame.position.y = FLOOR
    this.portal.pane.position.y = FLOOR + BLOCK * 2.5
    this.engine.setAnimation(this)
  }

  build(part: number) {
    if (this.on) this.s.built = Math.max(this.s.built, part)
  }
  enter() {
    if (!this.on) return
    this.s.built = 1
    this.s.goal = 'in'
  }
  leave() {
    if (this.on) this.s.goal = 'out'
  }

  /** Кадр подгоняется под фигуру на её месте: на время замера герой стоит где обычно. */
  park(): () => void {
    if (!this.on) return () => undefined
    this.parked = true
    const armed = this.sword.visible
    this.sword.visible = false
    this.engine.setMainSpot({ x: 0, y: 0, z: 0, yaw: 0 })
    this.engine.setMainScale(1)
    return () => {
      this.parked = false
      this.sword.visible = armed
      this.place()
    }
  }

  update(player: Player) {
    if (this.parked) return
    const now = motionNow()
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000))
    this.last = now
    if (!this.on) return
    this.progress += dt
    step(this.s, dt)
    this.portal.draw(this.s, this.progress)
    this.place()
    this.pose(player)
    if (over(this.s)) this.finish()
  }

  private place() {
    const { way, turn } = this.s
    this.engine.setMainSpot({ x: -Math.sin(this.view) * way, y: hop(way), z: -Math.cos(this.view) * way, yaw: 0 })
    this.engine.setMainScale(inside(this.s) ? 0 : shrink(way))
    this.engine.setPlayerYaw(mix(this.rest, this.view, Math.min(1, way / 6)) + turn)
    // Пятно под ногами остаётся на полу: в прыжке и за порталом его нет.
    const shade = way < DEPTH - 18
    if (shade !== this.shade) this.engine.setContactShadowVisible((this.shade = shade))
  }

  private pose(p: Player) {
    const s = this.s
    const t = this.progress
    // Первая половина — рука за спину, вторая — взмах вперёд с маленьким перелётом.
    const back = ease(Math.min(1, s.sword / SWORD_IN_HAND))
    const cut = Math.max(0, (s.sword - SWORD_IN_HAND) / (1 - SWORD_IN_HAND))
    const swing = cut <= 0 ? 0 : 1 + 0.12 * Math.sin(Math.PI * cut) * (1 - cut) - (1 - cut) ** 3
    const breath = Math.sin(t * 2.2)
    const stand = 1 - s.run
    const beat = t * 13
    const stride = Math.sin(beat) * s.run
    const air = s.way > DEPTH - 18 && s.way < GONE ? 1 : 0

    const arm = mix(-2.95 * back, -0.62, swing)
    p.skin.rightArm.rotation.set(arm + breath * 0.02 * stand - stride * 0.5, mix(0, -0.12, swing), mix(-0.06 + 0.3 * back, -0.08, swing))
    p.skin.leftArm.rotation.set(0.18 * swing * stand + stride * 0.95 - air * 0.8, 0, 0.1 + 0.08 * swing)
    p.skin.rightLeg.rotation.set(0.2 * swing * stand + stride * 1.1 - air * 0.7, 0, -0.02)
    p.skin.leftLeg.rotation.set(-0.22 * swing * stand - stride * 1.1 + air * 0.5, 0, 0.02)
    p.skin.body.rotation.set(0.03 + breath * 0.02 * stand, mix(-0.24 * back, 0.1, swing) * stand, 0)
    p.skin.head.rotation.set(-0.04 + breath * 0.02, mix(0.2 * back, -0.06, swing) * stand, 0)
    p.rotation.x = 0.16 * s.run
    p.position.y += Math.abs(stride) * 0.6
    p.cape.rotation.x += 0.05 * breath + 0.7 * s.run

    const held = Math.max(0, Math.min(1, (s.sword - 0.3) / 0.15))
    this.sword.visible = held > 0
    this.sword.scale.setScalar(Math.max(0.001, held))
  }

  private finish() {
    this.on = false
    this.sword.visible = false
    this.portal.frame.visible = this.portal.pane.visible = false
    this.engine.setMainSpot({ x: 0, y: 0, z: 0, yaw: 0 })
    this.engine.setMainScale(1)
    this.engine.setPlayerYaw(this.rest)
    if (!this.shade) this.engine.setContactShadowVisible((this.shade = true))
    queueMicrotask(this.done)
  }

  dispose() {
    if (this.on) this.finish()
    this.engine.removeStageProp(this.portal.frame)
    this.engine.removeStageProp(this.portal.pane)
    this.sword.parent?.remove(this.sword)
    this.portal.dispose()
    this.sword.geometry.dispose()
    ;(this.sword.material as { dispose(): void }).dispose()
  }
}

