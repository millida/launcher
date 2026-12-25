import { AmbientLight, Color, DirectionalLight, FogExp2, HemisphereLight, PointLight, Scene, Vector3 } from 'three'
import { Coffer } from './coffer'
import { Ray } from './crystal'
import type { Show } from './end'
import { frame, Gate } from './gate'
import { Ghast } from './ghast'
import { Isle, Rubble } from './isle'
import { at, E, mix, ramp, sat } from './keys'
import { PAL } from './paint'
import { Sparks, type Spray } from './sparks'
import { Blaze, Dome, rim, Shock, Stage } from './stage'
import { Voice } from './voice'
import { Star } from './wearer'
import { AuroraSky, caverns, clearing, HellSky, LavaFall, LavaSea } from './worlds'

/**
 * Портал. Зимняя ночь, сияние, в руинах — рама, а в плёнку портала вбит сундук. Каждый удар рвёт плёнку шире: за ней
 * Незер, оттуда тянет, и поляна по блоку уходит внутрь. На третьем ударе за сундуком просыпается гаст, его шар летит в
 * лицо игроку — сундук лопается, а камеру затягивает на ту сторону. Там, перед лавопадом, ждёт герой.
 */
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const TONE = { base: '#a24dff', hit: ['#d04dff', '#ff5a9a', '#ff7a2a'], hot: '#ff8a2e' }
const INTRO = 2.7
/** От третьего удара до взрыва и от взрыва до той стороны. */
const LAST = 2.5
const CROSS = 0.62
const REVEAL = 1.95
const NAME = 2.75
const SEA = -14
const CHEST = V(0, 3.1, 0.35)
/** Герой по ту сторону, перед лавопадом. */
const SPOT = V(0, 2.6, -30)

