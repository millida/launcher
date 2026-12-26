import { Color, FogExp2, Vector3 } from 'three'
import { Coffer } from './coffer'
import { Ray } from './crystal'
import type { Show } from './end'
import { Golem } from './golem'
import { Isle } from './isle'
import { at, E, mix, ramp, sat } from './keys'
import { Sparks, type Spray } from './sparks'
import { Blaze, rim, Shock, Stage } from './stage'
import { Flake, Garland, TREE, village } from './village'
import { Voice } from './voice'
import { Star } from './wearer'
import { AuroraSky } from './worlds'

/**
 * Новый год. Ночная деревня в снегу, посреди площади снежный голем выше домов держит подарок. Каждый удар зажигает
 * гирлянду всё выше, третий — звезду на ели. Голем поднимает подарок над головой и сжимает: тот уходит ракетой, камера
 * за ним, и рвётся салютом-снежинкой. Из снежинки спускается герой, внизу горит вся деревня.
 */
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const INTRO = 2.7
/** От третьего удара до залпа. */
const LAST = 2.3
const REVEAL = 1.55
const NAME = 2.45
const HAND = V(0, 3.5, 1.35)
const APEX = V(0, 25, -2)
/** Герой зависает над площадью: внизу крыши, слева ель, над головой салют. */
const SPOT = V(0, 15.6, 0)
const TONE = { base: '#5a9cff', hit: ['#ff4a4a', '#ffc23a', '#7fe0ff'], gold: '#ffd27a' }

