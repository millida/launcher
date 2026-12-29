import { Color, FogExp2, Vector3 } from 'three'
import { Cloth } from './cloth'
import { Coffer } from './coffer'
import type { Show } from './end'
import { Flames } from './flame'
import { DRAPES, drapeSkin, Glass, Guard, hall, laneSkin, roseSkin, Shafts, Shroud, STEP, THRONE } from './hall'
import { Isle } from './isle'
import { PAL } from './paint'
import { at, E, mix, ramp, sat } from './keys'
import { EndSky } from './sky'
import { Sparks, type Spray } from './sparks'
import { Blaze, rim, Shock, Stage } from './stage'
import { Voice } from './voice'
import { Star } from './wearer'

/**
 * Плащи. Тёмный тронный зал, сундук на ковре, за ним — занавес. Удар — порыв ветра из сундука срывает полотно: зал всё
 * глубже и светлее, пустые доспехи поднимают головы. За третьим — трон и пылающее окно. Ветер поворачивает назад, свечи
 * гаснут волной, тишина — и из сундука вырывается великий плащ, накрывает камеру целиком. Рывок — на ступенях трона
 * стоит герой: плащ за спиной виден до самого конца, а он смотрит на нас через плечо.
 */
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const INTRO = 2.75
const LAST = 2.7
/** Полотно накрыло кадр — под ним меняем место — и сдёрнуто. */
const COVER = 0.36
const PULL = 0.78
const REVEAL = 0.98
const NAME = 3.4
const SIZE = 2.6 / 16
const CRATE = V(0, 1.5, 3)
const HEART = V(0, 2.75, 3)
const SPOT = V(0, STEP + 1.52, THRONE + 3.2)
const W = (Math.PI * 2) / 2.2
const TONE = { base: '#ffcf7a', hit: ['#8fb8ff', '#ffc45a', '#ff8a4a'], last: '#ffe0a0' }
/** Занавес уходит от сундука вглубь и в стороны. */
const MOON = V(-0.86, -0.5, -0.1).normalize()