export function portalShow(canvas: HTMLCanvasElement): Show {
  const S = new Stage(canvas)
  const { scene, rig, film, key: moon, fill, lamps } = S
  const look = film.look

  /* ── Поляна ── */
  const sky = new AuroraSky()
  scene.add(sky.mesh)
  const field = clearing()
  const land = new Isle(field.blocks, field.caps)
  land.u.uHeld.value = 0.42
  // Летящий блок не залепляет объектив.
  land.u.uLens.value = 6
  scene.add(land.mesh)
  const posts = new Isle(frame())
  posts.u.uHeld.value = 2
  scene.add(posts.mesh)
  const gate = new Gate()
  scene.add(gate.mesh)
  const coffer = new Coffer('flame')
  coffer.root.scale.setScalar(2.7 / 16)
  scene.add(coffer.root)
  const halo = new Blaze(9)
  scene.add(halo.mesh)
  // Шар летит из одного мира в другой: по ту сторону рамы его рисует один снимок, по эту — второй.
  const ball = new Blaze(5), ballFar = new Blaze(5)
  scene.add(ball.mesh)
  const dome = new Dome(), dome2 = new Dome()
  dome.u.uC.value.set('#ff7a1e'), dome2.u.uC.value.set('#c24bff')
  scene.add(dome.mesh, dome2.mesh)
  S.reflect(sky.mesh, [{ at: V(5, 7, 10), color: '#cfe2ff', k: 12, size: 3 }, { at: V(-9, 4, 6), color: '#7a8cff', k: 9, size: 2.4 }, { at: V(0, 6, -13), color: '#ff9a4a', k: 18, size: 4.5 }, { at: V(4, -5, 7), color: '#5a7ab8', k: 5, size: 5 }])
  moon.position.set(-12, 15, -17)
  moon.color.set('#a9c8ff')
  const c = moon.shadow.camera
  c.left = c.bottom = -20
  c.right = c.top = 20
  c.updateProjectionMatrix()
  const spill = lamps[0]!, front = lamps[1]!, core = lamps[2]!, boomLamp = lamps[3]!

  /* ── Незер ── */
  const hell = new Scene()
  hell.fog = new FogExp2('#7a1c08', 0.013)
  const roof = new HellSky()
  hell.add(roof.mesh)
  const caves = new Isle(caverns(SEA))
  hell.add(caves.mesh)
  const sea = new LavaSea(SEA)
  hell.add(sea.mesh)
  const falls = [new LavaFall(V(-6, 9, -74), 15, 54, sea), new LavaFall(V(-21, 8, -48), 4, 50, sea), new LavaFall(V(22, 9, -40), 3, 50, sea)]
  falls.forEach((f) => hell.add(f.mesh))
  const under = new HemisphereLight('#3a0a10', '#ff6a1c', 2.6), low = new AmbientLight('#ff5a2a', 0.12)
  const sun = new DirectionalLight('#ffb060', 2.4)
  sun.position.set(6, 12, -70)
  const hotKey = new PointLight('#fff0dc', 0, 40, 1.8), hotSide = new PointLight('#ff7a30', 0, 40, 1.6), hotBoom = new PointLight('#ffb060', 0, 80, 1.6)
  hell.add(under, low, sun, sun.target, hotKey, hotSide, hotBoom)
  const ghast = new Ghast(0.52)
  hell.add(ghast.root)
  const star = new Star(3.0)
  star.root.visible = false
  hell.add(star.root)
  const surge = new Ray(1)
  surge.span(V(-3, SEA, -46), V(-3, 60, -46))
  hell.add(surge.mesh, ballFar.mesh)
  S.reflect(roof.mesh, [{ at: V(5, 7, 10), color: '#ffe6c8', k: 20, size: 2.6 }, { at: V(0, 4, -14), color: '#ff8a2a', k: 30, size: 6 }, { at: V(0, -9, 0), color: '#ff5a14', k: 10, size: 6 }], hell)

  /* ── Частицы ── */
  const all: Sparks[] = []
  let seed = 71
  const spray = (s: Spray, into: Scene = scene) => {
    const x = new Sparks(s, seed++)
    all.push(x)
    into.add(x.mesh)
    return x
  }
  const MID = V(0, 4, -0.6)
  const snow = spray({ shape: 'pixel', n: 1500, at: V(0, 10, 6), box: [40, 24, 36], speed: [0.6, 1.8], dir: V(0.5, -1, 0.1), cone: 0.35, life: [5, 10], size: [0.015, 0.05], from: '#ffffff', to: '#bcd4ff', heat: 0.95, curl: 1.8, loop: true, alpha: 0.85 })
  const haze = spray({ shape: 'smoke', n: 40, at: V(0, 0.8, 2), box: [38, 1.4, 34], speed: [0.1, 0.5], flat: 0, life: [9, 16], size: [2.6, 6.5], from: '#5b78a8', to: '#1c2a4c', loop: true, alpha: 0.2 })
  const draw1 = spray({ shape: 'pixel', n: 900, at: MID.clone(), speed: [5, 17], life: [0.9, 2.1], size: [0.02, 0.07], from: '#dbe9ff', to: '#ffffff', heat: 1.1, swirl: 3.2, suck: true, loop: true })
  const draw2 = spray({ shape: 'spark', n: 420, at: MID.clone(), speed: [4, 13], life: [0.5, 1.3], size: [0.012, 0.03], from: '#8a5aff', to: '#ffd0a0', heat: 2, cool: 8, swirl: 3.8, suck: true, loop: true, stretch: 0.2 })
  const leak = spray({ shape: 'ember', n: 420, at: V(0, 3.6, 0.3), box: [4, 6, 0.3], speed: [0.6, 5], dir: V(0, 0.35, 1), cone: 0.45, life: [0.8, 2.4], size: [0.02, 0.08], from: '#ffd9a0', to: '#ff4a14', heat: 7, cool: 1.6, curl: 2.6, drag: 0.8, loop: true })
  const hitFx = [0, 1, 2].map((i) => ({
    sparks: spray({ shape: 'spark', n: 620, at: CHEST.clone().setZ(1.6), speed: [4, 23], dir: V(0, 0.2, 1), cone: 0.8, life: [0.25, 1], size: [0.018, 0.055], from: '#ffffff', to: '#c05aff', heat: 13, cool: 2, drag: 3, gravity: 7, stretch: 2.3 }),
    chips: spray({ shape: 'shard', n: 150, at: CHEST.clone().setZ(1.2), speed: [2, 11], dir: V(0, 0.4, 1), cone: 0.9, life: [0.7, 2], size: [0.05, 0.2], from: '#e8c8ff', to: '#5a2aa8', heat: 2.2, cool: 0.9, drag: 1.2, gravity: 8 }),
    puff: spray({ shape: 'smoke', n: 40, at: V(0, 0.9, 1.4), speed: [5, 11], flat: 0, life: [0.5, 1.1], size: [0.5, 1.4], from: '#e8f0ff', to: '#8fa8d8', drag: 2.2, curl: 0.8, alpha: 0.3 }),
    shock: new Shock(),
    k: i,
  }))
  const boom = {
    core: spray({ shape: 'spark', n: 2200, at: CHEST.clone(), speed: [14, 70], life: [0.3, 1.3], size: [0.02, 0.065], from: '#ffffff', to: '#ff7a1e', heat: 16, cool: 2, drag: 2.4, gravity: 2, stretch: 2.7 }),
    gold: spray({ shape: 'shard', n: 420, at: CHEST.clone(), box: [2, 2, 1], speed: [4, 24], life: [0.8, 2], size: [0.06, 0.2], from: '#fff0b0', to: '#d98a20', heat: 3, cool: 1.2, drag: 1.1, gravity: 1 }),
    smoke: spray({ shape: 'smoke', n: 80, at: CHEST.clone(), box: [2, 2, 1], speed: [3, 16], life: [0.5, 1.2], size: [1, 3], from: '#d86a34', to: '#3a1420', drag: 2.3, curl: 2.2 }),
    wave: new Shock(), wave2: new Shock(),
  }
  const embers = spray({ shape: 'ember', n: 900, at: V(0, 0, -34), box: [46, 30, 52], speed: [0.6, 2.4], dir: V(0.15, 1, 0), cone: 0.4, life: [2.5, 6], size: [0.025, 0.09], from: '#ffd98a', to: '#ff3a0c', heat: 5, cool: 1.5, curl: 2.6, loop: true }, hell)
  const ash = spray({ shape: 'pixel', n: 700, at: V(0, 6, -30), box: [44, 26, 44], speed: [0.2, 0.9], dir: V(0.3, -1, 0), cone: 0.5, life: [4, 9], size: [0.02, 0.06], from: '#6a4a48', to: '#2a1618', heat: 0.9, curl: 2, loop: true, alpha: 0.8 }, hell)
  const fume = spray({ shape: 'smoke', n: 44, at: V(0, SEA + 3, -48), box: [60, 5, 50], speed: [0.2, 0.9], dir: V(0, 1, 0), cone: 0.5, life: [7, 13], size: [4, 10], from: '#b8401a', to: '#3a0d0c', loop: true, alpha: 0.26 }, hell)
  const around = spray({ shape: 'ember', n: 420, at: SPOT.clone(), box: [8, 6, 4], speed: [0.2, 1.4], dir: V(0, 1, 0), cone: 0.5, life: [1.4, 3.6], size: [0.02, 0.07], from: '#fff0c0', to: '#ff6a1c', heat: 6, cool: 1.6, curl: 1.8, loop: true }, hell)
  const land2 = spray({ shape: 'spark', n: 900, at: SPOT.clone(), speed: [5, 26], life: [0.3, 1.1], size: [0.018, 0.055], from: '#ffffff', to: '#ff8a2e', heat: 13, cool: 2, drag: 2.8, gravity: 5, stretch: 2.2 }, hell)
  const rubble = [
    new Rubble(PAL.obsidian, 300, { size: 9, speed: 22, gravity: 3, drag: 0.9, rough: 0.2, metal: 0.3, dir: V(0, 0.5, 0.7), box: 5 }, 61),
    new Rubble(['#6b3d0d', '#a8691a', '#d99a2c', '#f6c853', '#ffe9a0', '#fff8dc'], 200, { size: 5, speed: 18, gravity: 2, drag: 1.1, rough: 0.2, metal: 0.95, dir: V(0, 0.5, 0.6), box: 2 }, 63),
  ]
  for (const r of rubble) scene.add(r.root)
  const shocks = [...hitFx.map((b) => b.shock), boom.wave, boom.wave2]
  for (const s of shocks) film.warpScene.add(s.warp), scene.add(s.rim)
  const arrival = new Shock()
  film.warpScene.add(arrival.warp), hell.add(arrival.rim)

  /* ── Время и звук ── */
  let real = 0, T = 0, hold = 0, boomAt = Infinity, started = false, popped = 0, revealed = false, pullK = 0
  let hits: number[] = []
  const tone = new Color(TONE.base), want = new Color(TONE.base), white = new Color(1, 1, 1), c1 = new Color(), c2 = new Color()
  const v1 = V(0, 0, 0), v2 = V(0, 0, 0)
  const voice = new Voice(['por-night', 'por-hum', 'por-hit-1', 'por-hit-2', 'por-hit-3', 'por-pull', 'por-ghast', 'por-fire', 'por-boom', 'por-fall', 'por-hell', 'por-land', 'chord-relic', 'sigh'])
  const said = new Set<string>()
  const say = (on: boolean, f: string, gain = 1, more: { rate?: number; from?: number; pan?: number; loop?: boolean } = {}, id = f) => {
    if (on && !said.has(id)) said.add(id), voice.play(real, f, gain, more)
  }
  const askAt = () => (hits.length < 3 ? (hits.length ? hits[hits.length - 1]! + 0.5 : INTRO) : hits.length === 3 ? hits[2]! + LAST * 0.66 : Infinity)
  function hit(): boolean {
    if (T < askAt() || hits.length > 3) return false
    hits.push(T)
    if (hits.length <= 3) smash(hits.length - 1)
    return true
  }
  function smash(i: number) {
    popped = i + 1
    want.set(TONE.hit[i]!)
    const b = hitFx[i]!
    c1.copy(want).lerp(white, 0.35)
    b.sparks.tint(white, want), b.chips.tint(c1, want)
    for (const s of [b.sparks, b.chips, b.puff]) s.fire(T)
    b.shock.fire(T, v1.set(0, 3.6, 0.8), 12 + i * 3, 0.65, c1, 1)
    hold = 0.05 + i * 0.014
    rig.trauma = Math.min(1, rig.trauma + 0.66 + i * 0.12)
    rig.kick((i % 2 ? 1 : -1) * 1.6, 0.8, 5.5 + i, (i % 2 ? -1 : 1) * 1.2)
  }
  function begin() {
    T = real = hold = pullK = 0
    hits = []
    boomAt = Infinity
    popped = 0
    revealed = false
    tone.set(TONE.base), want.set(TONE.base)
    all.forEach((s) => s.stop())
    for (const s of [snow, haze, draw1, draw2, leak, embers, ash, fume, around]) s.fire(-9)
    rubble.forEach((r) => r.fire(1e9, CHEST))
    land.u.uPull.value = land.u.uWaveK.value = 0
    coffer.root.visible = true
    star.root.visible = false
    star.pose(0, 0)
    voice.clear(), said.clear()
    started = true
  }
  function step(dtReal: number) {
    if (!started) begin()
    real += dtReal
    const since = T - boomAt, x = hits.length >= 3 ? T - hits[2]! : -1
    let rate = 1
    // Шар летит, и время вязнет.
    if (x >= 0 && since < 0) rate = at(x, [[LAST * 0.76, 1], [LAST * 0.82, 0.4], [LAST * 0.95, 0.4], [LAST, 1, E.in2]])
    if (x > LAST * 0.7 && since < 0 && star.stall(dtReal)) rate = 0.05
    if (hold > 0) (hold -= dtReal), (rate = 0)
    const dt = dtReal * rate
    T += dt
    const open = [0, 0.3, 0.75, 1.7][popped]! + (x > 0 ? ramp(x, 0, 1.4) * 2.2 : 0)
    pullK += dt * open
    if (hits.length >= 3 && boomAt === Infinity && T >= hits[2]! + LAST) blow()
    speak(T - boomAt)
    paint(dt, dtReal)
  }
  function blow() {
    boomAt = T
    hold = 0.075
    want.set(TONE.hot), tone.copy(want)
    const go = T + 0.001
    for (const s of [boom.core, boom.gold, boom.smoke]) s.fire(go)
    boom.smoke.lit(want, 2.2)
    boom.wave.fire(go, CHEST, 40, 0.8, c1.set('#ffd0a0'), 1.2)
    boom.wave2.fire(go + 0.08, CHEST, 20, 0.6, c1.set('#d98aff'), 0.8)
    rubble.forEach((r) => r.fire(go, CHEST))
    rig.trauma = 1
    voice.play(real, 'por-boom', 1)
  }
  function speak(since: number) {
    say(T >= 0, 'por-night', 0.55, { loop: true })
    say(T > 0.7, 'por-hum', 0.6)
    for (let i = 0; i < 3; i++) say(hits[i] !== undefined, 'por-hit-' + (i + 1), 0.9 + i * 0.05)
    if (hits.length >= 3) {
      const x = T - hits[2]!
      say(x > 0.15, 'por-pull', 0.75)
      say(x > LAST * 0.3, 'por-ghast', 0.85)
      say(x > LAST * 0.62, 'por-fire', 0.85)
      if (x > LAST - 0.07 && boomAt === Infinity && !said.has('hush')) said.add('hush'), voice.quiet(real, 60)
    }
    say(since > 0.12, 'por-fall', 0.9)
    say(since > CROSS + 0.05, 'por-hell', 0.6, { loop: true })
    say(since > REVEAL, 'por-land', 1)
    say(since > REVEAL - 0.36, 'chord-relic', 0.95)
    say(since > REVEAL + 0.1, 'sigh', 0.45)
  }

  function paint(dt: number, dtReal: number) {
    const n = hits.length
    const h = (i: number) => (hits[i] === undefined ? -1 : T - hits[i]!)
    const since = T - boomAt, after = since >= 0, inside = since > CROSS
    const x = n >= 3 && !after ? sat(h(2) / LAST) : 0
    let pop = 0
    for (let i = 0; i < 3; i++) if (h(i) >= 0) pop = Math.max(pop, Math.exp(-h(i) * 7))
    tone.lerp(want, 1 - Math.exp(-dtReal * 6))
    const show = ramp(since, REVEAL, REVEAL + 0.22)

    /* Портал: каждый удар рвёт шире, и дыра после удара чуть стягивается. */
    const open = after ? 1.4 : [0, 0.3, 0.6, 1.0][popped]! * (popped ? at(h(popped - 1), [[0, popped === 1 ? 0 : 0.55], [0.13, 1.22, E.out3], [0.45, 1]]) : 0) + x * 0.35
    gate.u.uT.value = T
    gate.u.uOpen.value = open
    gate.u.uRip.value = n && h(Math.min(3, n) - 1) < 1.4 ? h(Math.min(3, n) - 1) : -1
    gate.u.uRipK.value = 1 + n * 0.2
    gate.u.uK.value = 1 + pop * 0.5
    const heat = sat(open)

    /* Поляна. */
    sky.u.uT.value = T
    sky.u.uK.value = 1.05 + pop * 0.8
    sky.u.uA.value.set('#23f5a4').lerp(c1.set('#ff4fa0'), heat * 0.55)
    sky.u.uB.value.set('#7a55ff').lerp(c1.set('#ff6a2a'), heat * 0.4)
    ;(scene.fog as FogExp2).color.set('#0b1830').lerp(c1.set('#3a1626'), heat * 0.5)
    ;(scene.fog as FogExp2).density = 0.018
    moon.intensity = 2.6
    fill.color.set('#6f9bff'), fill.groundColor.set('#2a3f70')
    fill.intensity = 0.62
    spill.color.copy(tone).lerp(c1.set('#ff8a3a'), heat * 0.8)
    spill.position.set(0, 3.8, 2.4)
    spill.distance = 34
    spill.intensity = after ? 40 : 16 + heat * 52 + pop * 44 + Math.sin(T * 9) * 3
    front.color.set('#ffe0c0')
    front.position.set(4.2, 5.4, 9)
    front.intensity = 34
    core.color.copy(tone).lerp(white, 0.2)
    core.position.set(0, 3.4, 2.6)
    core.intensity = after ? 0 : 5 + pop * 30
    boomLamp.color.set('#ffb070')
    boomLamp.distance = 60
    boomLamp.position.set(0, 4, 2.5)
    boomLamp.intensity = after ? 900 * Math.exp(-since * 4) : pop * 60 + ramp(x, 0.66, 1, E.in2) * 130
    land.u.uPull.value = pullK
    land.u.uLens.value = after ? 12 : 6
    land.u.uWaveR.value = n ? h(Math.min(3, n) - 1) * 16 : 0
    land.u.uWaveK.value = n && !after ? (0.28 + n * 0.12) * Math.exp(-h(Math.min(3, n) - 1) * 2.4) : 0
    posts.mat.emissiveIntensity = 1.4 + n * 1.1 + pop * 6 + x * 4

    /* Сундук: вбит в плёнку, с каждым ударом уходит глубже и болтается. */
    const lh = n ? h(Math.min(3, n) - 1) : -1
    const jolt = lh >= 0 ? Math.exp(-lh * 5) * Math.sin(lh * 34) : 0
    const strain = at(T, [[1.5, 0], [2.1, 0.35], [2.6, 0.1]]) + pop * 0.5 + x * x * 0.9
    coffer.root.visible = !after
    coffer.root.position.set(CHEST.x + jolt * 0.1, CHEST.y - 1.15 + Math.sin(T * 1.6) * 0.04 + x * 0.5, CHEST.z - 0.45 * popped / 3 - pop * 0.35 + x * 0.4)
    coffer.root.rotation.set(-0.06 - pop * 0.22 + Math.sin(T * 1.1) * 0.02, -0.2 + jolt * 0.1 + Math.sin(T * 0.8) * 0.04 + x * 0.2, 0.13 + jolt * 0.08 - popped * 0.07 + Math.sin(T * 14) * 0.02 * x)
    coffer.pose(Math.max(0, Math.sin(T * 15)) * 0.08 * (0.2 + strain) + x * 0.13, strain * 0.7, T)
    coffer.cracks.k = [0, 0.2, 0.36, 0.52][Math.min(3, popped)]! + x * 0.3
    coffer.cracks.glow = 1.6 + pop * 4.5 + x * 0.8 + Math.sin(T * 10) * 0.4
    coffer.cracks.tone.copy(tone).lerp(c1.set('#ffb050'), 0.45)
    halo.mesh.visible = !after
    halo.mesh.position.set(0, 3.8, -0.4)
    halo.u.uT.value = T
    halo.u.uC.value.copy(tone)
    halo.u.uK.value = 0.05 + pop * 0.42

    /* Незер за дырой и вокруг камеры. */
    roof.u.uT.value = sea.u.uT.value = T
    sea.u.uK.value = 1 + show * 0.12
    under.intensity = 2.5
    low.intensity = 0.14
    sun.intensity = 2.6
    const wake = x > 0.36 || after ? 1 : 0
    const gape = after ? 0.1 + 0.2 * Math.max(0, Math.sin(since * 1.3)) : at(x, [[0.36, 0], [0.44, 0.7, E.out3], [0.56, 0.2], [0.66, 1, E.out3], [0.8, 0.5]])
    const rise = popped < 2 ? 0 : 0.35 * ramp(h(1), 0.1, 1.2) + (n >= 3 || after ? 0.65 * (after ? 1 : ramp(x, 0, 0.4, E.out3)) : 0)
    if (inside) ghast.root.position.set(15 + Math.sin(T * 0.5) * 0.8, 11.4 + Math.sin(T * 0.9) * 0.7, -62)
    else ghast.root.position.set(Math.sin(T * 0.7) * 1.1, mix(SEA - 14, -1.2, rise) + Math.sin(T * 1.3) * 0.5, -24)
    ghast.root.scale.setScalar(inside ? 0.85 : 1)
    ghast.root.rotation.set(inside ? 0.05 : -0.05, inside ? -0.35 : Math.sin(T * 0.6) * 0.1, Math.sin(T * 0.8) * 0.05)
    ghast.update(T, wake, inside ? 0.12 : gape)
    hotBoom.position.set(0, 4, inside ? -40 : -16)
    hotBoom.intensity = inside ? show * 60 : 30 + gape * 200 + ramp(x, 0.66, 0.9) * 260
    hotKey.position.set(SPOT.x + 4.6, SPOT.y + 2.6, SPOT.z + 6)
    hotKey.intensity = 105 * show
    hotSide.position.set(SPOT.x - 5, SPOT.y - 2, SPOT.z + 2.5)
    hotSide.intensity = 40 * show

    /* Шар гаста: из пасти в сундук. */
    const f = ramp(x, 0.68, 1, E.in2), lit = ramp(x, 0.6, 0.68)
    v1.set(ghast.root.position.x * (1 - f), mix(ghast.root.position.y + 2.2, 3.9, f), mix(-19, 0.9, f))
    for (const b of [ball, ballFar]) {
      b.mesh.visible = !after && lit > 0 && v1.z > -0.3 === (b === ball)
      b.mesh.position.copy(v1)
      b.u.uT.value = T * 2, b.u.uC.value.set('#ff7a1e'), (b.u.uK.value = lit * mix(0.7, 1.3, f))
    }

    /* Взрыв. */
    for (const [m, d0, len, size] of [[dome, 0, 0.6, 13], [dome2, 0.05, 0.8, 21]] as const) {
      const q = (since - d0) / len
      m.mesh.visible = after && q > 0 && q < 1 && !inside
      m.mesh.position.copy(CHEST)
      m.mesh.scale.setScalar(Math.max(0.01, E.out3(sat(q)) * size))
      m.u.uT.value = T * 2.2, (m.u.uHole.value = mix(0.1, 0.86, sat(q))), (m.u.uK.value = (m === dome ? 1.2 : 0.7) * ramp(q, 0, 0.1) * (1 - sat(q) ** 2))
    }

    /* Герой: прыжок из лавы, лавопад вспыхивает за спиной. */
    if (after && since > REVEAL && !revealed) {
      revealed = true
      land2.fire(T), arrival.fire(T, v1.copy(SPOT).setY(SPOT.y + 0.6), 14, 0.7, c1.set('#ffd9a0'), 0.9)
      rig.trauma = 0.7, rig.kick(0, 1.4, 3, 0.7)
    }
    star.root.visible = since > CROSS
    const up = ramp(since, CROSS + 0.1, REVEAL - 0.15, E.out3)
    const turn = ramp(since, NAME + 0.55, NAME + 3.1, E.io), beat = ramp(since, NAME + 1.1, NAME + 1.5) * (1 - ramp(since, NAME + 2.5, NAME + 3.1))
    star.root.position.set(SPOT.x + mix(0, -1.6, ramp(since, NAME - 0.35, NAME + 0.4)), mix(SEA - 1, SPOT.y, up) + Math.sin(T * 1.8) * 0.07 + beat * 0.12, SPOT.z)
    star.root.rotation.y = mix(-2.6, 0.08, up) + turn * Math.PI * 2 + Math.sin((since - NAME - 3.1) * 0.9) * 0.22 * ramp(since, NAME + 3.1, NAME + 3.6)
    star.u.uFlap.value = since < REVEAL - 0.12 ? -0.85 : at(since, [[REVEAL - 0.12, -0.85], [REVEAL + 0.16, 0.95, E.back], [REVEAL + 0.6, 0.6]]) + Math.sin((since - REVEAL) * 3.2) * (0.14 + beat * 0.2) * ramp(since, REVEAL + 0.5, REVEAL + 1)
    star.u.uGain.value = 1.35
    star.u.uSheen.value = -0.4 + ((since - REVEAL - 0.2) % 3) * 2.8
    star.u.uThruC.value.set('#ff7a1e')
    star.u.uThru.value = show * (0.55 + 0.3 * Math.sin(T * 3.1))
    star.pose(at(since, [[CROSS, 1], [REVEAL, 0.7], [REVEAL + 0.35, 0.1]]), since > REVEAL ? 1 : 0)
    star.update(dt)
    surge.mesh.visible = since > REVEAL - 0.1 && since < REVEAL + 1.6
    surge.mesh.scale.x = surge.mesh.scale.z = Math.max(0.01, at(since, [[REVEAL - 0.1, 0.1], [REVEAL + 0.1, 5, E.out3], [REVEAL + 1.6, 0.1]]))
    surge.u.uT.value = T, surge.u.uC.value.set('#ff8a2e'), (surge.u.uK.value = 0.9 * (1 - ramp(since, REVEAL + 0.6, REVEAL + 1.6)))
    around.alpha = show

    snow.alpha = 0.85
    draw1.alpha = after ? 1 : heat * 0.9
    draw2.alpha = after ? 0 : 0.15 + heat * 0.8
    draw2.tint(tone, white)
    leak.alpha = after ? 0 : heat
    all.forEach((s) => s.update(T))
    rubble.forEach((r) => r.update(T))
    shocks.forEach((s) => s.update(T))
    arrival.update(T)

    camera(x, since, after)

    /* Плёнка. */
    film.sun.copy(inside ? v1.set(-6, 8, -74) : after ? CHEST : v1.set(0, 4, -4))
    film.rayTone.copy(tone).lerp(white, 0.25)
    look.rays = inside ? 0.5 + show * 0.12 : after ? 0.8 : 0.25 + heat * 0.65 + pop * 0.5
    look.bloom = inside ? 0.1 : 0.13 + pop * 0.08 + (after ? 0.05 : 0)
    look.streak = 0.07 + pop * 0.24 + (after ? 0.24 * Math.exp(-since * 2.4) : 0) + (revealed ? 0.25 * Math.exp(-(since - REVEAL) * 5) : 0)
    look.exposure = !after ? at(T, [[0, 0.2], [0.5, 1.05]]) - x * 0.08 : at(since, [[0, 0.4], [0.06, 0.8], [CROSS - 0.12, 1.05], [CROSS, 1.7], [CROSS + 0.3, 0.92], [REVEAL - 0.1, 0.72], [REVEAL + 0.06, 1.2], [REVEAL + 0.5, 0.96]])
    // Только на переходе между мирами: под вспышкой меняется сцена.
    look.flash = after ? 0.8 * at(since, [[CROSS - 0.11, 0], [CROSS - 0.01, 1, E.in2], [CROSS + 0.16, 0, E.out2]]) : 0
    film.flashTone.set(since > CROSS - 0.2 && since < CROSS + 0.4 ? '#ffb46a' : '#fff0dc')
    look.ca = pop * 0.016 + x * 0.006 + (after ? at(since, [[0, 0.026], [0.2, 0.01], [CROSS, 0.06, E.in2], [CROSS + 0.4, 0.004], [CROSS + 1.1, 0]]) : 0)
    look.swirl = after ? at(since, [[0.1, 0], [CROSS - 0.02, 1.9, E.in2], [CROSS + 0.02, -1.7], [CROSS + 0.55, 0, E.out3]]) : x * x * 0.1
    look.vig = 0.62
    const soft = ramp(since, REVEAL + 0.4, REVEAL + 1.1)
    look.dof = [7.6, 18, soft * 0.013, mix(1, 0.78, soft)]
    look.con = 0.36
    look.sat = 1.08
    look.black = at(real, [[0, 1], [0.35, 0]])
    film.lift.set(inside ? '#2a0806' : '#0a1838').multiplyScalar(inside ? 0.35 : 0.42)

    /* Два мира одной камерой: сначала тот, что за дырой. */
    rig.apply(S.cam, T, dtReal)
    if (S.blind) return
    if (!inside) {
      rim.uRimC.value.set('#ff8a3a'), (rim.uRimK.value = 1.5), rim.uRimD.value.set(0, 0.4, -1)
      if (open > 0.001) gate.look(S.gl, hell, S.cam)
      rim.uRimC.value.set('#8fb4ff').lerp(c1.copy(spill.color), 0.35 + heat * 0.4), (rim.uRimK.value = 1.25 + pop * 1.4)
      rim.uRimD.value.set(-0.4, 0.5, -1)
      film.render(scene, S.cam, T)
    } else {
      rim.uRimC.value.set('#ffa04a'), (rim.uRimK.value = 1.9 + show * 0.9), rim.uRimD.value.set(0, 0.35, -1)
      film.render(hell, S.cam, T)
    }
    void c2, void v2
  }

  function camera(x: number, since: number, after: boolean) {
    // Из елового леса, низко над снегом, к руинам; крупно на сундук; назад, чтобы рама встала целиком.
    const p = v1.set(at(T, [[0, -4.6], [0.9, -2.8], [1.7, 1.15], [2.15, 1.05], [INTRO, 0.3]]), at(T, [[0, 1.3], [0.9, 1.6], [1.7, 3.2], [2.15, 3.3], [INTRO, 2.5]]), at(T, [[0, 19], [0.9, 12.6], [1.7, 5.1, E.out3], [2.15, 4.8], [INTRO, 11.2, E.io]]))
    const l = v2.set(at(T, [[0, -1], [1.7, 0]]), at(T, [[0, 4.6], [0.9, 4.2], [1.7, 3.2], [2.15, 3.2], [INTRO, 4.15]]), 0)
    rig.fov = at(T, [[0, 60], [0.9, 56], [1.7, 38], [2.15, 36], [INTRO, 47]])
    rig.roll = at(T, [[0, -0.16], [0.9, 0.09], [1.7, 0]])
    const idle = Math.max(0, T - INTRO)
    if (!rig.still) (p.x += Math.sin(idle * 0.55) * 0.8), (p.z -= Math.min(1.2, idle * 0.2))
    if (x > 0) {
      // Тянет к порталу: камера упирается, но ползёт.
      const b = ramp(x, 0, 0.6, E.io), f = ramp(x, 0.62, 1, E.in2)
      p.lerp(new Vector3(0.5, 2.7, mix(8.6, 7.2, f)), b)
      l.lerp(new Vector3(0, mix(3.7, 3.9, f), -2), b)
      rig.fov = mix(rig.fov, mix(54, 62, f), b)
      rig.roll = 0.06 * b + Math.sin(T * 2.3) * 0.03 * b
      rig.trauma = Math.max(rig.trauma, 0.22 + x * x * 0.4)
    }
    if (after) {
      if (since <= CROSS) {
        // Затягивает: сначала отбросило, потом рывок в самую дыру.
        const z = at(since, [[0, 7.2], [0.14, 8.4, E.out2], [CROSS, -1.5, E.in3]])
        p.set(mix(0.5, 0, ramp(since, 0.1, 0.5)), mix(2.7, 4, ramp(since, 0.05, 0.45)), z)
        l.set(0, 4, z - 8)
        rig.fov = at(since, [[0, 62], [0.14, 58], [CROSS, 108, E.in2]])
        rig.roll = at(since, [[0, 0.06], [0.14, -0.1], [CROSS, 1.2, E.in2]])
      } else {
        // По ту сторону: вылетели высоко, падаем к лаве и зависаем перед героем.
        const q = since - CROSS, e = ramp(q, 0.1, 1.2, E.io)
        p.set(mix(-7, 0.35, e), mix(17, SPOT.y - 0.45, e), mix(-5, SPOT.z + 6.1, e))
        if (!rig.still) (p.x += Math.sin(T * 0.25) * 0.3 * e), (p.z -= ramp(since, NAME + 0.6, NAME + 7) * 0.6)
        l.set(mix(0, 0.05, e), mix(-2, SPOT.y + 0.05, e), mix(-50, SPOT.z, e))
        rig.fov = at(q, [[0, 104], [0.5, 70, E.out2], [1.3, 42]])
        rig.roll = at(q, [[0, -0.9], [0.5, -0.12, E.out3], [1.2, 0]])
      }
    }
    rig.pos.copy(p)
    rig.look.copy(l)
  }

  const ready = Promise.all([Promise.race([star.load(PRIZE, 'WINGS'), new Promise((ok) => setTimeout(ok, 8000))]), voice.ready]).then(() => S.warm(hell))
  return {
    stage: S, hero: star, since: () => T - boomAt,
    focus: () => (T - boomAt > CROSS ? star.root.position : MID),
    step, hit, cues: voice.log, ready,
    asks: () => boomAt === Infinity && T >= askAt() && hits.length <= 3,
    named: () => sat((T - boomAt - NAME) / 0.22),
    resize: (w, hh, r) => S.resize(w, hh, r),
    restart: begin,
    time: () => real,
    over: () => T - boomAt > 5.5,
  }
}
const PRIZE = 'DOUBLE_DEMONIC_OVERLORD_WINGS'