export function newyearShow(canvas: HTMLCanvasElement): Show {
  const S = new Stage(canvas)
  const { scene, rig, film, key: moon, fill, lamps } = S
  const look = film.look
  const sky = new AuroraSky()
  scene.add(sky.mesh)
  const town = village()
  const land = new Isle(town.blocks, town.caps)
  scene.add(land.mesh)
  const garland = new Garland(town.bulbs)
  scene.add(garland.mesh)
  const golem = new Golem(0.1)
  golem.root.position.set(0, 0.5, -2.6)
  scene.add(golem.root)
  const coffer = new Coffer('newyear')
  scene.add(coffer.root)
  const starTop = new Blaze(3.2), glow = new Blaze(5.5), burst = new Blaze(20), fuse = new Blaze(3)
  starTop.mesh.position.set(TREE.x, TREE.h + 1.5, TREE.z)
  burst.mesh.position.copy(APEX)
  scene.add(starTop.mesh, glow.mesh, burst.mesh, fuse.mesh)
  const trail = new Ray(0.55)
  scene.add(trail.mesh)
  const flake = new Flake(12, 3), flake2 = new Flake(6, 5)
  // Салют золотой: на нём видна ледяная вещь.
  flake.u.uA.value.set('#fff0c0'), flake.u.uB.value.set('#ffb03a'), flake.u.uC.value.set('#ff5a3a')
  flake2.u.uA.value.set('#ffffff'), flake2.u.uB.value.set('#ffd27a'), flake2.u.uC.value.set('#ffb03a')
  flake.mesh.position.set(0, 18.8, -17), flake2.mesh.position.set(0, 18.8, -14)
  flake2.mesh.rotation.z = Math.PI / 6
  scene.add(flake.mesh, flake2.mesh)
  const star = new Star(3.0)
  star.root.visible = false
  scene.add(star.root)
  S.reflect(sky.mesh, [{ at: V(6, 7, 9), color: '#ffdca8', k: 18, size: 2.6 }, { at: V(-9, 5, 7), color: '#7ab8ff', k: 12, size: 2.6 }, { at: V(0, 8, -13), color: '#a8d8ff', k: 16, size: 4.5 }, { at: V(2, -4, 8), color: '#ff9a4a', k: 7, size: 4 }])
  moon.position.set(-11, 17, 13)
  moon.color.set('#a8c8ff')
  const c = moon.shadow.camera
  c.left = c.bottom = -20
  c.right = c.top = 20
  c.updateProjectionMatrix()
  const square = lamps[0]!, front = lamps[1]!, treeLamp = lamps[2]!, sky1 = lamps[3]!

  const all: Sparks[] = []
  let seed = 101
  const spray = (s: Spray) => {
    const x = new Sparks(s, seed++)
    all.push(x)
    scene.add(x.mesh)
    return x
  }
  const snow = spray({ shape: 'ember', n: 1500, at: V(0, 13, 2), box: [46, 34, 40], speed: [0.7, 2], dir: V(0.35, -1, 0.1), cone: 0.3, life: [6, 11], size: [0.018, 0.06], from: '#ffffff', to: '#cfe2ff', heat: 0.95, curl: 1.6, loop: true, alpha: 0.75 })
  const smoke = town.pipes.map((p) => spray({ shape: 'smoke', n: 16, at: p, box: [0.4, 0.2, 0.4], speed: [0.7, 1.5], dir: V(0.25, 1, 0), cone: 0.12, life: [3, 6], size: [0.35, 0.95], from: '#8fa4c8', to: '#33456e', loop: true, alpha: 0.4 }))
  const mist = spray({ shape: 'smoke', n: 34, at: V(0, 1.1, 0), box: [44, 1.6, 34], speed: [0.1, 0.5], flat: 0, life: [9, 16], size: [2.4, 6], from: '#4a6aa8', to: '#16244a', loop: true, alpha: 0.18 })
  const hitFx = [0, 1, 2].map(() => ({
    sparks: spray({ shape: 'spark', n: 560, at: HAND.clone(), speed: [4, 20], dir: V(0, 0.4, 1), cone: 0.9, life: [0.3, 1.1], size: [0.018, 0.055], from: '#ffffff', to: '#ffb43a', heat: 12, cool: 2, drag: 3, gravity: 7, stretch: 2.2 }),
    powder: spray({ shape: 'smoke', n: 20, at: HAND.clone(), box: [1.8, 1.6, 0.6], speed: [2, 8], life: [0.25, 0.6], size: [0.22, 0.55], from: '#ffffff', to: '#cfe0ff', drag: 2.4, curl: 1.4 }),
    bits: spray({ shape: 'pixel', n: 260, at: HAND.clone(), speed: [2, 11], dir: V(0, 0.5, 1), cone: 0.9, life: [0.6, 1.7], size: [0.03, 0.1], from: '#ffffff', to: '#a8c4ee', heat: 1, drag: 1.4, gravity: 9 }),
    shock: new Shock(),
  }))
  // Подарок стартует: пламя вниз, пар по площади.
  const jet = spray({ shape: 'ember', n: 520, at: V(0, 0, 0), speed: [5, 15], dir: V(0, -1, 0), cone: 0.16, life: [0.18, 0.6], size: [0.05, 0.2], from: '#fff6d0', to: '#ff5a1a', heat: 9, cool: 2, curl: 1.2, loop: true })
  const steam = spray({ shape: 'smoke', n: 40, at: V(0, 6.2, 0.4), speed: [6, 15], flat: 0.15, life: [0.35, 0.9], over: 0.25, size: [0.5, 1.4], from: '#ffd9a8', to: '#5a6a94', drag: 1.8, curl: 1.4 })
  // Салют: ядро, четыре шара вразнобой, золотой дождь.
  const boom = {
    core: spray({ shape: 'spark', n: 1100, at: APEX.clone(), speed: [18, 58], life: [0.4, 1.6], size: [0.03, 0.09], from: '#ffd98a', to: '#ff7a1a', heat: 7, cool: 2, drag: 2.4, gravity: 3, stretch: 2.4 }),
    wrap: spray({ shape: 'pixel', n: 420, at: APEX.clone(), speed: [3, 22], life: [0.9, 2.4], size: [0.06, 0.18], from: '#ff4a4a', to: '#ffffff', heat: 1.4, drag: 1.6, gravity: 3, curl: 1.6 }),
    puff: spray({ shape: 'smoke', n: 60, at: APEX.clone(), speed: [3, 13], life: [0.5, 1.3], size: [1.2, 3], from: '#ffcf9a', to: '#3a4a80', drag: 2.3, curl: 2 }),
    wave: new Shock(), wave2: new Shock(),
  }
  const shells = ([[-15, 21, -20, 0.22, '#ff4a5a', '#ffd0a0'], [16, 23, -22, 0.42, '#4affa0', '#eaffb0'], [-12, 28, -28, 0.7, '#5ab8ff', '#ffffff'], [14, 29, -26, 0.95, '#ff6ad8', '#ffe0ff'], [-20, 22, -32, 1.7, '#ffc23a', '#fff0b0'], [20, 21, -32, 2.2, '#ff5a4a', '#ffd9a0'], [9, 27, -36, 2.8, '#7fe0ff', '#ffffff']] as const).map(([x, y, z, t, a, b]) => ({ t, x: spray({ shape: 'spark', n: 420, at: V(x, y, z), speed: [9, 13], life: [1.0, 2.1], size: [0.06, 0.13], from: b, to: a, heat: 9, cool: 1.6, drag: 1.5, gravity: 2.4, stretch: 1.5 }) }))
  const rain = spray({ shape: 'ember', n: 620, at: V(0, 19, -7), box: [26, 18, 16], speed: [0.8, 2.6], dir: V(0, -1, 0), cone: 0.2, life: [1.6, 4], size: [0.03, 0.09], from: '#fff0c0', to: '#ff9a2a', heat: 5, cool: 1.4, curl: 1.2, loop: true })
  const shocks = [...hitFx.map((b) => b.shock), boom.wave, boom.wave2]
  for (const s of shocks) film.warpScene.add(s.warp), scene.add(s.rim)

  let real = 0, T = 0, hold = 0, boomAt = Infinity, started = false, popped = 0
  let hits: number[] = []
  const tone = new Color(TONE.base), want = new Color(TONE.base), white = new Color(1, 1, 1), c1 = new Color()
  const v1 = V(0, 0, 0), v2 = V(0, 0, 0), gift = V(0, 0, 0)
  const voice = new Voice(['ny-night', 'ny-bells', 'ny-hit-1', 'ny-hit-2', 'ny-hit-3', 'ny-golem', 'ny-fuse', 'ny-boom', 'ny-salute', 'ny-land', 'chord-legendary', 'sigh'])
  const said = new Set<string>()
  const say = (on: boolean, f: string, gain = 1, more: { rate?: number; from?: number; pan?: number; loop?: boolean } = {}, id = f) => {
    if (on && !said.has(id)) said.add(id), voice.play(real, f, gain, more)
  }
  const askAt = () => (hits.length < 3 ? (hits.length ? hits[hits.length - 1]! + 0.5 : INTRO) : hits.length === 3 ? hits[2]! + LAST * 0.62 : Infinity)
  function hit(): boolean {
    if (T < askAt() || hits.length > 3) return false
    hits.push(T)
    if (hits.length <= 3) {
      const i = hits.length - 1, b = hitFx[i]!
      popped = i + 1
      want.set(TONE.hit[i]!)
      c1.copy(want).lerp(white, 0.35)
      b.sparks.tint(white, want)
      for (const s of [b.sparks, b.powder, b.bits]) s.fire(T, gift)
      b.shock.fire(T, gift, 12 + i * 3, 0.65, c1, 0.95)
      hold = 0.045 + i * 0.012
      rig.trauma = Math.min(1, rig.trauma + 0.6 + i * 0.1)
      rig.kick((i % 2 ? 1 : -1) * 1.5, 0.9, 4.4 + i, (i % 2 ? -1 : 1) * 1)
    }
    return true
  }
  function begin() {
    T = real = hold = popped = 0
    hits = []
    boomAt = Infinity
    tone.set(TONE.base), want.set(TONE.base)
    all.forEach((s) => s.stop())
    for (const s of [snow, mist, ...smoke]) s.fire(-9)
    flake.fire(1e9), flake2.fire(1e9)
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
    if (since >= 0) rate = at(since, [[0, 1], [0.16, 1], [0.26, 0.26], [0.36, 0.26], [0.56, 1, E.in2]])
    if (x > LAST * 0.8 && since < 0 && star.stall(dtReal)) rate = 0.05
    if (hold > 0) (hold -= dtReal), (rate = 0)
    const dt = dtReal * rate
    T += dt
    if (hits.length >= 3 && boomAt === Infinity && T >= hits[2]! + LAST) blow()
    speak(T - boomAt)
    draw(dt, dtReal)
  }
  function blow() {
    boomAt = T
    hold = 0.025
    want.set(TONE.gold), tone.copy(want)
    const go = T + 0.001
    for (const s of [boom.core, boom.wrap, boom.puff]) s.fire(go)
    boom.puff.lit(want, 1.6)
    boom.wave.fire(go, APEX, 44, 1, c1.set('#ffb450'), 1.1)
    boom.wave2.fire(go + 0.08, APEX, 22, 0.7, c1.set('#ffd9a0'), 0.7)
    flake.fire(go + 0.06), flake2.fire(go + 0.16)
    for (const s of shells) s.x.fire(go + s.t)
    rig.trauma = 0.9
    voice.play(real, 'ny-boom', 1)
  }
  function speak(since: number) {
    say(T >= 0, 'ny-night', 0.5, { loop: true })
    say(T > 0.35, 'ny-bells', 0.55)
    for (let i = 0; i < 3; i++) say(hits[i] !== undefined, 'ny-hit-' + (i + 1), 0.9 + i * 0.04)
    if (hits.length >= 3) {
      const x = T - hits[2]!
      say(x > 0.3, 'ny-golem', 0.8)
      say(x > LAST * 0.34, 'ny-fuse', 0.85)
      if (x > LAST - 0.08 && boomAt === Infinity && !said.has('hush')) said.add('hush'), voice.quiet(real, 60)
    }
    say(since > 0.24, 'ny-salute', 0.75)
    say(since > REVEAL - 0.1, 'ny-land', 0.8)
    say(since > REVEAL - 0.34, 'chord-legendary', 0.95)
    say(since > REVEAL + 0.2, 'sigh', 0.45)
    say(since > 1.4, 'ny-night', 0.35, { loop: true }, 'night2')
  }

  function draw(dt: number, dtReal: number) {
    const n = hits.length
    const h = (i: number) => (hits[i] === undefined ? -1 : T - hits[i]!)
    const since = T - boomAt, after = since >= 0
    const x = n >= 3 && !after ? sat(h(2) / LAST) : 0
    let pop = 0
    for (let i = 0; i < 3; i++) if (h(i) >= 0) pop = Math.max(pop, Math.exp(-h(i) * 7))
    tone.lerp(want, 1 - Math.exp(-dtReal * 5))
    const show = ramp(since, REVEAL, REVEAL + 0.25), calm = ramp(since, 0.6, 1.5)
    // Подъём: голем вскинул, сжал, подарок пошёл.
    const raise = ramp(x, 0.04, 0.24, E.io), squeeze = ramp(x, 0.24, 0.36) * (1 - ramp(x, 0.4, 0.46)), fly = ramp(x, 0.4, 1, E.in2)
    const lit = after ? 3 : (popped >= 1 ? ramp(h(0), 0, 0.7, E.out2) : 0) + (popped >= 2 ? ramp(h(1), 0, 0.7, E.out2) : 0) + (popped >= 3 ? ramp(h(2), 0, 0.6, E.out2) : 0)

    /* Небо и свет: деревня светлеет с каждым ударом, залп освещает её сверху. */
    sky.u.uT.value = T
    sky.u.uK.value = 0.95 + pop * 0.5 + (after ? 0.25 * Math.exp(-since * 2) : 0)
    sky.u.uA.value.set('#25f0b0').lerp(c1.copy(tone), popped ? 0.4 : 0)
    sky.u.uB.value.set('#5a7dff')
    let sal = 0
    if (after) for (const s of shells) if (since > s.t) sal = Math.max(sal, Math.exp(-(since - s.t) * 3.2))
    ;(scene.fog as FogExp2).color.set('#0e1c3c').lerp(c1.set('#2a2440'), lit / 6)
    ;(scene.fog as FogExp2).density = after ? 0.008 : 0.013
    moon.intensity = 2.3
    fill.color.set('#6d9aff').lerp(c1.set('#ffd9b0'), after ? 0.35 : lit * 0.05)
    fill.groundColor.set('#33467a')
    fill.intensity = after ? 0.55 + show * 0.55 + sal * 0.4 : 0.55 + lit * 0.08
    square.color.set('#ffb765')
    square.position.set(3.4, 5, 5.5)
    square.distance = 40
    square.intensity = after ? 30 + 90 * Math.exp(-since * 1.6) : 20 + lit * 20 + pop * 46 + squeeze * 40 + (x > 0.38 ? (1 - fly) * 90 : 0)
    treeLamp.color.copy(tone).lerp(c1.set('#ffd080'), 0.35)
    treeLamp.position.set(TREE.x + 4.5, 4 + lit * 4.5, TREE.z + 6)
    treeLamp.distance = 34
    treeLamp.intensity = lit * 26 + pop * 40
    front.color.set(after ? '#fff2dc' : '#ffe2c0')
    if (after) front.position.set(SPOT.x + 4.8, SPOT.y + 2.6, SPOT.z + 5.8)
    else front.position.set(-3.4, 4.4, 8)
    front.intensity = after ? 125 * show : 26
    sky1.color.copy(c1.set('#ffd9a0'))
    sky1.distance = 90
    sky1.position.copy(after ? v1.copy(APEX).setZ(-6) : gift)
    sky1.intensity = after ? 700 * Math.exp(-since * 2.4) + sal * 260 + 60 : squeeze * 60 + (x > 0.4 ? 160 : 0)
    rim.uRimC.value.set('#9ac4ff').lerp(c1.copy(tone), popped ? 0.45 : 0.1)
    rim.uRimK.value = 1.2 + pop * 1.1 + (after ? 1.4 * show + sal : 0)
    rim.uRimD.value.set(after ? 0 : -0.35, 0.45, -1)
    land.mat.emissiveIntensity = 1.7 + lit * 0.35 + pop
    garland.u.uT.value = T
    garland.u.uLit.value = lit
    garland.u.uK.value = 1 + pop * 0.7
    const topLit = popped >= 3 ? ramp(h(2), 0.35, 0.6, E.out3) : 0
    starTop.u.uT.value = T
    starTop.u.uC.value.set('#ffd060')
    starTop.u.uK.value = (after ? 1 : topLit) * (0.55 + Math.sin(T * 3) * 0.06) + (topLit > 0 && !after ? Math.exp(-h(2) * 3) * 1.6 : 0)

    /* Голем и подарок. */
    const glee = after ? 0 : pop * 0.6 + raise * 0.4 * (1 - fly)
    golem.update(T, glee, after ? 1 : raise, squeeze, 1.7 + pop * 2.4 + squeeze * 2 + Math.sin(T * 11) * 0.12)
    const hold_ = v2.set(0, mix(HAND.y, 12.6, raise), mix(HAND.z, -0.9, raise))
    gift.copy(hold_)
    if (x > 0.4) gift.lerp(APEX, fly)
    gift.y += Math.sin(T * 1.7) * 0.05 * (1 - raise)
    const lh = n ? h(Math.min(3, n) - 1) : -1, jolt = lh >= 0 ? Math.exp(-lh * 5) * Math.sin(lh * 32) : 0
    const strain = at(T, [[1.5, 0], [2.1, 0.35], [2.6, 0.08]]) + pop * 0.5 + squeeze + x * 0.4
    coffer.root.visible = !after
    const size = (2.35 / 16) * (1 - squeeze * 0.14)
    coffer.root.scale.set(size * (1 - squeeze * 0.12), size * (1 + squeeze * 0.2), size)
    coffer.root.position.set(gift.x + jolt * 0.12, gift.y - 1.15, gift.z - pop * 0.3)
    coffer.root.rotation.set(-pop * 0.2, -0.18 + Math.sin(T * 0.9) * 0.05 + fly * 9, jolt * 0.1 + Math.sin(T * 21) * 0.05 * strain)
    coffer.pose(Math.max(0, Math.sin(T * 15)) * 0.09 * (0.15 + strain), strain * 0.6, T)
    coffer.cracks.k = [0, 0.2, 0.36, 0.5][Math.min(3, popped)]! + x * 0.3
    coffer.cracks.glow = 1.8 + pop * 6 + x * 4 + Math.sin(T * 10) * 0.5
    coffer.cracks.tone.set('#ffc45a').lerp(c1.copy(tone), 0.3)
    glow.mesh.visible = !after
    glow.mesh.position.copy(gift).setZ(gift.z - 0.5)
    glow.u.uT.value = T, glow.u.uC.value.set('#ffb545'), (glow.u.uK.value = 0.07 + pop * 0.5 + squeeze * 0.7 + (x > 0.4 ? 0.7 : 0))
    const going = x > 0.38
    fuse.mesh.visible = going
    fuse.mesh.position.copy(gift).setY(gift.y - 1.2)
    fuse.u.uT.value = T * 2, fuse.u.uC.value.set('#ff8a2a'), (fuse.u.uK.value = 1.3)
    if (going) jet.fire(T - 3, v1.copy(gift).setY(gift.y - 1.1))
    else jet.stop()
    if (going && !said.has('steam')) said.add('steam'), steam.fire(T, v1.set(0, 10.6, -0.6)), (rig.trauma = 0.7)
    trail.mesh.visible = (x > 0.42 || (after && since < 0.9))
    if (trail.mesh.visible) trail.span(v1.set(0, 10.8, -0.6), after ? APEX : v2.copy(gift).setY(gift.y - 1.4))
    trail.u.uT.value = T * 0.4, trail.u.uC.value.set('#ffb060'), (trail.u.uK.value = after ? 0.7 * (1 - since / 0.9) : 0.7)
    burst.mesh.visible = after && since < 1.6
    burst.u.uT.value = T * 2, burst.u.uC.value.set('#ff8a1e'), (burst.u.uK.value = after ? 0.2 * Math.exp(-since * 6) : 0)
    flake.u.uFall.value = flake2.u.uFall.value = 0.12
    flake.u.uK.value = after ? mix(1.2, 0.5, calm) + show * 0.12 + Math.sin(T * 2.2) * 0.04 : 0
    flake2.u.uK.value = after ? mix(1.1, 0.4, calm) : 0
    flake.mesh.rotation.z = after ? since * 0.02 : 0
    // Снежинка держится за спиной героя, куда бы он ни сдвинулся.
    flake.mesh.position.x = flake2.mesh.position.x = star.root.position.x * 3.4

    /* Герой спускается из снежинки. */
    star.root.visible = since > 0.55
    const down = ramp(since, 0.55, REVEAL - 0.05, E.out3)
    const turn = ramp(since, NAME + 0.55, NAME + 3.1, E.io), beat = ramp(since, NAME + 1.1, NAME + 1.5) * (1 - ramp(since, NAME + 2.5, NAME + 3.1))
    star.root.position.set(SPOT.x + mix(0, -1.55, ramp(since, NAME - 0.35, NAME + 0.4)), mix(SPOT.y + 9, SPOT.y, down) + Math.sin(T * 1.8) * 0.07 + beat * 0.12, mix(-9, SPOT.z, down))
    star.root.rotation.y = mix(0.9, 0.08, down) + turn * Math.PI * 2 + Math.sin((since - NAME - 3.1) * 0.9) * 0.22 * ramp(since, NAME + 3.1, NAME + 3.6)
    star.u.uFlap.value = since < REVEAL - 0.12 ? -0.8 : at(since, [[REVEAL - 0.12, -0.8], [REVEAL + 0.16, 0.6, E.back], [REVEAL + 0.6, 0.08]]) + Math.sin((since - REVEAL) * 3.2) * (0.22 + beat * 0.18) * ramp(since, REVEAL + 0.5, REVEAL + 1)
    star.u.uGain.value = 1.3
    star.u.uSheen.value = -0.4 + ((since - REVEAL - 0.2) % 3) * 2.8
    star.u.uThruC.value.set('#8fdcff')
    star.u.uThru.value = show * (0.6 + 0.2 * Math.sin(T * 3))
    star.pose(at(since, [[0.55, 1], [REVEAL, 0.7], [REVEAL + 0.35, 0.1]]), since > REVEAL ? 1 : 0)
    star.update(dt)
    if (after) rain.fire(boomAt - 3)
    rain.alpha = ramp(since, 0.4, 1.4)
    all.forEach((s) => s.update(T))
    shocks.forEach((s) => s.update(T))
    flake.update(T), flake2.update(T)

    camera(x, since, after)

    film.sun.copy(after ? v1.set(0, 18, -17) : v1.set(-52, 50, -100))
    film.rayTone.copy(tone).lerp(white, 0.3)
    look.rays = after ? mix(1.1, 0.35, calm) : 0.25 + pop * 0.45 + squeeze * 0.4
    look.bloom = 0.13 + pop * 0.07 + (after ? 0.05 * Math.exp(-since * 2) : 0)
    look.streak = 0.07 + pop * 0.2 + topLit * 0.05 + (after ? 0.24 * Math.exp(-since * 2) + sal * 0.05 : 0)
    look.exposure = after ? at(since, [[0, 0.85], [0.06, 0.95], [REVEAL - 0.1, 0.8], [REVEAL + 0.08, 1.12], [REVEAL + 0.5, 1]]) : at(T, [[0, 0.2], [0.5, 1.05]])
    look.flash = 0
    film.flashTone.set('#fff0d0')
    look.ca = pop * 0.014 + (after ? 0.022 * Math.exp(-since * 2.4) : fly * 0.006)
    look.vig = 0.6
    look.con = 0.34
    look.sat = 1.1
    look.black = at(real, [[0, 1], [0.35, 0]])
    film.lift.set('#0a1a40').multiplyScalar(0.4)
    S.draw(T, dtReal)
  }

  function camera(x: number, since: number, after: boolean) {
    // Над крышами сквозь дым труб, к площади; крупно подарок в варежках; назад — голем во весь рост.
    const p = v1.set(at(T, [[0, 17], [0.95, 7.5], [1.75, 0.95], [2.2, 0.85], [INTRO, 0.4]]), at(T, [[0, 15], [0.95, 6.6], [1.75, 3.5], [2.2, 3.55], [INTRO, 2.5]]), at(T, [[0, 27], [0.95, 16], [1.75, 6.1, E.out3], [2.2, 5.8], [INTRO, 12.6, E.io]]))
    const l = v2.set(at(T, [[0, -4], [1.6, 0]]), at(T, [[0, 5.5], [1.0, 5], [1.75, 3.2], [2.2, 3.2], [INTRO, 5.2]]), at(T, [[0, -4], [1.75, 1], [INTRO, -2]]))
    rig.fov = at(T, [[0, 60], [0.95, 55], [1.75, 38], [2.2, 36], [INTRO, 48]])
    rig.roll = at(T, [[0, 0.16], [0.95, -0.08], [1.75, 0]])
    const idle = Math.max(0, T - INTRO)
    if (!rig.still) (p.x += Math.sin(idle * 0.55) * 0.7), (p.z -= Math.min(1.2, idle * 0.2))
    if (x > 0) {
      // Смотрим снизу, как голем поднимает подарок; ушёл в небо — летим следом.
      const b = ramp(x, 0.02, 0.3, E.io)
      p.lerp(new Vector3(1.9, 1.6, 12.2), b)
      l.lerp(new Vector3(0, mix(7.6, 8.6, ramp(x, 0.2, 0.4)), -1.4), b)
      const f = ramp(x, 0.46, 1, E.io)
      p.lerp(new Vector3(2.6, 19.5, 14), f)
      l.lerp(gift, ramp(x, 0.4, 0.62))
      rig.fov = mix(mix(rig.fov, 56, b), 60, f)
      rig.roll = 0.05 * b - 0.1 * Math.sin(f * Math.PI)
      rig.trauma = Math.max(rig.trauma, ramp(x, 0.24, 0.4) * 0.45)
    }
    if (after) {
      const b = E.out5(sat(since / 1.1)), e = ramp(since, 0.55, 1.45, E.io)
      p.set(mix(2.6, -2.4, b), mix(19.5, 20.5, b), mix(14, 23, b)).lerp(new Vector3(0.35 + (rig.still ? 0 : Math.sin(T * 0.25) * 0.3), SPOT.y - 0.25, SPOT.z + mix(5.6, 6.2, ramp(since, NAME - 0.4, NAME + 0.6)) - (rig.still ? 0 : ramp(since, 3.6, 9) * 0.5)), e)
      l.set(0, mix(25, 23, b), -4).lerp(new Vector3(0.05, SPOT.y + 0.05, 0), e)
      rig.fov = mix(at(since, [[0, 64], [0.7, 56]]), 42, e)
      rig.roll = at(since, [[0, 0], [0.4, 0.18, E.out3], [1.4, 0]])
    }
    rig.pos.copy(p)
    rig.look.copy(l)
  }

  const ready = Promise.all([Promise.race([star.load('NY26_SNOWFLAKE_WINGS', 'WINGS'), new Promise((ok) => setTimeout(ok, 8000))]), voice.ready]).then(() => S.warm())
  return {
    stage: S, hero: star, since: () => T - boomAt,
    focus: () => (T - boomAt > 0.6 ? star.root.position : gift),
    step, hit, cues: voice.log, ready,
    asks: () => boomAt === Infinity && T >= askAt() && hits.length <= 3,
    named: () => sat((T - boomAt - NAME) / 0.22),
    resize: (w, hh, r) => S.resize(w, hh, r),
    restart: begin,
    time: () => real,
    over: () => T - boomAt > 5.5,
  }
}
