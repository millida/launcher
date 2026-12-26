import { Color, FogExp2, Vector3 } from 'three'
import { Coffer } from './coffer'
import type { Show } from './end'
import { Chips, figure, geode, HOLLOW, lining, type Spike, Spikes } from './geode'
import { Isle } from './isle'
import { at, E, mix, ramp, sat } from './keys'
import { hash } from './paint'
import { EndSky } from './sky'
import { Sparks, type Spray } from './sparks'
import { Blaze, rim, Shock, Stage } from './stage'
import { Voice } from './voice'
import { Star } from './wearer'

/**
 * Осколки. Мы внутри огромной аметистовой жеоды, сундук врос в кристаллы. Каждый удар — нота: глыба вокруг сундука
 * лопается, по стенам бежит волна света, треть пещеры остаётся гореть. Третья нота — вся пещера гудит и стягивает свет
 * назад. Взрыв: купол и все кристаллы разлетаются — и время замирает. Камера идёт между повисших осколков; они
 * трогаются с места и собираются в героя. Над ним — небо, которого тут не было.
 */
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const INTRO = 2.75
const LAST = 2.4
/** Всё после взрыва — по настоящим часам: осколки в это время почти стоят. */
const FREEZE = 0.2
const GATHER = 1.4
const REVEAL = 2.25
const NAME = 3.1
const SIZE = 2.6 / 16
const CRATE = V(0, 0.9, 0)
const HEART = V(0, 2.1, 0)
const SPOT = V(0, 2.02, 0)
const TONE = { base: '#6fe8d8', hit: ['#5ff5e0', '#7aa8ff', '#ff8af0'], last: '#f2ecff' }

