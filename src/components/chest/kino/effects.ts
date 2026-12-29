import { AdditiveBlending, Color, FogExp2, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three'
import { arena, Blade, brazier, Crowd, FIRES, flagSkin, STEELS } from './arena'
import { Cloth } from './cloth'
import { Coffer } from './coffer'
import type { Show } from './end'
import { Flames, Lightning } from './flame'
import { Isle, type Kind } from './isle'
import { at, E, mix, ramp, sat } from './keys'
import { Sparks, type Spray } from './sparks'
import { Blaze, rim, Shock, Stage } from './stage'
import { StormSky } from './storm'
import { Voice } from './voice'
import { Star } from './wearer'

/**
 * Эффекты. Ночная арена, полные трибуны, гроза. С неба падают живые мечи и встают кругом; один за другим идут на игрока.
 * Удар — отбил: меч летит в сундук и застревает. Третий — и весь круг срывается в бурю, замирает и бьёт в одну точку.
 * Мечи вонзаются в песок полукругом, в середину с молнией падает герой — и от удара о землю вспыхивает его эффект.
 */
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const INTRO = 2.75
const LAST = 2.3
const REVEAL = 1.6
const NAME = 2.55
const SIZE = 2.6 / 16
const CRATE = V(0, 2.5, 0)
const HEART = V(0, 3.7, 0)
const SPOT = V(0, 2.02, 0)
/** Петля ожидания 2,2 с: всё, что качается, кратно ей. */
const W = (Math.PI * 2) / 2.2
const TONE = { base: '#ffb45a', hit: ['#7fe6ff', '#ffd24a', '#b57bff'], last: '#dbe8ff' }
const RING = 14
/** Поединщики: где встают перед игроком и как входят в сундук. */
const DUEL = [V(-1.9, 4.9, 4.7), V(1.9, 5.0, 4.7), V(0.1, 5.7, 4.2)]
const STAB = [V(0.72, -0.6, -0.42), V(-0.76, -0.52, -0.4), V(0.04, -1, -0.1)].map((v) => v.normalize())

/** Серп от встречного удара: проходит по кадру за десятую секунды, точками. */
class Slash {
  readonly mesh: Mesh
  readonly u = { uP: { value: 1 }, uC: { value: new Color('#ffffff') }, uTurn: { value: 0 } }
  private t0 = Infinity
  constructor() {
    this.mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending, uniforms: this.u,
      vertexShader: 'varying vec2 vP; void main() { vP = uv * 2. - 1.; vec4 m = viewMatrix * modelMatrix * vec4(0., 0., 0., 1.); m.xy += position.xy * modelMatrix[0][0]; gl_Position = projectionMatrix * m; }',
      fragmentShader: `varying vec2 vP; uniform float uP, uTurn; uniform vec3 uC; void main() { vec2 p = (floor(vP * 44.) + .5) / 44.; float c = cos(uTurn), s = sin(uTurn); p = vec2(p.x * c - p.y * s, p.x * s + p.y * c); p.y *= 1.25;
 float r = length(p), a = atan(p.y, p.x) / 3.1416; float head = mix(-.95, .95, min(1., uP * 2.2)); float tail = mix(-.95, .95, max(0., uP * 1.7 - .7)); float k = clamp((a - tail) / max(.01, head - tail), 0., 1.) * step(a, head) * step(tail, a);
 float w = .02 + .15 * sin(clamp((a + 1.) * .5, 0., 1.) * 3.1416) * k * (1. - k * k * k * k); float d = abs(r - .78 + w * .5); float body = step(d, w); gl_FragColor = vec4(mix(uC, vec3(1.), smoothstep(w, w * .3, d) * k) * body * (.25 + k * 2.6) * (1. - uP), 1.); }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 7
    this.mesh.visible = false
  }
  fire(t: number, at_: Vector3, size: number, turn: number, c: Color) {
    this.t0 = t
    this.mesh.position.copy(at_), this.mesh.scale.setScalar(size)
    this.u.uTurn.value = turn, this.u.uC.value.copy(c)
  }
  update(t: number) {
    const k = (t - this.t0) / 0.3
    this.mesh.visible = k >= 0 && k < 1
    this.u.uP.value = sat(k)
  }
}

export function effectsShow(canvas: HTMLCanvasElement): Show {
  const S = new Stage(canvas)
  const { scene, rig, film, key: moon, fill, lamps } = S
  const look = film.look
  const sky = new StormSky()
  sky.u.uTone.value.set('#5f86ff'), sky.u.uDeep.value.set('#0b1330'), (sky.u.uCorona.value = 0), (sky.u.uR.value = -1), (sky.u.uSwirl.value = 1.1)
  scene.add(sky.mesh)
  const plan = arena()
  const land = new Isle(plan.blocks)
  scene.add(land.mesh)
  // Помост отдельно: его взрыв разносит целиком, а трибуны стоят.
  const steps = new Map<string, Kind>()
  for (let x = -3; x <= 3; x++)
    for (let z = -3; z <= 3; z++) {
      const r = Math.hypot(x, z)
      if (r < 3.2) steps.set(`${x},1,${z}`, r > 2.3 ? 'sandbrick' : 'carved')
      if (r < 1.9) steps.set(`${x},2,${z}`, Math.abs(x) === 1 && Math.abs(z) === 1 ? 'trim' : 'carved')
    }
  const dais = new Isle(steps)
  scene.add(dais.mesh)
  const crowd = new Crowd(plan.seats)
  scene.add(...crowd.meshes)
  const fires = new Flames(FIRES.map((a) => ({ p: brazier(a), s: 2.7 })))
  scene.add(fires.mesh)
  const halos = FIRES.map((a) => {
    const b = new Blaze(4.2)
    b.mesh.position.copy(brazier(a)).y += 1.2
    scene.add(b.mesh)
    return b
  })
  const flags: Cloth[] = []
  const flag = (a: number, r: number, y: number, w: number, h: number, dots: number) => {
    const c = new Cloth(w, h, dots, flagSkin, undefined, flags.length)
    c.mesh.position.set(Math.sin(a) * r, y, Math.cos(a) * r)
    c.mesh.rotation.y = a + Math.PI
    flags.push(c)
    scene.add(c.mesh)
  }
  for (const a of FIRES) flag(a, 11.35, 4.75, 2.1, 3.7, 9)
  for (const a of [2.2, 2.68, 3.14 + 0.0001, 3.6, 4.08]) flag(a, 21, 20.4, 3.6, 8.6, 7)
  const coffer = new Coffer('effects')
  scene.add(coffer.root)
  const swords = Array.from({ length: RING }, (_, i) => {
    const b = new Blade(i < 2 ? STEELS[i]! : i === 2 ? 'nether' : STEELS[(i * 3 + 1) % 4]!, i === 2 ? 5.4 : 3.9)
    scene.add(b.mesh)
    return b
  })
  const slash = new Slash()
  scene.add(slash.mesh)
  const glow = new Blaze(5), blaze = new Blaze(15)
  glow.mesh.position.copy(HEART), blaze.mesh.position.copy(HEART)
  scene.add(glow.mesh, blaze.mesh)
  const bolts = [new Lightning(), new Lightning(), new Lightning()]
  scene.add(...bolts.map((b) => b.mesh))
  const star = new Star(3.0)
  star.root.visible = false
  scene.add(star.root)
  S.reflect(sky.mesh, [{ at: V(9, 6, 8), color: '#ffab5a', k: 20, size: 3 }, { at: V(-10, 6, 6), color: '#ff8a3a', k: 16, size: 3 }, { at: V(0, 12, -13), color: '#8fb0ff', k: 24, size: 5 }, { at: V(-8, 9, -9), color: '#ff9a4a', k: 14, size: 3 }, { at: V(2, -5, 8), color: '#6a4a2a', k: 6, size: 4 }])
  moon.position.set(7, 24, -16)
  moon.color.set('#9db8ff')
  const cam_ = moon.shadow.camera
  cam_.left = cam_.bottom = -20
  cam_.right = cam_.top = 20
  cam_.updateProjectionMatrix()
  const front = lamps[0]!, fireL = lamps[1]!, core = lamps[2]!, fireR = lamps[3]!

  const all: Sparks[] = []
  let seed = 211
  const spray = (s: Spray) => {
    const x = new Sparks(s, seed++)
    all.push(x)
    scene.add(x.mesh)
    return x
  }
  const embers = spray({ shape: 'ember', n: 420, at: V(0, 7, -2), box: [34, 13, 34], speed: [0.3, 1.4], dir: V(0.3, 1, 0), cone: 0.4, life: [2.5, 6], size: [0.02, 0.06], from: '#ffd28a', to: '#ff6a1c', heat: 4.5, cool: 1.6, curl: 2.4, loop: true })
  const haze = spray({ shape: 'smoke', n: 34, at: V(0, 1.6, -5), box: [30, 1.6, 22], speed: [0.2, 0.7], flat: 0, life: [8, 14], size: [2.4, 6], from: '#6a4a3a', to: '#2a2440', loop: true, alpha: 0.16 })
  const hitFx = [0, 1, 2].map(() => ({
    clang: spray({ shape: 'spark', n: 420, at: V(0, 0, 0), speed: [4, 24], life: [0.16, 0.7], size: [0.014, 0.04], from: '#ffffff', to: '#ffb43a', heat: 13, cool: 2, drag: 3, gravity: 9, stretch: 2.3 }),
    bite: spray({ shape: 'spark', n: 420, at: HEART.clone(), speed: [4, 20], dir: V(0, 0.5, 1), cone: 0.9, life: [0.2, 0.9], size: [0.018, 0.05], from: '#ffffff', to: '#ffb43a', heat: 12, cool: 2, drag: 3, gravity: 7, stretch: 2.2 }),
    chips: spray({ shape: 'pixel', n: 220, at: HEART.clone(), speed: [2, 11], dir: V(0, 0.7, 0.8), cone: 0.9, life: [0.5, 1.5], size: [0.04, 0.12], from: '#b98cff', to: '#3a1f66', heat: 1.2, drag: 1.3, gravity: 11 }),
    dust: spray({ shape: 'smoke', n: 16, at: V(0, 1.6, 0), speed: [3, 9], flat: 0.08, life: [0.4, 1.1], size: [0.4, 1.1], from: '#c8a078', to: '#6a5040', drag: 2.2, curl: 0.8, alpha: 0.6 }),
    shock: new Shock(), ring: new Shock(),
  }))
  // Вход мечей в песок: пыль и искры у каждого свои.
  const drops = Array.from({ length: RING }, () => spray({ shape: 'pixel', n: 90, at: V(0, 0.6, 0), speed: [2, 9], dir: V(0, 1, 0), cone: 0.55, life: [0.4, 1.1], size: [0.04, 0.13], from: '#e0b888', to: '#7a5a40', heat: 1.1, drag: 1.4, gravity: 13 }))
  const plants = Array.from({ length: RING }, () => spray({ shape: 'pixel', n: 90, at: V(0, 0.6, 0), speed: [2, 9], dir: V(0, 1, 0), cone: 0.55, life: [0.4, 1.1], size: [0.04, 0.13], from: '#e0b888', to: '#7a5a40', heat: 1.1, drag: 1.4, gravity: 13 }))
  const gale = spray({ shape: 'spark', n: 900, at: V(0, 3.2, 0), box: [9, 5, 9], speed: [0.2, 1], dir: V(0, 1, 0), cone: 0.4, life: [0.3, 0.8], size: [0.016, 0.045], from: '#ffffff', to: '#b48aff', heat: 6, cool: 2, swirl: 9, loop: true, stretch: 1.6 })
  const grit = spray({ shape: 'pixel', n: 700, at: V(0, 2.2, 0), box: [11, 4, 11], speed: [0.4, 2], dir: V(0, 1, 0), cone: 0.5, life: [0.4, 1.1], size: [0.03, 0.1], from: '#e0b888', to: '#8a6a4a', heat: 1.2, swirl: 6.5, loop: true })
  const boom = {
    core: spray({ shape: 'spark', n: 1500, at: HEART.clone(), speed: [12, 52], life: [0.35, 1.4], size: [0.02, 0.065], from: '#ffffff', to: '#ffa94a', heat: 13, cool: 2, drag: 2.4, gravity: 5, stretch: 2.5 }),
    wood: spray({ shape: 'pixel', n: 760, at: HEART.clone(), box: [2, 2, 2], speed: [5, 24], dir: V(0, 0.6, 0.2), cone: 0.95, life: [0.8, 2], size: [0.05, 0.19], from: '#b98cff', to: '#3a1f66', heat: 1.3, drag: 1, gravity: 11 }),
    sand: spray({ shape: 'pixel', n: 900, at: V(0, 0.9, 0), box: [5, 0.6, 5], speed: [6, 24], dir: V(0, 0.8, 0), cone: 0.8, life: [0.8, 2], size: [0.04, 0.14], from: '#ecc898', to: '#8a6a4a', heat: 1.2, drag: 1.2, gravity: 12 }),
    dust: spray({ shape: 'smoke', n: 60, at: V(0, 1, 0), speed: [9, 22], flat: 0.07, life: [0.5, 1.25], size: [0.8, 2.2], from: '#ffdcae', to: '#a07a5a', heat: 1.3, cool: 1, drag: 1.8, curl: 1.3, alpha: 0.7 }),
    wave: new Shock(), wave2: new Shock(),
  }
  const land_ = {
    spark: spray({ shape: 'spark', n: 900, at: V(0, 0.7, 0), speed: [6, 30], dir: V(0, 0.35, 0), cone: 0.85, life: [0.25, 1], size: [0.016, 0.05], from: '#ffffff', to: '#6fa8ff', heat: 13, cool: 2.5, drag: 2.8, gravity: 5, stretch: 2.4 }),
    dust: spray({ shape: 'smoke', n: 34, at: V(0, 0.8, -0.6), speed: [6, 15], flat: 0.05, life: [0.4, 1], size: [0.5, 1.4], from: '#e6ecff', to: '#7a80b0', drag: 2.2, curl: 1, alpha: 0.32 }),
    wave: new Shock(),
  }
  const volt = spray({ shape: 'spark', n: 170, at: V(0, 1.6, -0.6), box: [9, 3, 5], speed: [2, 8], life: [0.1, 0.32], size: [0.014, 0.04], from: '#ffffff', to: '#6fa8ff', heat: 9, cool: 3, loop: true, stretch: 2.4 })
  const drift = spray({ shape: 'ember', n: 420, at: V(0, 4.4, -2.6), box: [17, 9, 8], speed: [0.2, 1.1], dir: V(0, 1, 0), cone: 0.5, life: [1.8, 4.4], size: [0.02, 0.07], from: '#e8f0ff', to: '#5f8cff', heat: 5.5, cool: 2, curl: 2, loop: true })
  const shocks = [...hitFx.flatMap((b) => [b.shock, b.ring]), boom.wave, boom.wave2, land_.wave]
  for (const s of shocks) film.warpScene.add(s.warp), scene.add(s.rim)

  let real = 0, T = 0, hold = 0, boomAt = Infinity, started = false, popped = 0, landed = false, bitten = 0
  let hits: number[] = []
  const tone = new Color(TONE.base), want = new Color(TONE.base), white = new Color(1, 1, 1), c1 = new Color(), fireC = new Color()
  const v1 = V(0, 0, 0), v2 = V(0, 0, 0), v3 = V(0, 0, 0), p1 = V(0, 0, 0), d1 = V(0, 1, 0), p2 = V(0, 0, 0), d2 = V(0, 1, 0)
  /** Место меча в круге: спереди просвет, чтобы круг не закрывал сундук. */
  const slot = (i: number) => 0.72 + ((i + 0.5) / RING) * (Math.PI * 2 - 1.44)
  const dropAt = (i: number) => 0.62 + ((i * 5) % RING) * 0.075
  const plantAt = (i: number) => REVEAL - 0.62 + ((i * 5) % RING) * 0.034
  const voice = new Voice(['fx-arena', 'fx-rain', 'fx-hit-1', 'fx-hit-2', 'fx-hit-3', 'fx-storm', 'fx-boom', 'fx-plant', 'fx-land', 'chord-mythic', 'sigh'])
  const said = new Set<string>()
  const say = (on: boolean, f: string, gain = 1, more: { rate?: number; from?: number; pan?: number; loop?: boolean } = {}, id = f) => {
    if (on && !said.has(id)) said.add(id), voice.play(real, f, gain, more)
  }
  const askAt = () => (hits.length < 3 ? (hits.length ? hits[hits.length - 1]! + 0.62 : INTRO) : hits.length === 3 ? hits[2]! + LAST * 0.7 : Infinity)
  function hit(): boolean {
    if (T < askAt() || hits.length > 3) return false
    hits.push(T)
    if (hits.length <= 3) {
      const i = hits.length - 1, b = hitFx[i]!
      popped = i + 1
      want.set(TONE.hit[i]!)
      c1.copy(want).lerp(white, 0.4)
      // Встретили клинок у самого острия.
      v1.copy(DUEL[i]!).lerp(rig.pos, 0.26)
      b.clang.tint(white, want), b.clang.fire(T, v1)
      b.shock.fire(T, v1, 6 + i * 1.6, 0.42, c1, 0.8)
      slash.fire(T, v1, 2.7 + i * 0.5, [2.5, 0.4, 1.4][i]!, c1)
      hold = 0.045 + i * 0.012
      rig.trauma = Math.min(1, rig.trauma + 0.42 + i * 0.1)
      rig.kick((i === 0 ? 1 : i === 1 ? -1 : 0) * 2, 0.8, 3 + i, (i % 2 ? 1 : -1) * 1.1)
    }
    return true
  }
  function begin() {
    T = real = hold = popped = bitten = 0
    hits = []
    boomAt = Infinity
    landed = false
    tone.set(TONE.base), want.set(TONE.base)
    all.forEach((s) => s.stop())
    for (const s of [embers, haze]) s.fire(-9)
    drops.forEach((s, i) => s.fire(dropAt(i), v1.set(Math.sin(slot(i)) * 6.4, 0.6, Math.cos(slot(i)) * 6.4)))
    star.root.visible = false
    star.pose(0, 0)
    voice.clear(), said.clear()
    started = true
  }
  function step(dtReal: number) {
    if (!started) begin()
    real += dtReal
    const since = T - boomAt, s = hits.length >= 3 ? T - hits[2]! : -1
    let rate = 1
    // Круг замер: время вязнет, потом удар в полную скорость.
    if (s >= 0 && since < 0) rate = at(s, [[1.5, 1], [1.6, 0.6], [1.92, 0.6], [2.0, 1, E.in2]])
    if (since >= 0) rate = at(since, [[0, 1], [0.16, 1], [0.26, 0.3], [0.36, 0.3], [0.56, 1, E.in2]])
    if (s > LAST * 0.8 && since < 0 && star.stall(dtReal)) rate = 0.05
    if (hold > 0) (hold -= dtReal), (rate = 0)
    const dt = dtReal * rate
    T += dt
    // Отбитый меч вошёл в сундук.
    if (popped > bitten && T >= hits[popped - 1]! + 0.17) bite(bitten++)
    if (hits.length >= 3 && boomAt === Infinity && T >= hits[2]! + LAST) blow()
    if (T - boomAt >= REVEAL && !landed) touch()
    speak(T - boomAt)
    draw(dt, dtReal)
  }
  function bite(i: number) {
    const b = hitFx[i]!
    c1.set(TONE.hit[i]!)
    v1.copy(HEART).addScaledVector(STAB[i]!, -0.9)
    b.bite.tint(white, c1), b.bite.fire(T, v1), b.chips.fire(T, v1), b.dust.fire(T)
    b.ring.fire(T, v1, 11 + i * 3, 0.6, c1.lerp(white, 0.35), 0.9)
    hold = 0.03 + i * 0.014
    rig.trauma = Math.min(1, rig.trauma + 0.42 + i * 0.12)
    rig.kick(0, -0.8, 2.4 + i, 0)
  }
  function blow() {
    boomAt = T
    hold = 0.05
    want.set(TONE.last), tone.copy(want)
    const go = T + 0.001
    for (const s of [boom.core, boom.wood, boom.sand, boom.dust]) s.fire(go)
    boom.dust.lit(c1.set('#ffb070'), 0.7)
    boom.wave.fire(go, HEART, 38, 1, c1.set('#ffe0b0'), 1.1)
    boom.wave2.fire(go + 0.07, HEART, 19, 0.65, c1.set('#c8b0ff'), 0.7)
    plants.forEach((s, i) => s.fire(boomAt + plantAt(i), v1.copy(bed(i, v2)).setY(0.6)))
    rig.trauma = 1
    voice.play(real, 'fx-boom', 1)
  }
  function touch() {
    landed = true
    land_.spark.fire(T), land_.dust.fire(T)
    land_.wave.fire(T, v1.set(0, 0.8, 0), 24, 0.8, c1.set('#bcd4ff'), 1)
    bolts[0]!.fire(T, V(2.4, 34, -5), V(0.05, 0.5, -0.5), 0.55)
    bolts[1]!.fire(T + 0.1, V(-13, 34, -30), V(-9, 14, -24), 0.7)
    bolts[2]!.fire(T + 0.26, V(17, 36, -30), V(11, 15, -24), 0.6)
    hold = 0.045
    rig.trauma = 0.85
    rig.kick(0, -2.8, 1.4, 0)
  }
  function speak(since: number) {
    say(T >= 0, 'fx-arena', 0.55, { loop: true })
    say(T > 0.3, 'fx-rain', 0.85)
    for (let i = 0; i < 3; i++) say(hits[i] !== undefined, 'fx-hit-' + (i + 1), 0.92 + i * 0.03)
    if (hits.length >= 3) say(T - hits[2]! > 0.36, 'fx-storm', 0.92)
    if (hits.length >= 3 && T - hits[2]! > LAST - 0.05 && boomAt === Infinity && !said.has('hush')) said.add('hush'), voice.quiet(real, 40)
    say(since > REVEAL - 0.66, 'fx-plant', 0.8)
    say(since > REVEAL, 'fx-land', 1)
    say(since > REVEAL + 0.03, 'chord-mythic', 0.85)
    say(since > REVEAL + 0.6, 'sigh', 0.4)
    say(since > 1.5, 'fx-arena', 0.4, { loop: true }, 'arena2')
  }
  /** Где мечи стоят в развязке: два ряда полукругом за героем. */
  const bed = (i: number, to: Vector3) => {
    const k = i / (RING - 1), a = (k - 0.5) * 3.5, r = i % 2 ? 4.9 : 3.5
    return to.set(Math.sin(a) * r * 1.2, 0.5, -Math.cos(a) * r * 0.85 - 0.3)
  }

  function sword(i: number, s: number, since: number) {
    const b = swords[i]!, a0 = slot(i), size = i === 2 ? 5.4 : 3.9
    const h = (k: number) => (hits[k] === undefined ? -1 : T - hits[k]!)
    // Падает с неба, стоит в песке, потом оживает и поднимается остриём к сундуку.
    const wake = ramp(T, 1.95 + (i % 5) * 0.05, 2.5 + (i % 5) * 0.05, E.io)
    const fall = sat((T - dropAt(i) + 0.16) / 0.16)
    b.mesh.visible = fall > 0
    b.mesh.scale.setScalar(size / 33.94)
    const stuck = v1.set(Math.sin(a0) * 6.4, 0.5 + size * 0.36 + (1 - fall) * 22, Math.cos(a0) * 6.4)
    p1.copy(stuck)
    d1.set(Math.sin(a0) * 0.22, -1, Math.cos(a0) * 0.22 + 0.05).normalize()
    let roll = ((i * 7) % 5) * 0.25 - 0.5, heat = 0, spin = 0
    const bob = Math.sin(T * W + i * 1.7)
    p2.set(Math.sin(a0) * 6.7, 4.3 + bob * 0.16 + (i % 3) * 0.5, Math.cos(a0) * 6.7)
    d2.copy(HEART).sub(p2).normalize()
    if (wake > 0) p1.lerp(p2, wake), (p1.y += Math.sin(wake * Math.PI) * 0.7), d1.lerp(d2, wake).normalize()
    // Поединщик выходит вперёд и целится в игрока.
    if (i < 3) {
      const out = i === 0 ? ramp(T, 2.1, 2.7, E.io) : h(i - 1) >= 0 ? ramp(h(i - 1), 0.28, 0.82, E.io) : 0
      if (out > 0) {
        p2.copy(DUEL[i]!)
        p2.y += Math.sin(T * W) * 0.12, (p2.x += Math.sin(T * W + 1) * 0.07), (p2.z += Math.sin(T * W * 2) * 0.1)
        d2.copy(EYE).sub(DUEL[i]!).add(v2.set([1.5, -1.5, 0.2][i]!, [-1.6, -1.7, -2.4][i]!, 0)).normalize()
        p1.lerp(p2, out), (p1.y += Math.sin(out * Math.PI) * 1.2), d1.lerp(d2, out).normalize()
        roll = mix(roll, [0.5, -0.5, 0.0][i]! + Math.sin(T * W) * 0.12, out)
        heat = out * (0.3 + 0.2 * Math.sin(T * W * 2))
      }
      const q = h(i)
      if (q >= 0) {
        // Отбит: кувырком в сундук, входит по гарду и дрожит.
        const k = sat(q / 0.17), dir = STAB[i]!
        p2.copy(HEART).addScaledVector(dir, -size * (i === 2 ? 0.56 : 0.6))
        p1.copy(DUEL[i]!).lerp(p2, E.in2(k))
        p1.y += Math.sin(k * Math.PI) * 0.9
        d1.copy(d2).applyAxisAngle(v2.set(i === 1 ? -0.3 : 0.3, 0.2, 1).normalize(), (1 - k) * -Math.PI * 3 * (i === 1 ? -1 : 1))
        if (k > 0.8) d1.copy(dir)
        const wob = Math.exp(-Math.max(0, q - 0.17) * 6) * Math.sin(q * 70) * 0.09
        d1.applyAxisAngle(v2.set(0, 0, 1), wob).normalize()
        roll = [0.5, -0.4, 0.2][i]!
        heat = Math.exp(-q * 5) * 1.6
      }
    }
    // Буря, пауза, удар в одну точку.
    if (s >= 0 && since < 0 && i > 2) {
      const go = ramp(s, 0.4, 0.62, E.in2), stop = ramp(s, 1.34, 1.52, E.out3), strike = sat((s - 2.06) / (LAST - 2.06))
      const turn = 13 * Math.max(0, Math.min(s, 1.42) - 0.42) ** 2 + 2.2 * Math.max(0, Math.min(s, 1.42) - 0.42)
      const k = (i - 3) / (RING - 3), a = mix(a0, 0.3 + k * Math.PI * 2, go) + turn
      const r = mix(mix(6.7, 3.3 + (i % 3) * 0.7, ramp(s, 0.4, 1.2)), 7.4, stop), y = mix(4.3, 1.8 + (i % 4) * 1.35, ramp(s, 0.4, 1.0))
      p2.set(Math.sin(a) * r, mix(y, HEART.y + 1.1 + Math.sin(a * 2) * 0.4, stop), Math.cos(a) * r)
      // В буре летит плашмя по кругу, замер — остриём в сундук.
      d2.set(Math.cos(a), 0.12, -Math.sin(a)).lerp(v2.copy(HEART).sub(p2).normalize(), stop).normalize()
      p1.lerp(p2, go), d1.lerp(d2, go).normalize()
      p1.lerp(v2.copy(HEART).addScaledVector(d1, -size * 0.42), E.in3(strike))
      heat = Math.max(heat, go * 0.45 + stop * 0.9 + strike * 2.5)
      spin = turn * 0.6 * (1 - stop)
    }
    if (since >= 0) {
      const down = sat((since - plantAt(i) + 0.13) / 0.13)
      if (since < plantAt(i) - 0.13) {
        // Взрыв разбросал.
        const a = (i / RING) * Math.PI * 2 + 0.3, e = (1 - Math.exp(-since * 2.2)) * 15
        p1.set(HEART.x + Math.sin(a) * e, HEART.y + e * (0.45 + (i % 3) * 0.25), HEART.z + Math.cos(a) * e)
        d1.set(Math.sin(a + since * 11), Math.cos(since * 13 + i), Math.cos(a + since * 9)).normalize()
        heat = 2 * Math.exp(-since * 3)
      } else {
        bed(i, p1)
        const lean = p1.x * 0.085
        p1.y += size * 0.36 + (1 - down) * 18
        d1.set(-lean, -1, 0.06 + (i % 3) * 0.05).normalize()
        const wob = Math.exp(-Math.max(0, since - plantAt(i)) * 7) * Math.sin(since * 60 + i) * 0.07
        d1.applyAxisAngle(v2.set(0, 0, 1), wob)
        roll = ((i * 7) % 5) * 0.2 - 0.4
        heat = 0.7 * Math.exp(-Math.max(0, since - REVEAL) * 1.4) * (since > REVEAL ? 1 : 0) + (since > REVEAL ? 0.14 : 0)
      }
    }
    b.aim(p1, d1, roll + spin)
    b.u.uT.value = T
    b.u.uHeat.value = heat
    b.u.uGlint.value = since > REVEAL ? 0.7 : 0.75 + heat * 0.5
    b.u.uC.value.set('#8f5cff')
    if (since > REVEAL - 0.02) b.u.uC.value.set('#5f8cff')
    else if (i < 3 && h(i) >= 0) b.u.uC.value.set(TONE.hit[i]!)
  }
  const EYE = V(0.35, 3.3, 10.4)
  const calmed = (since: number) => ramp(since, REVEAL + 0.4, REVEAL + 1.1)

  function draw(dt: number, dtReal: number) {
    const n = hits.length
    const h = (i: number) => (hits[i] === undefined ? -1 : T - hits[i]!)
    const since = T - boomAt, after = since >= 0
    const s = n >= 3 && !after ? h(2) : -1
    let pop = 0, clash = 0
    for (let i = 0; i < 3; i++) {
      if (h(i) >= 0) clash = Math.max(clash, Math.exp(-h(i) * 11))
      if (h(i) >= 0.17) pop = Math.max(pop, Math.exp(-(h(i) - 0.17) * 6))
    }
    tone.lerp(want, 1 - Math.exp(-dtReal * 5))
    const show = ramp(since, REVEAL, REVEAL + 0.2)
    const gust = s >= 0 ? ramp(s, 0.4, 1.1) * (1 - ramp(s, 1.36, 1.5)) : 0, tense = s >= 0 ? ramp(s, 1.36, 1.55) : 0
    let zap = 0
    bolts.forEach((b, i) => (zap = Math.max(zap, b.update(T) * (i ? 0.45 : 1))))

    const far = sat(Math.max(Math.sin(T * W * 0.5 + 0.6) ** 24, Math.sin(T * W * 0.5 + 0.95) ** 40 * 0.7)) * (after ? 0.35 : 0.5)
    sky.u.uT.value = T
    sky.u.uFlash.value = far + zap * 1.3 + gust * 0.35 * (0.5 + 0.5 * Math.sin(T * 41))
    sky.u.uFlashAt.value.set(after ? 0.3 : 0.45, 0.42, -1)
    sky.u.uSwirl.value = 1.1 + (s >= 0 ? ramp(s, 0.4, 1.4) * 0.9 : after ? 0.9 : 0)
    ;(scene.fog as FogExp2).color.set('#2a2340')
    ;(scene.fog as FogExp2).density = 0.011
    const storm = ramp(since, REVEAL, REVEAL + 0.16)
    moon.intensity = 1.7 + far * 2.2 + zap * 6
    fill.color.set('#5f78d0')
    fill.groundColor.set('#a8603c')
    fill.intensity = 0.62 - storm * 0.2 + zap * 0.6 - tense * 0.25
    // Огонь жаровен: в бурю стелется, на приземлении становится цветом эффекта.
    fireC.set('#ff8424').lerp(c1.set('#4f86ff'), storm)
    fires.u.uT.value = T
    fires.u.uC.value.copy(fireC)
    fires.u.uK.value = 0.92 - tense * 0.6 + (after ? 1.2 * Math.exp(-since * 3) - storm * 0.35 : 0)
    fires.u.uWind.value = 0.12 + Math.sin(T * W) * 0.08 + gust * 0.9
    halos.forEach((b, i) => {
      b.u.uT.value = T, b.u.uC.value.copy(fireC)
      b.u.uK.value = (0.26 + 0.04 * Math.sin(T * W * 3 + i * 2)) * (1 - tense * 0.75) * (1 - storm * 0.45) + (after ? 0.4 * Math.exp(-since * 3) : 0) + storm * 0.05
    })
    flags.forEach((f) => ((f.u.uT.value = T), (f.u.uWind.value = 0.45 + gust * 1.6 + (after ? 2.2 * Math.exp(-since * 1.4) : 0)), f.u.uTug.value.set(0, 0, after ? -1.6 * Math.exp(-since * 1.8) * Math.sin(since * 9) : 0)))
    rim.uRimC.value.set('#9fb4ff').lerp(c1.copy(tone), popped ? 0.3 : 0)
    rim.uRimK.value = 1.35 + pop * 0.9 + zap * 1.5 + (after ? show * 0.9 : 0)
    rim.uRimD.value.set(0.25, 0.5, -1)
    land.mat.emissiveIntensity = 2.2 * (1 - storm * 0.7)
    land.u.uWaveR.value = after ? (since > REVEAL ? (since - REVEAL) * 15 : since * 19) : bitten ? (h(bitten - 1) - 0.17) * 13 : 0
    land.u.uWaveK.value = after ? (since > REVEAL ? 0.34 * Math.exp(-(since - REVEAL) * 3.2) : 0.75 * Math.exp(-since * 2.6)) : bitten ? 0.1 * Math.exp(-(h(bitten - 1) - 0.17) * 3) : 0
    dais.u.uBlastT.value = after ? since : 0
    dais.u.uTorn.value = 1, (dais.u.uBlast.value = 1.5), (dais.u.uFree.value = 7)
    dais.u.uGone.value = ramp(since, 0.5, 1.2)
    dais.mesh.visible = since < 1.25
    // Трибуны: на ударе вскакивают, в паузе застывают.
    const roar = after ? (since > REVEAL ? 1 - ramp(since, REVEAL + 1.6, REVEAL + 2.6) * 0.75 : 0.25) : clampOut(n ? h(n > 3 ? 2 : n - 1) : -1) * (1 - tense) + gust * 0.8 + ramp(T, 0.5, 0.9) * (1 - ramp(T, 1.9, 2.6)) * 0.7
    crowd.update(T, W, roar, after ? Math.exp(-since * 4) * sat(since * 14) * 0.7 : 0)
    ;(crowd.meshes as Mesh[]).forEach((m) => ((m.material as { emissiveIntensity?: number }).emissiveIntensity = 2.2))

    front.color.set(after ? '#eef2ff' : '#ffd2a0')
    if (after) front.position.set(4.6, 4.8, 5.8)
    else front.position.set(3.2, 5.0, 6.8)
    front.distance = 34
    front.intensity = after ? 40 + 170 * show + zap * 120 : 120 * (1 - tense * 0.5) + clash * 60
    fireL.color.copy(fireC).lerp(c1.set('#ffc890'), 0.35 * (1 - storm)), fireR.color.copy(fireL.color)
    fireL.position.set(-9, 6.6, -4), fireR.position.set(9, 6.6, -4)
    fireL.distance = fireR.distance = 42
    fireL.intensity = (170 + Math.sin(T * W * 3) * 14) * (1 - tense * 0.75) * (1 - storm * 0.55) + (after ? 160 * Math.exp(-since * 3) : 0)
    fireR.intensity = (170 + Math.sin(T * W * 4 + 1) * 14) * (1 - tense * 0.75) * (1 - storm * 0.55) + (after ? 160 * Math.exp(-since * 3) : 0)
    core.color.copy(after && since < REVEAL ? c1.set('#ffc890') : tone)
    core.position.copy(after ? v1.set(0, 3.6, since > REVEAL - 0.02 ? -1.7 : 0.6) : v1.set(0, 4.4, 2.2))
    core.distance = after ? 60 : 22
    core.intensity = after ? 900 * Math.exp(-since * 3.4) + (since > REVEAL ? 260 * Math.exp(-(since - REVEAL) * 5) + mix(34, 9, calmed(since)) : 0) : 4 + pop * 60 + clash * 40 + gust * 30 + tense * 10

    /* Сундук. */
    const last = bitten ? h(bitten - 1) - 0.17 : -1
    const jolt = last >= 0 ? Math.exp(-last * 5) * Math.sin(last * 34) : 0
    const strain = at(T, [[1.4, 0], [1.9, 0.35], [2.4, 0.05]]) + pop * 0.5 + gust * 0.9 + tense * 0.25
    coffer.root.visible = !after
    coffer.root.scale.setScalar(SIZE)
    coffer.root.position.set(CRATE.x + jolt * 0.1, CRATE.y - pop * 0.05, CRATE.z - pop * 0.16)
    coffer.root.rotation.set(-pop * 0.07, -0.28 + jolt * 0.05, jolt * 0.05)
    coffer.pose(gust * 0.14 * (0.5 + 0.5 * Math.sin(T * 37)), strain * 0.6, T)
    coffer.cracks.k = [0, 0.22, 0.38, 0.54][popped]! * (popped > bitten ? 0.6 : 1) + (s >= 0 ? ramp(s, 0.4, 1.4) * 0.3 : 0)
    coffer.cracks.glow = 1.8 + pop * 7 + gust * 3 + tense * 1.5
    coffer.cracks.tone.set('#ffd27a').lerp(c1.copy(tone), 0.45)
    glow.mesh.visible = !after
    glow.u.uT.value = T, glow.u.uC.value.copy(tone), (glow.u.uK.value = 0.04 + pop * 0.4 + gust * 0.16 + tense * 0.05)
    swords.forEach((_, i) => sword(i, s, since))
    if (gust > 0.02) gale.fire(-3), grit.fire(-3), (gale.alpha = gust), (grit.alpha = gust * 0.9)
    else gale.stop(), grit.stop()
    slash.update(T)

    blaze.mesh.visible = after && since < 1.2
    blaze.u.uT.value = T * 2, blaze.u.uC.value.set('#ff9a3a'), (blaze.u.uK.value = after ? 0.8 * Math.exp(-since * 4.4) : 0)

    /* Герой падает с молнией. */
    star.root.visible = since > REVEAL - 0.34
    const air = sat((since - REVEAL + 0.34) / 0.34)
    const turn = ramp(since, NAME + 0.55, NAME + 3.1, E.io)
    const dip = since > REVEAL ? Math.exp(-(since - REVEAL) * 7) * 0.3 : 0
    star.root.position.set(SPOT.x + mix(0, -1.5, ramp(since, NAME - 0.35, NAME + 0.4)), SPOT.y + (1 - air) * 17 - dip * Math.sin(sat((since - REVEAL) * 9) * Math.PI), SPOT.z)
    star.root.rotation.y = mix(-0.7, 0.08, ramp(since, REVEAL, REVEAL + 0.5, E.out3)) + turn * Math.PI * 2 + Math.sin((since - NAME - 3.1) * 0.9) * 0.2 * ramp(since, NAME + 3.1, NAME + 3.6)
    star.u.uFlap.value = 0
    star.u.uGain.value = 1.3
    star.u.uSheen.value = -9
    star.u.uThruC.value.set('#8fb4ff')
    star.u.uThru.value = 0
    star.pose(at(since, [[REVEAL - 0.34, 1], [REVEAL - 0.04, 0.9], [REVEAL + 0.12, 0.02, E.out2], [REVEAL + 0.7, 0.05]]), since > REVEAL ? 1 : 0)
    star.update(dt)
    if (after) drift.fire(boomAt - 3), volt.fire(boomAt - 3)
    drift.alpha = show, volt.alpha = show * 0.8
    embers.alpha = after ? 1 - storm : 1
    haze.alpha = 0.16
    all.forEach((q) => q.update(T))
    shocks.forEach((q) => q.update(T))

    camera(s, since, after)

    film.sun.copy(v1.copy(rig.pos).addScaledVector(v2.set(0.3, 0.5, -1).normalize(), 200))
    film.rayTone.set('#8fb0ff')
    look.rays = 0.12 + zap * 0.8
    look.bloom = 0.13 + pop * 0.05 + clash * 0.05 + (after ? 0.05 * Math.exp(-since * 2) : 0) + zap * 0.08
    look.streak = 0.06 + clash * 0.2 + pop * 0.12 + tense * 0.05 + (after ? 0.18 * Math.exp(-since * 2.2) : 0) + zap * 0.16
    look.exposure = after ? at(since, [[0, 0.8], [0.07, 1.0], [REVEAL - 0.5, 0.82], [REVEAL - 0.04, 0.66], [REVEAL + 0.04, 0.86], [REVEAL + 0.2, 1.0], [REVEAL + 0.5, 1.02]]) : at(T, [[0, 0.3], [0.5, 1.05]]) * (1 - tense * 0.22)
    look.flash = 0
    // Герой один в фокусе: арена уходит в мягкую тень, и виден даже самый тихий эффект.
    const soft = calmed(since)
    look.dof = [8.2, 12.4, soft * 0.017, mix(1, 0.52, soft)]
    look.ca = pop * 0.01 + clash * 0.008 + (after ? 0.02 * Math.exp(-since * 2.4) : 0) + zap * 0.006
    look.vig = 0.6
    look.con = 0.34
    look.sat = 1.1
    look.black = at(real, [[0, 1], [0.3, 0]])
    film.lift.set('#14102a').multiplyScalar(0.4)
    S.draw(T, dtReal)
  }
  const clampOut = (q: number) => (q < 0 ? 0 : ramp(q, 0.12, 0.24) * (1 - ramp(q, 0.55, 1.0)))

  function camera(s: number, since: number, after: boolean) {
    // Сквозь арку, над головами трибун, вниз к песку, пока вокруг падают мечи, — и назад.
    const p = v1.set(at(T, [[0, 3.4], [0.34, 2.75], [0.8, 1.6], [1.5, 1.6], [INTRO, EYE.x]]), at(T, [[0, 15.3], [0.34, 15.1], [0.8, 11.4, E.in2], [1.5, 1.5, E.out3], [1.8, 1.45], [INTRO, EYE.y]]), at(T, [[0, 30], [0.34, 23.4, E.lin], [0.8, 16.5, E.lin], [1.5, 8.2, E.out3], [1.8, 8.0], [INTRO, EYE.z, E.io]]))
    const l = v2.set(0, at(T, [[0, 9], [0.7, 3.5], [1.5, 3.3], [INTRO, 3.9]]), 0)
    rig.fov = at(T, [[0, 58], [0.8, 60], [1.5, 54], [INTRO, 46]])
    rig.roll = at(T, [[0, -0.08], [0.8, 0.1], [1.5, -0.04], [2.2, 0]])
    // Каждый упавший меч слышно ногами.
    for (let i = 0; i < RING; i++) if (Math.abs(T - dropAt(i)) < 0.012) rig.trauma = Math.max(rig.trauma, 0.34)
    const idle = Math.max(0, T - INTRO)
    if (!rig.still) (p.x += Math.sin(idle * 0.55) * 0.5), (p.z -= Math.min(0.8, idle * 0.16))
    if (s >= 0) {
      // В бурю — низко и по кругу; круг замер — вверх, чтобы видеть все острия.
      const g = ramp(s, 0.36, 0.8, E.io), a = -1.1 * ramp(s, 0.36, 1.45), up = ramp(s, 1.28, 1.56, E.io)
      p.lerp(v3.set(Math.sin(a) * 10.4, 2.0, Math.cos(a) * 10.4), g).lerp(v3.set(-0.6, 9.6, 9.4), up)
      l.lerp(v3.set(0, 3.8, 0), g).lerp(v3.set(0, 3.0, -0.4), up)
      rig.fov = mix(mix(rig.fov, 58, g), 50 - ramp(s, 1.55, 2.06) * 5, up)
      rig.roll = mix(rig.roll, 0.1 * g, 1) * (1 - up)
      rig.trauma = Math.max(rig.trauma, ramp(s, 0.4, 1.3) * 0.42 * (1 - up))
    }
    if (after) {
      const b = E.out5(sat(since / 1.1)), e = ramp(since, REVEAL - 0.75, REVEAL - 0.1, E.io)
      p.set(mix(-0.6, -1.6, b), mix(9.6, 4.6, b), mix(9.4, 11.0, b)).lerp(v3.set(0.35 + (rig.still ? 0 : Math.sin(T * 0.25) * 0.3), 1.75, mix(7.2, 7.5, ramp(since, NAME - 0.4, NAME + 0.6)) - (rig.still ? 0 : ramp(since, 3.6, 9) * 0.5)), e)
      l.set(0, mix(3, 3.6, b), 0).lerp(v3.set(0.05, 2.75, 0), e)
      rig.fov = mix(at(since, [[0, 60], [0.7, 56]]), 43, e)
      rig.roll = at(since, [[0, -0.05], [0.4, 0.1, E.out3], [1.4, 0]])
    }
    rig.pos.copy(p)
    rig.look.copy(l)
  }

  const ready = Promise.all([Promise.race([star.load('LIGHTNING_CHARGED', 'EFFECT'), new Promise((ok) => setTimeout(ok, 8000))]), voice.ready]).then(() => S.warm())
  return {
    stage: S, hero: star, since: () => T - boomAt,
    focus: () => (T - boomAt > 0.9 ? star.root.position : HEART),
    step, hit, cues: voice.log, ready,
    asks: () => boomAt === Infinity && T >= askAt() && hits.length <= 3,
    named: () => sat((T - boomAt - NAME) / 0.22),
    resize: (w, hh, r) => S.resize(w, hh, r),
    restart: begin,
    time: () => real,
    over: () => T - boomAt > 5.5,
  }
}