export function capesShow(canvas: HTMLCanvasElement): Show {
  const S = new Stage(canvas)
  const { scene, rig, film, key: moon, fill, lamps } = S
  const look = film.look
  const plan = hall()
  const land = new Isle(plan.blocks)
  scene.add(land.mesh)
  const stand = new Isle(new Map([['0,1,3', 'gild'], ['1,1,3', 'trim'], ['-1,1,3', 'trim'], ['0,1,4', 'gild'], ['0,1,2', 'gild'], ['1,1,4', 'trim'], ['-1,1,4', 'trim'], ['1,1,2', 'trim'], ['-1,1,2', 'trim']]))
  scene.add(stand.mesh)
  const rose = new Glass(10.4, 10.4, 9, roseSkin)
  rose.mesh.position.set(0, 10.5, -35.4)
  scene.add(rose.mesh)
  const lanes = plan.panes.map((p) => {
    const g = new Glass(3, 9, 8, laneSkin)
    g.mesh.position.copy(p.at), (g.mesh.rotation.y = -p.side * Math.PI * 0.5)
    scene.add(g.mesh)
    return { g, z: p.at.z, side: p.side }
  })
  const shafts = new Shafts(plan.panes.filter((p) => p.side > 0).map((p) => V(9.4, 0, p.at.z)), MOON)
  scene.add(shafts.mesh)
  const candles = new Flames(plan.candles.flatMap((c) => [{ p: c, s: 0.62 }, { p: V(c.x - Math.sign(c.x) * 0.34, c.y - 0.12, c.z + 0.2), s: 0.46 }, { p: V(c.x + Math.sign(c.x) * 0.3, c.y - 0.1, c.z + 0.26), s: 0.42 }]))
  scene.add(candles.mesh)
  const drapes = DRAPES.map((z, i) =>
    [-1, 1].map((s) => {
      const c = new Cloth(6.3, 13.4, 8, drapeSkin(i * 3 + s, s > 0, [PAL.velvet, PAL.indigo, PAL.amber][i]), undefined, i * 2 + (s > 0 ? 1 : 0))
      c.mesh.position.set(s * 3.02, 14, z)
      c.u.uFly.value.set(s * 4.5, -12, -6)
      scene.add(c.mesh)
      return c
    }),
  )
  // Стражи: двое у сундука, дальше парами до трона.
  const posts = [V(5, 0.5, 4.4), V(4.1, 0.5, -8.5), V(4.1, 0.5, -11.5), V(4.1, 0.5, -16), V(4.1, 0.5, -19), V(4.4, 0.5, -23.4), V(5.2, STEP, THRONE + 0.6)]
  const guards = posts.flatMap((p, i) =>
    [-1, 1].map((s) => {
      const g = new Guard(0.115, i * 2 + (s > 0 ? 1 : 0))
      g.root.position.set(p.x * s, p.y, p.z)
      g.root.rotation.y = -s * (i === 6 ? 0.2 : 0.75)
      scene.add(g.root)
      return { g, z: p.z, s, tier: i === 0 ? 0 : i < 3 ? 1 : i < 5 ? 2 : 3 }
    }),
  )
  const coffer = new Coffer('capes')
  scene.add(coffer.root)
  const shroud = new Shroud()
  scene.add(shroud.mesh)
  const glow = new Blaze(5), blaze = new Blaze(12), sunburst = new Blaze(9)
  glow.mesh.position.copy(HEART), blaze.mesh.position.copy(HEART), sunburst.mesh.position.set(0, 10.5, -35)
  scene.add(glow.mesh, blaze.mesh, sunburst.mesh)
  const star = new Star(3.0)
  star.root.visible = false
  scene.add(star.root)
  const dusk = new EndSky()
  dusk.u.uDim.value = 0.25
  scene.add(dusk.mesh)
  S.reflect(dusk.mesh, [{ at: V(7, 7, 8), color: '#ffc078', k: 16, size: 2.6 }, { at: V(-9, 6, 4), color: '#7a9cff', k: 12, size: 3 }, { at: V(0, 9, -14), color: '#ff9a3a', k: 26, size: 4.5 }, { at: V(-6, 3, 8), color: '#c02a3a', k: 6, size: 2.5 }])
  dusk.mesh.visible = false
  moon.position.set(28, 19, 3)
  moon.color.set('#9dbcff')
  const mc = moon.shadow.camera
  mc.left = -24, mc.right = 24, mc.bottom = -16, mc.top = 16, mc.far = 90
  mc.updateProjectionMatrix()
  const front = lamps[0]!, mid = lamps[1]!, core = lamps[2]!, deep = lamps[3]!

  const all: Sparks[] = []
  let seed = 251
  const spray = (s: Spray) => {
    const x = new Sparks(s, seed++)
    all.push(x)
    scene.add(x.mesh)
    return x
  }
  const motes = spray({ shape: 'ember', n: 520, at: V(0, 5, -8), box: [17, 10, 44], speed: [0.05, 0.3], life: [4, 9], size: [0.01, 0.028], from: '#ffe6bc', to: '#c09a6a', heat: 1.7, curl: 1.6, loop: true })
  const haze = spray({ shape: 'smoke', n: 30, at: V(0, 1.4, -12), box: [16, 1.6, 40], speed: [0.1, 0.4], flat: 0, life: [9, 15], size: [2.2, 5], from: '#4a4a78', to: '#231a34', loop: true, alpha: 0.13 })
  const BACK = V(0, 0.16, -1)
  const hitFx = [0, 1, 2].map((i) => ({
    gust: spray({ shape: 'spark', n: 340, at: HEART.clone(), box: [2.4, 2, 1], speed: [14, 44], dir: BACK, cone: 0.16, life: [0.2, 0.6], size: [0.012, 0.034], from: '#ffffff', to: '#ffd9a0', heat: 3, cool: 0.6, drag: 1.1, stretch: 2.2 }),
    glint: spray({ shape: 'spark', n: 360, at: HEART.clone(), speed: [4, 20], dir: V(0, 0.5, 1), cone: 0.9, life: [0.2, 0.85], size: [0.016, 0.046], from: '#fff6d8', to: '#ffae3a', heat: 11, cool: 2, drag: 3, gravity: 6, stretch: 2.2 }),
    thread: spray({ shape: 'pixel', n: 260, at: V(0, 9, -5), box: [11, 8, 1], speed: [1, 8], dir: BACK, cone: 0.6, life: [0.8, 2.4], size: [0.03, 0.09], from: ['#d8303e', '#4a64d8', '#ffc04a'][i]!, to: ['#4a0a14', '#121a4a', '#7a4410'][i]!, heat: 1.2, drag: 1.5, gravity: 2.2, curl: 3 }),
    rings: spray({ shape: 'pixel', n: 60, at: V(0, 13, -5), box: [12, 0.3, 0.4], speed: [1, 5], life: [0.7, 1.6], size: [0.06, 0.12], from: '#ffe08a', to: '#b8781a', heat: 2.2, cool: 1, gravity: 12 }),
    shock: new Shock(),
  }))
  // Ветер назад: пыль, нитки и искры тянет в щель.
  const suck = spray({ shape: 'spark', n: 700, at: HEART.clone(), speed: [5, 17], life: [0.5, 1.1], size: [0.014, 0.04], from: '#7a5a3a', to: '#fff0c8', heat: 1.4, cool: 7, suck: true, swirl: 3.4, loop: true, stretch: 1.5 })
  const shreds = spray({ shape: 'pixel', n: 360, at: HEART.clone(), speed: [6, 18], life: [0.7, 1.4], size: [0.03, 0.1], from: '#c42a3a', to: '#ff9a6a', heat: 1.2, suck: true, swirl: 4.2, loop: true })
  const boom = {
    core: spray({ shape: 'spark', n: 1100, at: HEART.clone(), speed: [10, 46], life: [0.3, 1.1], size: [0.02, 0.06], from: '#fff4d8', to: '#ffa43a', heat: 12, cool: 2, drag: 2.4, gravity: 5, stretch: 2.4 }),
    wood: spray({ shape: 'pixel', n: 420, at: HEART.clone(), box: [2, 2, 2], speed: [5, 22], dir: V(0, 0.6, 0.2), cone: 0.95, life: [0.6, 1.6], size: [0.05, 0.18], from: '#d8344a', to: '#5a1020', heat: 1.2, drag: 1, gravity: 11 }),
    wave: new Shock(),
  }
  const petals = spray({ shape: 'pixel', n: 300, at: V(0, 9, THRONE + 3), box: [15, 11, 9], speed: [0.4, 1.5], dir: V(0.25, -1, 0.1), cone: 0.35, life: [3.5, 7], size: [0.035, 0.09], from: '#e8384a', to: '#8a1626', heat: 1.4, curl: 3.4, loop: true })
  const gold = spray({ shape: 'ember', n: 420, at: V(0, 6.4, THRONE + 0.5), box: [15, 10, 8], speed: [0.15, 0.9], dir: V(0, 1, 0), cone: 0.5, life: [2, 5], size: [0.018, 0.06], from: '#fff0c0', to: '#ff9a3a', heat: 5, cool: 1.8, curl: 2, loop: true })
  const burst = spray({ shape: 'spark', n: 520, at: SPOT.clone(), speed: [5, 22], life: [0.3, 1], size: [0.014, 0.04], from: '#fff4d0', to: '#ffb04a', heat: 9, cool: 2, drag: 2.6, gravity: 3, stretch: 2.2 })
  const shocks = [...hitFx.map((b) => b.shock), boom.wave]
  for (const s of shocks) film.warpScene.add(s.warp), scene.add(s.rim)

  let real = 0, T = 0, hold = 0, boomAt = Infinity, started = false, popped = 0, shown = false
  let hits: number[] = []
  const tone = new Color(TONE.base), want = new Color(TONE.base), white = new Color(1, 1, 1), c1 = new Color()
  const v1 = V(0, 0, 0), v2 = V(0, 0, 0), v3 = V(0, 0, 0)
  const voice = new Voice(['cap-hall', 'cap-wake', 'cap-hit-1', 'cap-hit-2', 'cap-hit-3', 'cap-suck', 'cap-boom', 'cap-throne', 'chord-mythic', 'sigh'])
  const said = new Set<string>()
  const say = (on: boolean, f: string, gain = 1, more: { rate?: number; from?: number; pan?: number; loop?: boolean } = {}, id = f) => {
    if (on && !said.has(id)) said.add(id), voice.play(real, f, gain, more)
  }
  const askAt = () => (hits.length < 3 ? (hits.length ? hits[hits.length - 1]! + 0.66 : INTRO) : hits.length === 3 ? hits[2]! + LAST * 0.7 : Infinity)
  function hit(): boolean {
    if (T < askAt() || hits.length > 3) return false
    hits.push(T)
    if (hits.length <= 3) {
      const i = hits.length - 1, b = hitFx[i]!
      popped = i + 1
      want.set(TONE.hit[i]!)
      b.glint.fire(T), b.gust.fire(T + 0.04)
      b.thread.fire(T + 0.3, v1.set(0, 9, DRAPES[i]! + 0.5)), b.rings.fire(T + 0.24, v1.set(0, 13.4, DRAPES[i]!))
      b.shock.fire(T, HEART, 10 + i * 2.5, 0.6, c1.copy(want).lerp(white, 0.45), 0.9)
      hold = 0.04 + i * 0.012
      rig.trauma = Math.min(1, rig.trauma + 0.46 + i * 0.12)
      rig.kick((i % 2 ? 1 : -1) * 1.1, 0.9, 3.4 + i, (i % 2 ? -1 : 1) * 0.8)
    }
    return true
  }
  function begin() {
    T = real = hold = popped = 0
    hits = []
    boomAt = Infinity
    shown = false
    tone.set(TONE.base), want.set(TONE.base)
    all.forEach((s) => s.stop())
    for (const s of [motes, haze]) s.fire(-9)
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
    if (since >= 0) rate = at(since, [[0, 1], [0.32, 1], [0.44, 0.62], [0.62, 0.62], [0.74, 1]])
    if (s > LAST * 0.8 && since < 0 && star.stall(dtReal)) rate = 0.05
    if (hold > 0) (hold -= dtReal), (rate = 0)
    const dt = dtReal * rate
    T += dt
    if (hits.length >= 3 && boomAt === Infinity && T >= hits[2]! + LAST) blow()
    speak(T - boomAt)
    draw(dt, dtReal)
  }
  function blow() {
    boomAt = T
    hold = 0.05
    want.set(TONE.last), tone.copy(want)
    const go = T + 0.001
    boom.core.fire(go), boom.wood.fire(go)
    boom.wave.fire(go, HEART, 26, 0.8, c1.set('#ffe0a8'), 1.1)
    rig.trauma = 1
    voice.play(real, 'cap-boom', 1)
  }
  function speak(since: number) {
    say(T >= 0, 'cap-hall', 0.5, { loop: true })
    say(T > 0.25, 'cap-wake', 0.75)
    for (let i = 0; i < 3; i++) say(hits[i] !== undefined, 'cap-hit-' + (i + 1), 0.92 + i * 0.03)
    if (hits.length >= 3) {
      const s = T - hits[2]!
      say(s > 1.0, 'cap-suck', 0.9)
      if (s > LAST - 0.1 && boomAt === Infinity && !said.has('hush')) said.add('hush'), voice.quiet(real, 60)
    }
    say(since > PULL - 0.06, 'cap-throne', 0.95)
    say(since > REVEAL - 0.02, 'chord-mythic', 0.85)
    say(since > REVEAL + 0.7, 'sigh', 0.4)
    say(since > REVEAL, 'cap-hall', 0.36, { loop: true }, 'hall2')
  }

  function draw(dt: number, dtReal: number) {
    const n = hits.length
    const h = (i: number) => (hits[i] === undefined ? -1 : T - hits[i]!)
    const since = T - boomAt, after = since >= 0
    const s = n >= 3 && !after ? h(2) : -1
    let pop = 0
    for (let i = 0; i < 3; i++) if (h(i) >= 0) pop = Math.max(pop, Math.exp(-h(i) * 6.5))
    tone.lerp(want, 1 - Math.exp(-dtReal * 5))
    const there = since > COVER + 0.12, show = ramp(since, REVEAL - 0.16, REVEAL + 0.1)
    // Сколько зала открыто и сколько света в каждой части.
    const lit = [0, 1, 2].map((i) => ramp(h(i), 0.26, 0.9))
    const dark = s >= 0 ? ramp(s, 1.05, 2.0) : 0, pull = s >= 0 ? ramp(s, 0.95, 1.5) * (1 - ramp(s, 2.2, 2.4)) : 0, hush = s >= 0 ? ramp(s, 2.05, 2.3) : 0
    const day = there ? 1 : 1 - dark

    /* Занавесы. */
    drapes.forEach((pair, i) =>
      pair.forEach((c, k) => {
        const q = h(i), side = k ? 1 : -1
        c.u.uT.value = T
        c.u.uFold.value = 0.34
        c.u.uWind.value = 0.24 + 0.1 * Math.sin(T * W + i) + (i > 0 && h(i - 1) >= 0 ? 1.2 * Math.exp(-Math.max(0, h(i - 1) - 0.2) * 2.6) * sat(h(i - 1) * 8) : 0) - pull * 0.1
        // Надулся парусом — и сорвало.
        const sail = q >= 0 ? at(q, [[0.04, 0], [0.2, 1, E.out3], [0.34, 1.15]]) : 0
        c.u.uTug.value.set(side * 0.5 * sail, 0.4 * sail, -4.2 * sail)
        const off = q >= 0 ? ramp(q, 0.26 + k * 0.05, 0.98 + k * 0.04, E.lin) : 0
        c.u.uDrop.value = off
        c.mesh.visible = off < 0.995 && !there
      }),
    )

    /* Свет зала: луна — свечи — пылающее окно; потом всё гаснет волной от трона к нам. */
    const front_ = mix(-40, 6, dark)
    lanes.forEach((l) => {
      const part = l.z > -5 ? 1 : l.z > -13 ? lit[0]! : l.z > -21 ? lit[1]! : lit[2]!
      const alive = there ? 1 : 1 - sat((front_ - l.z) / 4)
      l.g.u.uK.value = (l.side > 0 ? 2.1 : 0.8) * (0.25 + 0.75 * part) * alive
      l.g.u.uT.value = T
      l.g.u.uC.value.set(there ? '#ffd9a8' : '#a8c4ff')
    })
    shafts.u.uT.value = T
    shafts.u.uK.value = (there ? 0.5 : (0.55 + (lit[0]! + lit[1]! + lit[2]!) * 0.25) * (1 - dark))
    shafts.u.uSpan.value = there ? -60 : popped >= 3 ? mix(-21, -40, lit[2]!) : popped >= 2 ? mix(-13, -21, lit[1]!) : popped >= 1 ? mix(-5, -13, lit[0]!) : -5
    shafts.u.uC.value.set(there ? '#ffc890' : '#8fb0ff')
    const reach = popped >= 3 ? mix(-21, -40, lit[2]!) : popped >= 2 ? mix(-13, -21, lit[1]!) : popped >= 1 ? mix(-5, -13, lit[0]!) : -5
    candles.u.uT.value = T
    candles.u.uC.value.set('#ff9a34')
    candles.u.uK.value = 1.1
    candles.u.uSpan.value.set(there ? -60 : Math.max(reach, front_), 60)
    candles.u.uWind.value = Math.sin(T * W) * 0.06 - pop * 0.9 + pull * 1.1
    const blazeK = there ? 1 : lit[2]! * (1 - ramp(s, 1.0, 1.5))
    rose.u.uT.value = T
    rose.u.uOpen.value = there ? 1 : lit[2]!
    rose.u.uK.value = there ? 1.55 : 2.6 * (1 - ramp(s, 1.0, 1.5)) + 0.02
    sunburst.mesh.visible = blazeK > 0.01
    sunburst.u.uT.value = T, sunburst.u.uC.value.set('#ff8a34'), (sunburst.u.uK.value = blazeK * (there ? 0.12 : 0.34))
    ;(scene.fog as FogExp2).color.set('#150c1c').lerp(c1.set('#2a1420'), lit[2]! * day)
    ;(scene.fog as FogExp2).density = 0.016
    moon.intensity = there ? 0.7 : 2.2 * (1 - dark * 0.96)
    moon.target.position.set(0, 2, -10)
    fill.color.set('#6a78c8'), fill.groundColor.set('#5a2430')
    fill.intensity = (there ? 0.62 : 0.4 + lit[1]! * 0.12 + lit[2]! * 0.12) * mix(1, 0.24, there ? 0 : dark)
    rim.uRimC.value.set(there ? '#ffc070' : '#a8bcff').lerp(c1.copy(tone), popped && !there ? 0.35 : 0)
    rim.uRimK.value = (there ? 1.9 : 1.3 + pop * 0.9) * mix(1, 0.4, there ? 0 : dark)
    rim.uRimD.value.set(there ? 0 : 0.6, 0.45, there ? -1 : -0.7)
    land.mat.emissiveIntensity = 1
    land.u.uWaveR.value = n && !after ? h(Math.min(3, n) - 1) * 13 : 0
    land.u.uWaveK.value = n && !after ? 0.06 * Math.exp(-h(Math.min(3, n) - 1) * 3) : 0
    stand.u.uBlastT.value = after ? since : 0
    stand.u.uTorn.value = 1, (stand.u.uBlast.value = 1.2)
    stand.mesh.visible = !there

    front.color.set(there ? '#fff0dc' : '#ffd6a4')
    if (there) front.position.set(3.6, SPOT.y + 2.6, SPOT.z + 6)
    else front.position.set(3.4, 5.2, 10)
    front.distance = 34
    front.intensity = there ? 60 + 110 * show : 110 * mix(1, 0.3, dark)
    mid.color.set('#ffae5a')
    if (!there) mid.color.lerp(c1.set('#8fb0ff'), 1 - lit[1]!)
    mid.position.set(0, 8.5, there ? THRONE + 9 : mix(-9, -16, lit[1]!))
    mid.distance = 40
    mid.intensity = there ? 90 : (lit[0]! * 130 + lit[1]! * 230) * (1 - dark)
    deep.color.set('#ff8a3a')
    deep.position.set(0, 8.5, there ? THRONE - 1 : -27)
    deep.distance = 48
    deep.intensity = there ? 150 : lit[2]! * 420 * (1 - ramp(s, 1.0, 1.6))
    core.color.copy(tone)
    core.position.copy(there ? v1.set(-3.4, SPOT.y + 1.5, SPOT.z + 3.6) : v1.copy(HEART).add(v2.set(0, 0.8, 2)))
    core.distance = after && !there ? 60 : 20
    core.intensity = there ? 50 : after ? 700 * Math.exp(-since * 4) : 5 + pop * 60 + pull * 14 + hush * 4

    /* Стражи. */
    guards.forEach(({ g, z, s: side, tier }) => {
      const base = tier === 0 ? at(T, [[0.35, 0], [0.8, 1]]) : ramp(h(tier - 1), 0.46 + (Math.abs(z) % 3) * 0.05, 0.95)
      // Справа в развязке встанет имя: страж у трона отходит за кадр, пока всё закрыто плащом.
      if (z === THRONE + 0.6) g.root.position.x = side * (there ? (side > 0 ? 7.8 : 5.5) : 5.2)
      const wake = there ? 1 : base * (1 - ramp(s, 1.0 + (40 + z) * 0.022, 1.2 + (40 + z) * 0.022))
      const salute = there ? 1 : n >= 3 ? ramp(h(2), 0.4, 0.85) * (1 - ramp(s, 1.0, 1.4)) : 0
      g.pose(T, W, wake, salute, tier === 0 ? side * -0.35 * at(T, [[0.6, 0], [1.1, 1]]) : 0, pop * 0.8 + pull * 0.5 + (there ? 0.12 : 0))
    })

    /* Сундук. */
    const lh = n ? h(Math.min(3, n) - 1) : -1
    const jolt = lh >= 0 ? Math.exp(-lh * 5) * Math.sin(lh * 32) : 0
    const lid = lh >= 0 && n <= 3 ? Math.exp(-lh * 3.4) * 0.72 * sat(lh * 30) : at(T, [[1.5, 0], [1.7, 0.09], [1.9, 0.01], [2.1, 0.07], [2.3, 0]])
    const gulp = hush * (0.5 + 0.5 * Math.sin(T * 60))
    coffer.root.visible = !after
    coffer.root.scale.set(SIZE * (1 - hush * 0.1 + pull * 0.03 * Math.sin(T * 40)), SIZE * (1 - hush * 0.14 + pull * 0.03 * Math.sin(T * 40 + 1)), SIZE * (1 - hush * 0.1))
    coffer.root.position.set(CRATE.x + jolt * 0.08, CRATE.y, CRATE.z + pop * 0.22)
    coffer.root.rotation.set(pop * 0.08, -0.28 + jolt * 0.05, jolt * 0.05 + Math.sin(T * 41) * 0.012 * pull)
    coffer.pose(lid + pull * 0.2 * (0.6 + 0.4 * Math.sin(T * 23)) * (1 - hush), 0.06 * pop + pull * 0.35 + gulp * 0.4, T)
    coffer.cracks.k = [0, 0.18, 0.32, 0.46][popped]! + (s >= 0 ? ramp(s, 1.0, 2.6) * 0.3 : 0)
    coffer.cracks.glow = 1.8 + pop * 5 + pull * 0.8 + hush * 2.4
    coffer.cracks.tone.set('#ffd27a').lerp(c1.copy(tone), 0.35)
    glow.mesh.visible = !after
    glow.u.uT.value = T, glow.u.uC.value.set('#ffb45a'), (glow.u.uK.value = 0.04 + pop * 0.45 + pull * 0.05 + hush * 0.07)
    if (pull > 0.02) suck.fire(-3), shreds.fire(-3), (suck.alpha = pull), (shreds.alpha = pull * 0.9)
    else suck.stop(), shreds.stop()

    /* Великий плащ перед камерой. */
    blaze.mesh.visible = after && since < 0.6
    blaze.u.uT.value = T * 2, blaze.u.uC.value.set('#ffa040'), (blaze.u.uK.value = after ? 1.1 * Math.exp(-since * 5) : 0)
    shroud.mesh.visible = after && since < PULL + 0.55
    shroud.u.uT.value = T
    shroud.u.uGrow.value = ramp(since, 0, COVER, E.out2)
    shroud.u.uAway.value = ramp(since, PULL - 0.1, PULL + 0.45, E.in2)
    shroud.u.uFrom.value.copy(HEART)

    /* Герой: спиной, плащ на нём; потом оборачивается. */
    if (since > REVEAL - 0.1 && !shown) shown = true, burst.fire(T, v1.copy(SPOT).add(v2.set(0, 0, 1))), (rig.trauma = 0.4)
    star.root.visible = there
    const face = ramp(since, 2.25, NAME + 0.1, E.io)
    star.root.position.set(SPOT.x + mix(0, -1.12, ramp(since, NAME - 0.55, NAME + 0.3)), SPOT.y, SPOT.z)
    star.root.rotation.y = mix(Math.PI * 1.06, Math.PI - 0.42, face) + Math.sin((since - REVEAL) * 1.3) * 0.05 + Math.sin((since - NAME) * 0.9) * 0.1 * ramp(since, NAME + 0.4, NAME + 1.4)
    star.u.uFlap.value = 0
    star.u.uGain.value = 1.3
    star.u.uSheen.value = -9
    star.u.uThruC.value.set('#ffd08a')
    star.u.uThru.value = 0
    star.pose(at(since, [[REVEAL - 0.2, 0], [REVEAL, 0]]), since > REVEAL - 0.2 ? 1 : 0)
    star.update(dt)
    if (there) petals.fire(boomAt - 4), gold.fire(boomAt - 4)
    petals.alpha = there ? 1 : 0, gold.alpha = show
    motes.alpha = there ? 0.5 : 1 - dark * 0.8
    haze.alpha = 0.13
    all.forEach((q) => q.update(T))
    shocks.forEach((q) => q.update(T))

    camera(s, since, after, there)
    shroud.u.uEye.value.copy(rig.pos)
    shroud.u.uAhead.value.copy(rig.look).sub(rig.pos).normalize()
    shroud.u.uRight.value.crossVectors(shroud.u.uAhead.value, v1.set(0, 1, 0)).normalize()
    shroud.u.uUp.value.crossVectors(shroud.u.uRight.value, shroud.u.uAhead.value).normalize()

    film.sun.set(0, 10.5, -35)
    film.rayTone.set('#ffc080')
    look.rays = there ? 0.9 : blazeK * 1.4
    look.bloom = 0.13 + pop * 0.05 + (after ? 0.05 * Math.exp(-since * 2) : 0)
    look.streak = 0.05 + pop * 0.14 + hush * 0.05 + (after ? 0.16 * Math.exp(-since * 3) : 0)
    look.exposure = after ? at(since, [[0, 0.85], [0.1, 1.0], [REVEAL, 1.0], [REVEAL + 0.2, 1.05]]) : at(T, [[0, 0.4], [0.5, 1.15]])
    look.flash = 0
    look.ca = pop * 0.01 + (after ? 0.012 * Math.exp(-since * 3) : 0)
    look.vig = 0.62
    look.con = 0.34
    look.sat = 1.08
    look.black = at(real, [[0, 1], [0.35, 0]])
    const soft = ramp(since, REVEAL + 0.3, REVEAL + 1.1)
    look.dof = [mix(5.8, 7.5, soft), mix(9.5, 11.2, soft), there ? 0.006 + soft * 0.008 : 0, mix(1, 0.72, soft)]
    film.lift.set('#120a1c').multiplyScalar(0.4)
    S.draw(T, dtReal)
  }

  function camera(s: number, since: number, after: boolean, there: boolean) {
    // Мимо стража — у него загораются глаза, — к замку и назад, на середину ковра.
    const p = v1.set(at(T, [[0, -2.7], [0.85, -3.3], [1.75, 0.95], [2.25, 0.85], [INTRO, 0.35]]), at(T, [[0, 2.9], [0.85, 3.4], [1.75, 3.0], [2.25, 3.05], [INTRO, 2.9]]), at(T, [[0, 8.4], [0.85, 7.4], [1.75, 7.6, E.out3], [2.25, 7.3], [INTRO, 11.6, E.io]]))
    const l = v2.set(at(T, [[0, -4.9], [0.85, -4.9], [1.6, 0]]), at(T, [[0, 3.0], [0.85, 3.6], [1.7, 2.75], [2.25, 2.7], [INTRO, 4.0]]), at(T, [[0, 4.4], [0.85, 4.4], [1.6, 3]]))
    rig.fov = at(T, [[0, 40], [0.85, 36], [1.75, 38], [2.25, 36], [INTRO, 50]])
    rig.roll = at(T, [[0, -0.05], [0.85, 0.03], [1.75, 0]])
    const idle = Math.max(0, T - INTRO)
    if (!rig.still) (p.x += Math.sin(idle * 0.55) * 0.5), (p.z -= Math.min(0.8, idle * 0.16))
    if (s >= 0) {
      // Открылся весь зал — поднимаемся посмотреть; погасло — опускаемся к замку.
      const up = ramp(s, 0.1, 0.95, E.io), down = ramp(s, 1.35, 2.25, E.io)
      p.lerp(v3.set(0, 7.4, 2.6), up).lerp(v3.set(0.5, 3.0, 9.0), down)
      l.lerp(v3.set(0, 7.1, -20), up).lerp(v3.set(0, 2.8, 3), down)
      rig.fov = mix(mix(rig.fov, 48, up), 40 - ramp(s, 2.1, 2.7) * 4, down)
      rig.trauma = Math.max(rig.trauma, ramp(s, 1.1, 1.9) * 0.3 * (1 - ramp(s, 2.1, 2.3)))
    }
    if (after && !there) {
      p.set(0.5, 3.0, mix(9.0, 10.4, E.out3(sat(since / 0.4)))), l.set(0, 2.9, 3)
      rig.fov = 40, rig.roll = 0
    }
    if (there) {
      // Крупно на плащ, с низкой точки, потом отъезд.
      const e = ramp(since, REVEAL + 0.35, 2.5, E.io), f = ramp(since, NAME - 0.4, NAME + 0.6)
      p.set(mix(1.2, 0.3, e) + (rig.still ? 0 : Math.sin(T * 0.25) * 0.25), SPOT.y - mix(0.6, 0.02, e), SPOT.z + mix(3.7, 6.0, e) + f * 0.5 - (rig.still ? 0 : ramp(since, 4, 9) * 0.5))
      l.set(0.05, SPOT.y + mix(0.3, 0.55, e), SPOT.z)
      rig.fov = mix(44, 42, e)
      rig.roll = at(since, [[COVER, -0.05], [1.9, 0]])
    }
    rig.pos.copy(p)
    rig.look.copy(l)
  }

  const ready = Promise.all([Promise.race([star.load('MILLIDA_GOLD_DRAGON_CAPE', 'CAPE'), new Promise((ok) => setTimeout(ok, 8000))]), voice.ready]).then(() => S.warm())
  return {
    stage: S, hero: star, since: () => T - boomAt,
    calm: NAME + 1.2,
    focus: () => (T - boomAt > COVER ? star.root.position : HEART),
    step, hit, cues: voice.log, ready,
    asks: () => boomAt === Infinity && T >= askAt() && hits.length <= 3,
    named: () => sat((T - boomAt - NAME) / 0.22),
    resize: (w, hh, r) => S.resize(w, hh, r),
    restart: begin,
    time: () => real,
    over: () => T - boomAt > 5.5,
  }
}
