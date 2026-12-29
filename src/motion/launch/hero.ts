import { Color, Vector3, type Camera } from 'three'
import type { SkinAnimation, SkinViewEngine } from '../../vendor/mine3d'
import { gapOf } from '../../lib/facing'
import { calmLight, type Calm } from '../pet/light'
import { motionNow } from '../play'
import { Portal } from './portal'
import { makeSword } from './props'
import { BLOCK, DEPTH, FRAMED_S, airborne, hop, inside, over, shrink, start, step, type Scene } from './steps'

/**
 * Герой лобби во время запуска: за ним слетается рамка портала, он вздрагивает от ударов, оглядывается и достаёт меч;
 * плёнка поднимается с ходом загрузки и светит ему в спину. Игра готова — разворот, разбег, прыжок; игра закрыта —
 * выходит обратно, рамка осыпается. Это «анимация» движка: позу и место фигуры считает её update, часов и кадров
 * кроме движковых нет.
 */
type Part = { rotation: { set(x: number, y: number, z: number): void }; position: { y: number } }
interface Player {
  position: { y: number }
  rotation: { x: number; y: number }
  skin: Record<'head' | 'body' | 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg', Part>
  cape: { rotation: { x: number } }
}
const FLOOR = -16
/** Порог ниже ног героя: камера смотрит сверху, и без этого рамка кажется висящей. */
const SINK = 5
/** Мельче этого рамка не становится: пусть лучше перемычка уйдёт за край. */
const SMALLEST = 0.72
const SWORD_IN_HAND = 0.45
/** Полшага в сторону меча: справа от героя открывается проём с плёнкой. */
const ASIDE = 12.5
/** Ждёт вполоборота к порталу. */
const HALF_TURN = 0.3
/** Свет плёнки на герое: лампы сцены уже стоят сзади, меняются только их цвет и сила. */
const VIOLET = new Color(0.56, 0.2, 1)
const TOP = new Vector3()

const mix = (a: number, b: number, t: number) => a + (b - a) * t
const ease = (t: number) => t * t * (3 - 2 * t)