export function shardsShow(canvas: HTMLCanvasElement): Show {
  const S = new Stage(canvas)
  const { scene, rig, film, key: sun, fill, lamps } = S
  const look = film.look
  const sky = new EndSky()
  // Разлом «Края» здесь не нужен: только звёзды и туманность.
  sky.u.uRift.value.set(0, -1, 0.01).normalize()
  sky.u.uTone.value.set('#3de0c8'), sky.u.uDeep.value.set('#1b1a5a'), sky.u.uCold.value.set('#a07aff'), (sky.u.uOpen.value = 0), (sky.u.uDim.value = 1.7)
  scene.add(sky.mesh)
  const plan = geode()
  const bowl = new Isle(plan.bowl), dome = new Isle(plan.dome)
  scene.add(bowl.mesh, dome.mesh)
  // Стены поют: перед камерой и над полом у сундука — просвет.
  const eye = V(0.35, 3.1, 9.6)
  const spikes = new Spikes(lining(620, 5, (p) => p.distanceTo(eye) < 4.2 || (p.z > 3 && Math.abs(p.x) < 3.6 && p.y < 7) || (Math.hypot(p.x, p.z) < 4.6 && p.y < 5)), 7)
  spikes.u.uFrom.value.copy(HEART)
  spikes.u.uKeep.value = 3.4
  scene.add(spikes.mesh)
  // Глыбы вокруг сундука, три горсти: каждый удар снимает одну. Спереди низкие — замок виден.
  const cage = [0, 1, 2].map((k) => {
    const list: Spike[] = []
    for (let i = 0; i < 9; i++) {
      const a = ((i + k * 0.33) / 9) * Math.PI * 2, ahead = Math.max(0, Math.cos(a)), r = 1.55 + k * 0.32 + hash(i, k, 3) * 0.3
      const lean = 0.34 + hash(i, k, 5) * 0.3
      list.push({ at: V(Math.sin(a) * r, 0.35, Math.cos(a) * r), dir: V(Math.sin(a) * lean, 1, Math.cos(a) * lean).normalize(), long: (ahead > 0.4 ? 0.9 + hash(i, k, 7) * 0.6 : 2.1 + hash(i, k, 7) * 1.7 - k * 0.2), wide: 0.55 + hash(i, k, 9) * 0.42 })
    }
    const s = new Spikes(list, 20 + k)
    s.u.uA.value.set('#5a7aff'), s.u.uFrom.value.copy(HEART), (s.u.uBase.value = 0.16)
    scene.add(s.mesh)
    const chips = new Chips(130, { size: [0.08, 0.44], speed: 11, drag: 1.7, gravity: 9, box: 2.6, seed: 40 + k })
    scene.add(chips.mesh)
    return { s, chips }
  })
  const storm = new Chips(2300, { size: [0.1, 0.95], speed: 88, drag: 9, gravity: 0, box: 5, seed: 61, figure: figure(3, 900), share: 0.6 })
  storm.u.uMid.value.copy(SPOT)
  const far = new Chips(520, { size: [0.35, 1.5], speed: 120, drag: 9, gravity: 0, box: 16, seed: 71 })
  scene.add(storm.mesh, far.mesh)
  const coffer = new Coffer('shards')
  // Сундук сам из светящегося камня: на полном накале он белый.
  coffer.mats.forEach((m) => ((m.emissiveIntensity = 0.32), (m.envMapIntensity = 0.7)))
  scene.add(coffer.root)
  const glow = new Blaze(5), blaze = new Blaze(15), halo = new Blaze(6)
  glow.mesh.position.copy(HEART), blaze.mesh.position.copy(HEART)
  scene.add(glow.mesh, blaze.mesh, halo.mesh)
  const star = new Star(3.0)
  star.root.visible = false
  scene.add(star.root)
  S.reflect(sky.mesh, [{ at: V(7, 8, 8), color: '#e8dcff', k: 20, size: 2.4 }, { at: V(-9, 6, 5), color: '#4ff0dc', k: 14, size: 2.6 }, { at: V(0, 11, -11), color: '#b08aff', k: 26, size: 4 }, { at: V(8, 3, -8), color: '#ff7ae0', k: 4, size: 2.6 }, { at: V(-4, -5, 8), color: '#3a4ac0', k: 8, size: 4 }])
  sun.position.set(-7, 26, 9)
  const sc = sun.shadow.camera
  sc.left = sc.bottom = -16
  sc.right = sc.top = 16
  sc.updateProjectionMatrix()
  const front = lamps[0]!, core = lamps[1]!, back = lamps[2]!, side = lamps[3]!

  const all: Sparks[] = []
  let seed = 281
  const spray = (s: Spray) => {
    const x = new Sparks(s, seed++)
    all.push(x)
    scene.add(x.mesh)
    return x
  }
  const dust = spray({ shape: 'ember', n: 460, at: V(0, 6, 0), box: [22, 14, 22], speed: [0.04, 0.24], life: [4, 9], size: [0.01, 0.03], from: '#d8c8ff', to: '#5fe8d8', heat: 3, cool: 1.2, curl: 1.6, loop: true })
  const hitFx = [0, 1, 2].map(() => ({
    glint: spray({ shape: 'spark', n: 420, at: HEART.clone(), speed: [4, 22], dir: V(0, 0.5, 0.7), cone: 0.95, life: [0.2, 0.9], size: [0.014, 0.044], from: '#ffffff', to: '#6ff0e0', heat: 12, cool: 2, drag: 2.8, gravity: 6, stretch: 2.2 }),
    grit: spray({ shape: 'shard', n: 180, at: HEART.clone(), box: [2, 1.6, 2], speed: [3, 13], dir: V(0, 0.7, 0.4), cone: 0.95, life: [0.6, 1.6], size: [0.03, 0.1], from: '#d8c0ff', to: '#5a3ab0', heat: 1.6, drag: 1.2, gravity: 11 }),
    shock: new Shock(),
  }))
  const pull = spray({ shape: 'spark', n: 900, at: HEART.clone(), speed: [6, 15], life: [0.5, 1.1], size: [0.014, 0.042], from: '#7a5ae0', to: '#e0fffa', heat: 2.4, cool: 9, suck: true, swirl: 2.6, loop: true, stretch: 1.6 })
  const boom = {
    core: spray({ shape: 'spark', n: 1500, at: HEART.clone(), speed: [14, 60], life: [0.5, 1.9], size: [0.018, 0.06], from: '#ffffff', to: '#8a7aff', heat: 9, cool: 2, drag: 2.6, stretch: 2.4 }),
    mist: spray({ shape: 'smoke', n: 44, at: HEART.clone(), speed: [8, 24], life: [0.35, 0.9], size: [0.6, 1.9], from: '#f0eaff', to: '#8a7ae0', heat: 1.4, cool: 1, drag: 2.4, curl: 1, alpha: 0.26 }),
    wave: new Shock(), wave2: new Shock(),
  }
  const born = spray({ shape: 'spark', n: 700, at: SPOT.clone(), box: [1.4, 3, 0.8], speed: [4, 22], life: [0.3, 1.1], size: [0.014, 0.042], from: '#ffffff', to: '#6fe8ff', heat: 11, cool: 2, drag: 2.8, gravity: 2, stretch: 2.2 })
  const fall = spray({ shape: 'ember', n: 420, at: V(0, 5, -2), box: [17, 11, 11], speed: [0.1, 0.6], dir: V(0, -1, 0), cone: 0.5, life: [2.4, 5], size: [0.016, 0.06], from: '#f0eaff', to: '#5fe8d8', heat: 5, cool: 2, curl: 1.6, loop: true })
  const reborn = new Shock()
  const shocks = [...hitFx.map((b) => b.shock), boom.wave, boom.wave2, reborn]
  for (const s of shocks) film.warpScene.add(s.warp), scene.add(s.rim)

  let real = 0, T = 0, hold = 0, boomAt = Infinity, boomT = 0, started = false, popped = 0, whole = false
  let hits: number[] = []
  const tone = new Color(TONE.base), want = new Color(TONE.base), white = new Color(1, 1, 1), c1 = new Color()
  const v1 = V(0, 0, 0), v2 = V(0, 0, 0), v3 = V(0, 0, 0)
  const voice = new Voice(['shd-cave', 'shd-pass', 'shd-hit-1', 'shd-hit-2', 'shd-hit-3', 'shd-hum', 'shd-boom', 'shd-frozen', 'shd-born', 'chord-rare', 'sigh'])
  const said = new Set<string>()
  const say = (on: boolean, f: string, gain = 1, more: { rate?: number; from?: number; pan?: number; loop?: boolean } = {}, id = f) => {
    if (on && !said.has(id)) said.add(id), voice.play(real, f, gain, more)
  }
  const askAt = () => (hits.length < 3 ? (hits.length ? hits[hits.length - 1]! + 0.6 : INTRO) : hits.length === 3 ? hits[2]! + LAST * 0.7 : Infinity)
  function hit(): boolean {
    if (T < askAt() || hits.length > 3) return false
    hits.push(T)
    if (hits.length <= 3) {
      const i = hits.length - 1, b = hitFx[i]!, c = cage[2 - i]!
      popped = i + 1
      want.set(TONE.hit[i]!)
      c1.copy(want).lerp(white, 0.45)
      b.glint.tint(white, want), b.glint.fire(T), b.grit.fire(T)
      c.chips.u.uB.value.copy(want), c.chips.fire(T, V(0, 1.4, 0.2))
      b.shock.fire(T, HEART, 11 + i * 3, 0.7, c1, 0.95)
      hold = 0.045 + i * 0.012
      rig.trauma = Math.min(1, rig.trauma + 0.46 + i * 0.12)
      rig.kick((i % 2 ? 1 : -1) * 1.2, 0.8, 3 + i, (i % 2 ? -1 : 1) * 0.9)
    }
    return true
  }
  function begin() {
    T = real = hold = popped = 0
    hits = []
    boomAt = Infinity, whole = false
    tone.set(TONE.base), want.set(TONE.base)
    all.forEach((s) => s.stop())
    for (const c of [storm, far, ...cage.map((c) => c.chips)]) c.stop()
    dust.fire(-9)
    star.root.visible = false
    star.pose(0, 0)
    voice.clear(), said.clear()
    started = true
  }
  const since_ = () => real - boomAt
  function step(dtReal: number) {
    if (!started) begin()
    real += dtReal
    const since = since_(), s = hits.length >= 3 ? T - hits[2]! : -1
    let rate = 1
    // Время замирает — и чуть трогается, когда герой уже стоит.
    if (since >= 0) rate = at(since, [[0, 1], [0.1, 1], [FREEZE, 0.025, E.out3], [GATHER, 0.025], [REVEAL, 0.05], [REVEAL + 0.6, 0.12]])
    if (s > LAST * 0.8 && since < 0 && star.stall(dtReal)) rate = 0.05
    if (hold > 0) (hold -= dtReal), (rate = 0)
    const dt = dtReal * rate
    T += dt
    if (hits.length >= 3 && boomAt === Infinity && T >= hits[2]! + LAST) blow()
    if (since >= REVEAL && !whole) {
      whole = true
      born.fire(real), reborn.fire(real, SPOT, 20, 0.8, c1.set('#c8f4ff'), 1)
      rig.trauma = 0.6, rig.kick(0, 0, -2.4, 0)
    }
    speak(since_())
    draw(dt, dtReal)
  }
  function blow() {
    boomAt = real, boomT = T
    hold = 0.05
    want.set(TONE.last), tone.copy(want)
    const go = T + 0.001
    boom.core.fire(real), boom.mist.fire(real)
    storm.fire(go, HEART), far.fire(go, HOLLOW)
    boom.wave.fire(real, HEART, 40, 1, c1.set('#e8e0ff'), 1.1)
    boom.wave2.fire(real + 0.07, HEART, 20, 0.7, c1.set('#8ff4e8'), 0.7)
    rig.trauma = 1
    voice.play(real, 'shd-boom', 1)
  }
  function speak(since: number) {
    say(T >= 0, 'shd-cave', 0.55, { loop: true })
    say(T > 0.2, 'shd-pass', 0.75)
    for (let i = 0; i < 3; i++) say(hits[i] !== undefined, 'shd-hit-' + (i + 1), 0.92 + i * 0.03)
    if (hits.length >= 3) {
      const s = T - hits[2]!
      say(s > 0.55, 'shd-hum', 0.9)
      if (s > LAST - 0.09 && boomAt === Infinity && !said.has('hush')) said.add('hush'), voice.quiet(real, 50)
    }
    say(since > FREEZE - 0.02, 'shd-frozen', 0.85)
    say(since > REVEAL - 0.03, 'shd-born', 1)
    say(since > REVEAL + 0.02, 'chord-rare', 0.9)
    say(since > REVEAL + 0.6, 'sigh', 0.4)
    say(since > REVEAL, 'shd-cave', 0.34, { loop: true }, 'cave2')
  }

  function draw(dt: number, dtReal: number) {
    const n = hits.length
    const h = (i: number) => (hits[i] === undefined ? -1 : T - hits[i]!)
    const since = since_(), after = since >= 0
    const s = n >= 3 && !after ? h(2) : -1
    let pop = 0
    for (let i = 0; i < 3; i++) if (h(i) >= 0 && !after) pop = Math.max(pop, Math.exp(-h(i) * 5.5))
    tone.lerp(want, 1 - Math.exp(-dtReal * 5))
    const show = ramp(since, REVEAL - 0.06, REVEAL + 0.12), hum = s >= 0 ? ramp(s, 0.55, 1.75) : 0, hush = s >= 0 ? ramp(s, 1.85, 2.1) : 0
    const clock = after ? real : T
    const lh = n && !after ? h(Math.min(3, n) - 1) : -1

    /* Пещера. */
    const beat = Math.max(0, Math.sin(T * 1.428)) ** 6
    for (const x of [spikes, ...cage.map((c) => c.s)]) {
      const u = x.u
      u.uT.value = clock
      u.uHum.value = hum * (1 - hush) * 1.3 + pop * 0.5
      u.uLit.value = after ? 3.4 : (n === 0 ? 0 : mix(n - 1, n, ramp(lh, 0.1, 0.7))) * (1 - hush)
      u.uWaveC.value.copy(tone)
      // Волна уходит от удара; в конце идёт назад, к сундуку, всё чаще.
      const back_ = s > 0.55 ? 15 - ((((s - 0.55) ** 1.7 * 2.6) % 1) * 15) : -9
      u.uWaveR.value = s > 0.55 ? back_ : lh >= 0 ? lh * 15 : T < INTRO ? at(T, [[0.35, 14], [1.5, 0, E.lin]]) : -9
      u.uWaveK.value = s > 0.55 ? 1.1 * hum * (1 - hush) : lh >= 0 ? 1.6 * Math.exp(-lh * 0.9) : at(T, [[0.3, 0], [0.5, 0.8], [1.4, 0.8], [1.6, 0]])
      u.uGain.value = after ? mix(1.4, 0.55, ramp(since, 0.2, 1.4)) : 1 - hush * 0.96
    }
    spikes.u.uBreak.value = after ? T - boomT : -1
    cage.forEach((c, k) => {
      c.s.mesh.visible = !after && popped < 3 - k
      c.s.u.uBase.value = 0.16 + beat * 0.12
      c.chips.u.uGlow.value = 0.8 * (1 - hush)
      c.chips.u.uGone.value = 0
      c.chips.update(T)
      if (after) c.chips.mesh.visible = false
    })
    for (const x of [bowl, dome]) {
      x.u.uWaveR.value = lh >= 0 ? lh * 15 : 0
      x.u.uWaveK.value = lh >= 0 ? 0.12 * Math.exp(-lh * 2.4) : 0
    }
    dome.u.uBlastT.value = after ? (T - boomT) * 1.4 : 0
    dome.u.uHit.value.set(0, 4, 0)
    dome.u.uTorn.value = 1, (dome.u.uBlast.value = 2.6), (dome.u.uFree.value = 0), (dome.u.uSpread.value = 0.004)
    dome.u.uGone.value = ramp(since, 0.7, 1.5)
    dome.mesh.visible = since < 1.6
    storm.u.uGather.value = ramp(since, GATHER, REVEAL - 0.18, E.lin)
    storm.u.uGone.value = since >= REVEAL ? 1 : 0
    storm.u.uTurn.value = far.u.uTurn.value = clock
    storm.u.uClear.value = far.u.uClear.value = ramp(since, GATHER + 0.2, REVEAL)
    storm.u.uGlow.value = after ? mix(1.3, 0.5, ramp(since, 0, 0.6)) + ramp(since, GATHER + 0.3, REVEAL) * 0.8 : 0
    far.u.uGlow.value = 0.35
    storm.update(T), far.update(T)
    sky.mesh.visible = after
    sky.u.uStars.value = 1.1
    sky.update(clock, dtReal * 0.2)

    ;(scene.fog as FogExp2).color.set('#130b2c').lerp(c1.copy(tone), pop * 0.06)
    ;(scene.fog as FogExp2).density = after ? 0.008 : 0.02
    sun.color.set('#cfd4ff')
    sun.intensity = after ? 1.6 : 0.5
    fill.color.set('#8a78ff'), fill.groundColor.set('#1f6a78')
    fill.intensity = (after ? 0.55 : 0.3 + popped * 0.09 + pop * 0.25) * (1 - hush * 0.75)
    rim.uRimC.value.set('#a88aff').lerp(c1.copy(tone), 0.35)
    rim.uRimK.value = (1.2 + pop * 1.1 + (after ? show * 0.9 : 0)) * (1 - hush * 0.6)
    rim.uRimD.value.set(-0.2, 0.55, -1)
    front.color.set(after ? '#f4eeff' : '#dccfff')
    if (after) front.position.set(4.4, 4.8, 5.8)
    else front.position.set(3.4, 4.6, 6.2)
    front.distance = 34
    front.intensity = after ? 40 + 175 * show : 62 * (1 - hush * 0.7)
    core.color.copy(after && since > REVEAL - 0.1 ? c1.set('#6ff0ff') : tone)
    core.position.copy(after ? v1.set(0, 2.6, since > REVEAL - 0.1 ? -1.6 : 0.6) : v1.set(0, 2.6, 1.9))
    core.distance = after ? 60 : 26
    core.intensity = after ? 480 * Math.exp(-since * 3) + 260 * Math.max(0, Math.exp(-Math.abs(since - REVEAL) * 5)) + 5 * show : 8 + beat * 8 + pop * 46 + hum * 20 * (1 - hush) + hush * 4
    back.color.set('#9a6aff')
    back.position.set(-5, 7, -6)
    back.distance = 40
    back.intensity = (after ? 90 : 60 + popped * 30) * (1 - hush * 0.9)
    side.color.set('#3de0c8')
    side.position.set(6.5, 4.2, -3)
    side.distance = 34
    side.intensity = (after ? 70 : 34 + popped * 26) * (1 - hush * 0.9)

    /* Сундук. */
    const jolt = lh >= 0 ? Math.exp(-lh * 5) * Math.sin(lh * 34) : 0
    coffer.root.visible = !after
    coffer.root.scale.setScalar(SIZE * (1 - hush * 0.07))
    coffer.root.position.set(CRATE.x + jolt * 0.09, CRATE.y + hum * 0.35, CRATE.z - pop * 0.16)
    coffer.root.rotation.set(-pop * 0.08, -0.26 + jolt * 0.05, jolt * 0.05)
    coffer.pose(hum * 0.1 * (0.5 + 0.5 * Math.sin(T * 40)) * (1 - hush), at(T, [[1.4, 0], [1.8, 0.3], [2.3, 0.05]]) * 0.6 + pop * 0.35 + hum * 0.5 * (1 - hush), T)
    coffer.cracks.k = [0, 0.2, 0.35, 0.5][popped]! + hum * 0.3
    coffer.cracks.glow = 1.3 + pop * 3 + hum * 0.8 + beat * 0.4
    coffer.cracks.tone.set('#b8fff4').lerp(c1.copy(tone), 0.45)
    glow.mesh.visible = !after
    glow.u.uT.value = T, glow.u.uC.value.copy(tone), (glow.u.uK.value = 0.03 + beat * 0.03 + pop * 0.26 + hum * 0.07 * (1 - hush) + hush * 0.03)
    if (hum > 0.03 && !after) pull.fire(-3), (pull.alpha = hum * (1 - hush))
    else pull.stop()
    blaze.mesh.visible = after && since < 1.1
    blaze.u.uT.value = real * 2, blaze.u.uC.value.set('#8a7aff'), (blaze.u.uK.value = after ? 0.62 * Math.exp(-since * 5) : 0)
    // Там, где собирается герой, сгущается свет.
    halo.mesh.visible = since > GATHER && since < REVEAL + 1.2
    halo.mesh.position.copy(SPOT)
    halo.u.uT.value = real, halo.u.uC.value.set('#6fd8ff'), (halo.u.uK.value = 0.1 * ramp(since, GATHER, REVEAL) * (1 - ramp(since, REVEAL, REVEAL + 1)))

    /* Герой. */
    star.root.visible = since > REVEAL - 0.02
    const turn = ramp(since, NAME + 0.55, NAME + 3.1, E.io)
    star.root.position.set(SPOT.x + mix(0, -1.5, ramp(since, NAME - 0.35, NAME + 0.4)), SPOT.y, SPOT.z)
    star.root.rotation.y = mix(-0.3, 0.08, ramp(since, REVEAL, REVEAL + 0.7, E.out3)) + turn * Math.PI * 2 + Math.sin((since - NAME - 3.1) * 0.9) * 0.2 * ramp(since, NAME + 3.1, NAME + 3.6)
    star.u.uFlap.value = at(since, [[REVEAL, -0.7], [REVEAL + 0.34, 0.55, E.back], [REVEAL + 0.8, 0.22]]) + Math.sin((since - REVEAL) * 2.6) * 0.12 * ramp(since, REVEAL + 0.6, REVEAL + 1.2)
    star.u.uGain.value = 1.3
    star.u.uSheen.value = -0.4 + ((since - REVEAL - 0.3) % 3) * 2.8
    star.u.uThruC.value.set('#8fe8ff')
    star.u.uThru.value = show * 0.2
    star.pose(at(since, [[REVEAL, 0.25], [REVEAL + 0.5, 0.03, E.out2]]), since > REVEAL - 0.02 ? 1 : 0)
    star.update(dtReal)
    if (after) fall.fire(boomAt - 5)
    fall.alpha = show
    dust.alpha = after ? 0 : 1 - hush
    for (const q of all) q.update(q === born || q === fall || q === boom.core || q === boom.mist ? real : T)
    hitFx.forEach((b) => b.shock.update(T))
    for (const q of [boom.wave, boom.wave2, reborn]) q.update(real)

    camera(s, since, after)

    film.sun.copy(v1.copy(rig.pos).addScaledVector(v2.set(-0.15, 0.4, -1).normalize(), 200))
    film.rayTone.set('#b8a8ff')
    look.rays = 0.2 + pop * 0.3
    look.bloom = 0.14 + pop * 0.05 + (after ? 0.05 * Math.exp(-since * 2) : 0)
    look.streak = 0.06 + pop * 0.16 + (after ? 0.18 * Math.exp(-since * 2.4) : 0) + 0.12 * Math.exp(-Math.abs(since - REVEAL) * 6)
    look.exposure = after ? at(since, [[0, 0.75], [0.08, 0.95], [REVEAL - 0.1, 0.92], [REVEAL + 0.06, 0.9], [REVEAL + 0.5, 1.02]]) : at(T, [[0, 0.4], [0.5, 1.1]])
    look.flash = 0
    look.ca = pop * 0.012 + (after ? 0.02 * Math.exp(-since * 2.4) : 0)
    look.vig = 0.6
    look.con = 0.34
    look.sat = 1.08
    look.black = at(real, [[0, 1], [0.35, 0]])
    const soft = ramp(since, REVEAL + 0.3, REVEAL + 1)
    // Между осколков фокус ближе: передние острые, дальние уходят в мягкое.
    look.dof = [mix(7, 8.8, soft), mix(16, 14, soft), after ? 0.007 + soft * 0.007 : 0, mix(1, 0.74, soft)]
    film.lift.set('#160c36').multiplyScalar(0.4)
    S.draw(clock, dtReal)
    void dt
  }

  function camera(s: number, since: number, after: boolean) {
    // Сквозь кристаллы у стены, вниз к замку, назад на середину.
    const p = v1.set(at(T, [[0, -8.2], [0.95, -4.6], [1.75, 0.95], [2.25, 0.85], [INTRO, eye.x]]), at(T, [[0, 9.4], [0.95, 5.6], [1.75, 2.5], [2.25, 2.55], [INTRO, eye.y]]), at(T, [[0, 3.6], [0.95, 6.6], [1.75, 5.6, E.out3], [2.25, 5.3], [INTRO, eye.z, E.io]]))
    const l = v2.set(at(T, [[0, 1.5], [1.6, 0]]), at(T, [[0, 3.4], [1.0, 2.6], [1.7, 2.1], [2.25, 2.1], [INTRO, 3.7]]), 0)
    rig.fov = at(T, [[0, 60], [0.95, 56], [1.75, 38], [2.25, 36], [INTRO, 50]])
    rig.roll = at(T, [[0, 0.24], [0.95, -0.08], [1.75, 0]])
    const idle = Math.max(0, T - INTRO)
    if (!rig.still) (p.x += Math.sin(idle * 0.55) * 0.6), (p.z -= Math.min(1, idle * 0.2))
    if (s >= 0) {
      const g = ramp(s, 0.3, 1.9, E.io)
      p.lerp(v3.set(-1.1, 1.9, 6.4), g)
      l.lerp(v3.set(0, 2.5, 0), g)
      rig.fov = mix(rig.fov, 44, g)
      rig.roll = mix(0, -0.1, g)
      rig.trauma = Math.max(rig.trauma, ramp(s, 0.6, 1.8) * 0.36 * (1 - ramp(s, 1.85, 2)))
    }
    if (after) {
      // Время стоит, камера — нет: дуга между повисших осколков.
      const b = E.out5(sat(since / 0.7)), a = mix(-0.17, 1.15, ramp(since, 0.1, GATHER + 0.3, E.io)), e = ramp(since, GATHER, REVEAL + 0.15, E.io), r = mix(6.5, 9.4, b)
      p.set(Math.sin(a) * r, mix(1.9, 3.6, b), Math.cos(a) * r).lerp(v3.set(0.35 + (rig.still ? 0 : Math.sin(real * 0.25) * 0.3), 2.0, mix(6.7, 7.4, ramp(since, NAME - 0.4, NAME + 0.6)) - (rig.still ? 0 : ramp(since, 4, 9) * 0.5)), e)
      l.set(0, mix(2.5, 3.1, b), 0).lerp(v3.set(0.05, 2.6, 0), e)
      rig.fov = mix(at(since, [[0, 60], [0.5, 54]]), 42, e)
      rig.roll = at(since, [[0, -0.1], [0.5, 0.1, E.out3], [GATHER, 0.05], [REVEAL, 0]])
    }
    rig.pos.copy(p)
    rig.look.copy(l)
  }

  const ready = Promise.all([Promise.race([star.load('CRYSTAL_WINGS', 'WINGS'), new Promise((ok) => setTimeout(ok, 8000))]), voice.ready]).then(() => S.warm())
  return {
    stage: S, hero: star, since: since_,
    calm: NAME + 1.1,
    focus: () => (since_() > 0.9 ? star.root.position : HEART),
    step, hit, cues: voice.log, ready,
    asks: () => boomAt === Infinity && T >= askAt() && hits.length <= 3,
    named: () => sat((since_() - NAME) / 0.22),
    resize: (w, hh, r) => S.resize(w, hh, r),
    restart: begin,
    time: () => real,
    over: () => since_() > 5.5,
  }
}