export interface Stand {
  now: number
  floor: number
}
const LEVEL: Stand = { now: 0, floor: 0 }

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
  private spot = '0|1'
  /** Во сколько раз рамка меньше чертежа: целиком видна и в низком окне. */
  private size = 1
  private flinch = 0
  private readonly lamps: (Calm & { glow: number; side: number })[]
  private readonly rested: () => number
  private readonly stand: () => Stand
  private began = 0

  /**
   * `rested` — куда герой повёрнут сам или рукой игрока, пока стоит на месте. `stand` — под ним пьедестал: насколько подошвы
   * ниже его верха сейчас и на полу; без пьедестала — нули.
   */
  constructor(engine: SkinViewEngine, done: () => void, rested?: () => number, stand?: () => Stand) {
    this.engine = engine
    this.done = done
    this.rested = rested ?? (() => this.began)
    this.stand = stand ?? (() => LEVEL)
    const { rim, fill } = calmLight(engine)
    this.lamps = [{ ...rim, glow: 5, side: -1 }, { ...fill, glow: 5, side: 1 }]
    engine.addStageProp(this.portal.group)
    engine.handOf('right').add(this.sword)
    this.portal.group.traverse((o) => void (o.castShadow = o.receiveShadow = false))
    this.sword.castShadow = this.sword.receiveShadow = false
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
        this.portal.raise()
      }
      return
    }
    this.on = true
    this.s = start()
    this.view = this.engine.viewYaw
    this.began = this.engine.playerYaw
    this.last = motionNow()
    const { group } = this.portal
    group.position.set(-Math.sin(this.view) * DEPTH, FLOOR - SINK + this.stand().floor, -Math.cos(this.view) * DEPTH)
    group.rotation.y = this.view
    this.size = this.fits()
    group.scale.setScalar(this.size)
    this.portal.raise()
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

  /** Верх рамки — ниже верхнего края сцены. */
  private fits(): number {
    const { position, scale } = this.portal.group
    const { camera } = this.engine as unknown as { camera: Camera }
    const top = (k: number) => TOP.set(position.x, position.y + BLOCK * 5 * k, position.z).project(camera).y
    scale.setScalar(1)
    camera.updateMatrixWorld()
    const low = top(0)
    return Math.max(SMALLEST, Math.min(1, (0.95 - low) / (top(1) - low)))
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

  /** Сцену остановили посреди запуска (облегчённая графика): герой сразу на месте, рамки нет. */
  cut() {
    if (this.on) this.finish()
  }

  update(player: Player) {
    if (this.parked) return
    const now = motionNow()
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000))
    this.last = now
    if (!this.on) return
    this.progress += dt
    const was = this.s.way
    step(this.s, dt)
    if ((was - DEPTH) * (this.s.way - DEPTH) < 0) this.portal.touch()
    this.portal.step(this.s, dt)
    this.flinch += (this.portal.jolt - this.flinch) * (1 - Math.exp(-dt * 30))
    this.glow(this.portal.light)
    this.place()
    this.pose(player)
    if (over(this.s)) this.finish()
  }

  private place() {
    const { way, turn } = this.s
    const side = -ASIDE * ease(this.s.side)
    const sin = Math.sin(this.view)
    const cos = Math.cos(this.view)
    const hopped = hop(way, BLOCK * this.size - SINK)
    this.engine.setMainSpot({ x: cos * side - sin * way, y: hopped + this.stand().now, z: -sin * side - cos * way, yaw: 0 })
    this.ground(side, way)
    this.engine.setMainScale(inside(this.s) ? 0 : shrink(way, 0.76 * this.size))
    // Пошёл к порталу — поворот рукой отпускает его: дальше он бежит прямо.
    if (way === 0 && turn === 0) this.rest = gapOf(this.view, this.rested())
    this.engine.setPlayerYaw(this.view + this.rest * (1 - Math.min(1, Math.max(way / 6, turn))) + turn + HALF_TURN * ease(this.s.side) * (1 - Math.min(1, turn)))
    // Пятно под ногами остаётся на полу: в прыжке и за порталом его нет.
    const shade = !airborne(way) && !inside(this.s)
    if (shade !== this.shade) this.engine.setContactShadowVisible((this.shade = shade))
  }

  /** Пятно под ногами рисует страница (lobby-around.css): оно идёт за героем и гаснет в прыжке. */
  private ground(side: number, way: number) {
    const { canvas } = this.engine
    const { camera } = this.engine as unknown as { camera: Camera }
    const at = (x: number) => TOP.set(Math.cos(this.view) * x, FLOOR, -Math.sin(this.view) * x).project(camera).x
    const px = Math.round(((at(side) - at(0)) / 2) * canvas.clientWidth)
    const k = airborne(way) || inside(this.s) ? 0 : 1
    const mark = px + '|' + k
    if (mark === this.spot) return
    this.spot = mark
    const { style } = canvas.parentElement ?? canvas
    style.setProperty('--foot-x', px + 'px')
    style.setProperty('--foot-k', String(k))
  }

  private glow(k: number) {
    for (const l of this.lamps) {
      l.light.color.copy(l.color).lerp(VIOLET, Math.min(1, k * 1.6))
      l.light.intensity = l.power + l.glow * k
      // Плёнка шире героя: свет огибает его с боков, поэтому лампы сходят со спины к плечам.
      TOP.set(Math.cos(this.view) * l.side * 20 - Math.sin(this.view) * 9, l.side > 0 ? 7 : 22, -Math.sin(this.view) * l.side * 20 - Math.cos(this.view) * 9)
      l.light.position.copy(l.at).lerp(TOP, Math.min(1, k * 2.5))
    }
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
    const air = airborne(s.way) ? 1 : 0
    // Оглянулся через плечо на грохот за спиной и вернулся к игроку уже с мечом.
    const glance = s.goal === 'ready' ? ease(Math.min(1, Math.max(0, (s.age - 0.3) / 0.22))) * (1 - ease(Math.min(1, Math.max(0, (s.age - FRAMED_S - 0.12) / 0.3)))) : 0
    const jolt = this.flinch * stand
    // Приставной шаг: ноги расходятся и сходятся один раз.
    const slide = Math.sin(Math.PI * s.side) * stand

    const arm = mix(-2.95 * back, -0.46, swing)
    // Клинок смотрит вперёд и в сторону от лица.
    p.skin.rightArm.rotation.set(arm + breath * 0.02 * stand - stride * 0.5, mix(0, -0.42, swing), mix(-0.06 + 0.3 * back, -0.22, swing))
    p.skin.leftArm.rotation.set(0.18 * swing * stand + stride * 0.95 - air * 0.8, 0, 0.1 + 0.08 * swing)
    p.skin.rightLeg.rotation.set(0.2 * swing * stand + stride * 1.1 - air * 0.7, 0, -0.02 - slide * 0.24)
    p.skin.leftLeg.rotation.set(-0.22 * swing * stand - stride * 1.1 + air * 0.5, 0, 0.02 + slide * 0.2)
    p.skin.body.rotation.set(0.03 + breath * 0.02 * stand + jolt * 0.05, mix(-0.24 * back, 0.1, swing) * stand + 0.34 * glance, 0)
    p.skin.head.rotation.set(-0.04 + breath * 0.02 + jolt * 0.1 - 0.1 * glance, mix(0.2 * back, -0.06, swing) * stand * (1 - glance) + 1.12 * glance, jolt * 0.05)
    p.rotation.x = 0.16 * s.run
    p.position.y += Math.abs(stride) * 0.6 - jolt * 0.35 + slide * 0.5
    p.cape.rotation.x += 0.05 * breath + 0.7 * s.run

    const held = Math.max(0, Math.min(1, (s.sword - 0.3) / 0.15))
    this.sword.visible = held > 0
    this.sword.scale.setScalar(Math.max(0.001, held))
  }

  private finish() {
    this.on = false
    this.sword.visible = false
    this.portal.hide()
    this.glow(0)
    this.s = start()
    this.ground(0, 0)
    this.engine.setMainSpot({ x: 0, y: this.stand().now, z: 0, yaw: 0 })
    this.engine.setMainScale(1)
    this.engine.setPlayerYaw(this.rested())
    if (!this.shade) this.engine.setContactShadowVisible((this.shade = true))
    queueMicrotask(this.done)
  }

  dispose() {
    if (this.on) this.finish()
    this.engine.removeStageProp(this.portal.group)
    this.sword.parent?.remove(this.sword)
    this.portal.dispose()
    this.sword.geometry.dispose()
    ;(this.sword.material as { dispose(): void }).dispose()
  }
}

