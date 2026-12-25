import { Color, FogExp2, Vector3 } from 'three'
import { Coffer } from './coffer'
import { Ray } from './crystal'
import { cumulus, DawnSea, DawnSky, Lead, Phantom, PUFF } from './dawn'
import type { Show } from './end'
import { Isle } from './isle'
import { at, E, mix, ramp, sat } from './keys'
import { Sparks, type Spray } from './sparks'
import { Blaze, rim, Shock, Stage } from './stage'
import { Flake } from './village'
import { Voice } from './voice'
import { Star } from './wearer'

/**
 * Крылья. Рассвет, три фантома несут сундук над облаками на поводках. Удар — выстрел: поводок лопается, фантом с криком
 * уходит, сундук повисает на оставшихся. Третий — и он падает в колодец облаков, камера ныряет следом, до самой воды.
 * Из взрыва перьев и брызг встают крылья из света, в них — герой в своих.
 */
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const INTRO = 2.7
const LAST = 2.05
const REVEAL = 1.55
const NAME = 2.45
/** Где висит сундук и куда падает. */
const HANG = V(0, 60, 0)
const SPLASH = V(0, 1.4, 0)
const SPOT = V(0, 4.7, 0)
const SUN = V(0.02, 0.045, -1).normalize()
const TONE = { base: '#ffb27a', hit: ['#ffd24a', '#ff8a4a', '#ff5a7a'], last: '#fff0c8' }
/** Фантомы: место относительно сундука. */
const CARRY = [V(-5.4, 7.2, -1.2), V(5.6, 7.8, -1.8), V(0.2, 9.4, -5)]

export function wingsShow(canvas: HTMLCanvasElement): Show {
  const S = new Stage(canvas)
  const { scene, rig, film, key: sunLight, fill, lamps } = S
  const look = film.look
  const sky = new DawnSky()
  sky.u.uSun.value.copy(SUN)
  scene.add(sky.mesh)
  const sea = new DawnSea()
  sea.u.uSun.value.copy(SUN)
  scene.add(sea.mesh)
  const clouds = new Isle(cumulus())
  clouds.mesh.scale.setScalar(PUFF)
  clouds.mesh.castShadow = false
  scene.add(clouds.mesh)
  const flock = CARRY.map((_, i) => {
    const p = new Phantom(i === 2 ? 0.1 : 0.09)
    scene.add(p.root)
    return p
  })
  const leads = CARRY.map(() => {
    const l = new Lead()
    scene.add(l.mesh)
    return l
  })
  const coffer = new Coffer('wings')
  scene.add(coffer.root)
  const arrow = new Ray(0.05), pillar = new Ray(1)
  arrow.mesh.visible = false
  pillar.span(V(0, -2, 0), V(0, 90, 0))
  scene.add(arrow.mesh, pillar.mesh)
  const glow = new Blaze(5), blaze = new Blaze(15)
  blaze.mesh.position.copy(SPLASH)
  scene.add(glow.mesh, blaze.mesh)
  const aura = new Flake(9.5, 7, 'wings'), aura2 = new Flake(6.4, 9, 'wings')
  aura.u.uA.value.set('#fff6dc'), aura.u.uB.value.set('#ffd27a'), aura.u.uC.value.set('#ff8a4a')
  aura2.u.uA.value.set('#ffffff'), aura2.u.uB.value.set('#ffe6b0'), aura2.u.uC.value.set('#ffb45a')
  scene.add(aura.mesh, aura2.mesh)
  const star = new Star(3.0)
  star.root.visible = false
  scene.add(star.root)
  S.reflect(sky.mesh, [{ at: V(6, 7, 9), color: '#ffe0b8', k: 16, size: 2.6 }, { at: V(-9, 5, 7), color: '#c8a0ff', k: 9, size: 2.6 }, { at: V(0, 4, -13), color: '#ffa050', k: 26, size: 4.5 }, { at: V(2, -5, 8), color: '#6a5ab0', k: 6, size: 4 }])
  sunLight.position.set(6, 72, -34)
  sunLight.target.position.copy(HANG)
  const front = lamps[0]!, warm = lamps[1]!, boomLamp = lamps[2]!, side = lamps[3]!

  const all: Sparks[] = []
  let seed = 131
  const spray = (s: Spray) => {
    const x = new Sparks(s, seed++)
    all.push(x)
    scene.add(x.mesh)
    return x
  }
  const wisps = spray({ shape: 'smoke', n: 46, at: V(0, 55, -4), box: [44, 12, 40], speed: [0.6, 2.2], dir: V(1, 0.05, 0), cone: 0.1, life: [6, 11], size: [2.4, 6], from: '#ffd0b8', to: '#a87ab8', loop: true, alpha: 0.16 })
  const down = spray({ shape: 'pixel', n: 420, at: V(0, 61, 0), box: [30, 18, 26], speed: [0.4, 1.6], dir: V(1, -0.25, 0.2), cone: 0.3, life: [3, 7], size: [0.03, 0.085], from: '#ffffff', to: '#ffe0d0', heat: 1, curl: 3, loop: true, alpha: 0.9 })
  // Скорость: пар летит навстречу, пока падаем.
  const rush = spray({ shape: 'spark', n: 520, at: V(0, 0, 0), box: [16, 34, 16], speed: [34, 60], dir: V(0, 1, 0), cone: 0.015, life: [0.25, 0.6], size: [0.02, 0.05], from: '#ffffff', to: '#ffd8c0', heat: 1.5, cool: 0.8, loop: true, stretch: 1.4 })
  const hitFx = [0, 1, 2].map(() => ({
    snap: spray({ shape: 'spark', n: 360, at: V(0, 0, 0), speed: [3, 18], life: [0.2, 0.9], size: [0.018, 0.05], from: '#ffffff', to: '#ffb43a', heat: 12, cool: 2, drag: 3, gravity: 6, stretch: 2.2 }),
    plume: spray({ shape: 'pixel', n: 190, at: V(0, 0, 0), box: [0.6, 0.6, 0.6], speed: [1.5, 9], life: [1.0, 2.6], size: [0.04, 0.14], from: '#93a9e0', to: '#27315c', heat: 1.1, drag: 2.2, gravity: 1.4, curl: 3.2 }),
    shock: new Shock(),
  }))
  const boom = {
    core: spray({ shape: 'spark', n: 1400, at: SPLASH.clone(), speed: [14, 58], life: [0.35, 1.5], size: [0.02, 0.065], from: '#ffffff', to: '#ffb04a', heat: 13, cool: 2, drag: 2.4, gravity: 4, stretch: 2.6 }),
    feather: spray({ shape: 'pixel', n: 1500, at: SPLASH.clone(), box: [2, 1, 2], speed: [3, 24], dir: V(0, 0.7, 0), cone: 0.85, life: [1.2, 2.6], size: [0.04, 0.12], from: '#ffffff', to: '#ffd9b0', heat: 1.6, cool: 1, drag: 1.7, gravity: 1.5, curl: 3 }),
    water: spray({ shape: 'spark', n: 1300, at: V(0, 0.2, 0), speed: [10, 30], dir: V(0, 0.55, 0), cone: 0.8, life: [0.8, 1.9], size: [0.04, 0.12], from: '#ffffff', to: '#8fd0ff', heat: 2.2, cool: 1, drag: 0.7, gravity: 16, stretch: 1.5 }),
    mist: spray({ shape: 'smoke', n: 80, at: V(0, 0.6, 0), speed: [10, 24], flat: 0.12, life: [0.6, 1.25], size: [0.8, 2.4], from: '#fff4ea', to: '#ffd8d0', heat: 1.6, cool: 1.3, drag: 1.6, curl: 1.4 }),
    wave: new Shock(), wave2: new Shock(),
  }
  const gold = spray({ shape: 'ember', n: 560, at: V(0, 6, -1), box: [16, 12, 9], speed: [0.2, 1.2], dir: V(0, 1, 0), cone: 0.5, life: [1.8, 4.4], size: [0.02, 0.075], from: '#fff6d8', to: '#ffb04a', heat: 5, cool: 1.5, curl: 1.8, loop: true })
  const fall = spray({ shape: 'pixel', n: 260, at: V(0, 8, 0), box: [16, 12, 8], speed: [0.5, 1.3], dir: V(0.2, -1, 0), cone: 0.3, life: [3, 7], size: [0.025, 0.07], from: '#ffffff', to: '#ffe6cc', heat: 1.3, curl: 2.6, loop: true })
  const shocks = [...hitFx.map((b) => b.shock), boom.wave, boom.wave2]
  for (const s of shocks) film.warpScene.add(s.warp), scene.add(s.rim)

  let real = 0, T = 0, hold = 0, boomAt = Infinity, started = false, popped = 0
  let hits: number[] = []
  const tone = new Color(TONE.base), want = new Color(TONE.base), white = new Color(1, 1, 1), c1 = new Color()
  const v1 = V(0, 0, 0), v2 = V(0, 0, 0), box = HANG.clone(), ring = V(0, 0, 0)
  const fly = CARRY.map(() => V(0, 0, 0)), cutAt = CARRY.map(() => V(0, 0, 0))
  const voice = new Voice(['wng-sky', 'wng-pass', 'wng-hit-1', 'wng-hit-2', 'wng-hit-3', 'wng-fall', 'wng-boom', 'wng-after', 'wng-open', 'chord-mythic', 'sigh'])
  const said = new Set<string>()
  const say = (on: boolean, f: string, gain = 1, more: { rate?: number; from?: number; pan?: number; loop?: boolean } = {}, id = f) => {
    if (on && !said.has(id)) said.add(id), voice.play(real, f, gain, more)
  }
  const askAt = () => (hits.length < 3 ? (hits.length ? hits[hits.length - 1]! + 0.5 : INTRO) : hits.length === 3 ? hits[2]! + LAST * 0.6 : Infinity)
  function hit(): boolean {
    if (T < askAt() || hits.length > 3) return false
    hits.push(T)
    if (hits.length <= 3) {
      const i = hits.length - 1, b = hitFx[i]!
      popped = i + 1
      want.set(TONE.hit[i]!)
      // Стрела бьёт в поводок у самых лап.
      cutAt[i]!.copy(fly[i]!).lerp(ring, 0.34)
      c1.copy(want).lerp(white, 0.35)
      b.snap.tint(white, want), b.snap.fire(T + 0.05, cutAt[i]), b.plume.fire(T + 0.06, fly[i])
      b.shock.fire(T + 0.05, cutAt[i]!, 11 + i * 2, 0.6, c1, 0.9)
      hold = 0.03 + i * 0.012
      rig.trauma = Math.min(1, rig.trauma + 0.5 + i * 0.12)
      rig.kick((i === 0 ? -1 : i === 1 ? 1 : 0) * 1.8, 1.6, 3 + i, (i % 2 ? -1 : 1) * 1.1)
    }
    return true
  }
  function begin() {
    T = real = hold = popped = 0
    hits = []
    boomAt = Infinity
    tone.set(TONE.base), want.set(TONE.base)
    all.forEach((s) => s.stop())
    for (const s of [wisps, down]) s.fire(-8)
    aura.fire(1e9), aura2.fire(1e9)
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
    // Поводок лопнул — миг невесомости, потом камнем вниз.
    if (x >= 0 && since < 0) rate = at(x, [[0.1, 1], [0.24, 0.36], [0.46, 0.36], [0.7, 1, E.in2]])
    if (since >= 0) rate = at(since, [[0, 1], [0.2, 1], [0.3, 0.28], [0.4, 0.28], [0.6, 1, E.in2]])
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
    hold = 0.05
    want.set(TONE.last), tone.copy(want)
    const go = T + 0.001
    for (const s of [boom.core, boom.feather, boom.water, boom.mist]) s.fire(go)
    boom.mist.lit(c1.set('#ffb070'), 0.8)
    boom.wave.fire(go, SPLASH, 40, 1, c1.set('#ffe0b0'), 1.1)
    boom.wave2.fire(go + 0.07, SPLASH, 20, 0.65, c1.set('#bfe6ff'), 0.7)
    aura.fire(go + 0.3), aura2.fire(go + 0.42)
    rig.trauma = 1
    voice.play(real, 'wng-boom', 1)
  }
  function speak(since: number) {
    say(T >= 0, 'wng-sky', 0.5, { loop: true })
    say(T > 0.5, 'wng-pass', 0.7, { pan: 0.2 })
    for (let i = 0; i < 3; i++) say(hits[i] !== undefined, 'wng-hit-' + (i + 1), 0.9 + i * 0.04, { pan: [-0.35, 0.35, 0][i] })
    if (hits.length >= 3) {
      const x = T - hits[2]!
      say(x > 0.3, 'wng-fall', 0.9)
      if (x > LAST - 0.08 && boomAt === Infinity && !said.has('hush')) said.add('hush'), voice.quiet(real, 60)
    }
    say(since > 0.4, 'wng-after', 0.7)
    say(since > REVEAL - 0.12, 'wng-open', 0.95)
    say(since > REVEAL - 0.09, 'chord-mythic', 0.9)
    say(since > REVEAL + 0.3, 'sigh', 0.45)
    say(since > 1.3, 'wng-sky', 0.3, { loop: true }, 'sky2')
  }

  function draw(dt: number, dtReal: number) {
    const n = hits.length
    const h = (i: number) => (hits[i] === undefined ? -1 : T - hits[i]!)
    const since = T - boomAt, after = since >= 0
    const x = n >= 3 && !after ? sat(h(2) / LAST) : 0
    let pop = 0
    for (let i = 0; i < 3; i++) if (h(i) >= 0.05) pop = Math.max(pop, Math.exp(-(h(i) - 0.05) * 7))
    tone.lerp(want, 1 - Math.exp(-dtReal * 5))
    const show = ramp(since, REVEAL, REVEAL + 0.25), calm = ramp(since, 0.6, 1.5)
    const drop = ramp(x, 0.1, 1, E.in2), low = after ? 1 : ramp(x, 0.5, 0.95)

    sky.u.uT.value = sea.u.uT.value = T
    sky.u.uWarm.value.set('#ff8a4a').lerp(c1.copy(tone), popped ? 0.25 : 0)
    sky.u.uK.value = after ? mix(1.05, 0.46, calm) : 1 + pop * 0.12
    // В финале солнце садится к воде сбоку, небо за плечами темнеет: читаются и светлые крылья, и чёрные.
    const nimb = ramp(since, 0.8, 1.6)
    sky.u.uSun.value.copy(SUN).lerp(v1.set(-0.5, 0.012, -1), nimb).normalize()
    sky.u.uDeep.value.set('#1c2a78'), sky.u.uPink.value.set('#e0589a').lerp(c1.set('#7a3a9a'), nimb)
    sea.u.uSun.value.copy(sky.u.uSun.value)
    sky.u.uSize.value = mix(0.05, 0.075, nimb)
    sea.u.uRing.value = after ? since : -1
    ;(scene.fog as FogExp2).color.set('#c07898').lerp(c1.set('#d88a7a'), low)
    sea.u.uFog.value.set('#c87a80')
    ;(scene.fog as FogExp2).density = 0.0065
    sunLight.color.set('#ffc08a')
    sunLight.intensity = 3.2 + pop
    sunLight.target.position.copy(after ? SPOT : box)
    sunLight.position.copy(sunLight.target.position).add(v1.set(6, 12, -32))
    fill.color.set('#b8a8ff')
    fill.groundColor.set('#ff9a8a')
    fill.intensity = 0.75 + show * 0.35
    rim.uRimC.value.set('#ffb070').lerp(c1.copy(tone), 0.3)
    rim.uRimK.value = 1.7 + pop * 1.2 + (after ? show * 1.2 : 0)
    rim.uRimD.value.set(0.05, 0.3, -1)
    clouds.mat.emissiveIntensity = 1.2
    clouds.mesh.visible = !(after && since > 0.8)
    front.color.set(after ? '#fff2e2' : '#ffe2d0')
    if (after) front.position.set(SPOT.x + 4.8, SPOT.y + 2.4, SPOT.z + 5.8)
    else front.position.copy(box).add(v1.set(3.2, 2.6, 6.5))
    front.distance = 40
    front.intensity = after ? 130 * show : 40 - at(T, [[1.4, 0], [1.8, 24], [2.3, 24], [2.7, 0]])
    side.color.set('#ff9a5a')
    side.position.copy(after ? SPOT : box).add(v1.set(-5, 1.5, -2))
    side.intensity = after ? 40 * show : 34
    boomLamp.color.set('#ffd09a')
    boomLamp.distance = 80
    boomLamp.position.set(0, 4, 0.6)
    boomLamp.intensity = after ? 900 * Math.exp(-since * 3) : 0
    warm.color.copy(tone)
    warm.position.copy(box).add(v1.set(0, 0.4, 2))
    warm.intensity = after ? 0 : 5 + pop * 30 + x * 26

    /* Сундук: маятник на оставшихся поводках. */
    let ox = 0, oy = 0, tilt = 0
    const swing = (i: number, to: number) => { const k = h(i); return k < 0 ? 0 : to * (1 - Math.exp(-k * 3.4) * Math.cos(k * 6.2)) }
    ox = swing(0, 1.7) - swing(1, 1.5)
    oy = -swing(0, 0.5) - swing(1, 0.9)
    tilt = swing(0, 0.36) - swing(1, 0.3)
    const sway = Math.sin(T * 1.5) * (0.16 + popped * 0.06)
    box.set(HANG.x + ox + sway, HANG.y + oy + Math.sin(T * 2.3) * 0.09, HANG.z)
    if (x > 0) box.set(mix(box.x, 0, ramp(x, 0, 0.5)), mix(box.y, SPLASH.y, drop) + Math.sin(ramp(x, 0, 0.12) * Math.PI) * 0.4, 0)
    ring.copy(box).add(v1.set(-Math.sin(tilt) * 1.1, 1.05, 0))
    coffer.root.visible = !after
    coffer.root.scale.setScalar(2.1 / 16)
    coffer.root.rotation.set(x > 0 ? drop * 7 : -pop * 0.12, -0.24 + sway * 0.4 + x * x * 5, tilt + sway * 0.3 + drop * 3)
    const strain = at(T, [[1.5, 0], [2.1, 0.3], [2.6, 0.08]]) + pop * 0.5 + x * x * 0.8
    coffer.root.position.set(box.x, box.y - 0.95, box.z)
    coffer.pose(Math.max(0, Math.sin(T * 15)) * 0.09 * (0.15 + strain) + x * 0.12, strain * 0.6, T)
    coffer.cracks.k = [0, 0.2, 0.36, 0.5][Math.min(3, popped)]! + x * 0.32
    coffer.cracks.glow = 1.8 + pop * 6 + x * 4 + Math.sin(T * 10) * 0.5
    coffer.cracks.tone.set('#ffd27a').lerp(c1.copy(tone), 0.3)
    glow.mesh.visible = !after
    glow.mesh.position.copy(box)
    glow.u.uT.value = T, glow.u.uC.value.set('#ffb860'), (glow.u.uK.value = 0.05 + pop * 0.25 + drop * 0.55)

    /* Фантомы и поводки. */
    flock.forEach((p, i) => {
      const gone = h(i) - 0.05, away = Math.max(0, gone)
      v1.copy(HANG).add(CARRY[i]!)
      v1.x += Math.sin(T * 0.9 + i * 2) * 0.35 + ox * 0.35
      v1.y += Math.sin(T * 1.3 + i * 1.7) * 0.3
      const s = i === 0 ? -1 : i === 1 ? 1 : 0.35
      if (away > 0) v1.add(v2.set(s * (4 * away + 13 * away * away), 3.5 * away + 5 * away * away, -4 * away - 9 * away * away))
      p.root.position.copy(v1)
      fly[i]!.copy(v1).add(v2.set(0, -0.62, 0.2))
      p.root.rotation.set(-0.12 - Math.min(0.6, away * 0.8), away > 0 ? Math.PI * 0.9 * Math.min(1, away * 2) * (s || 1) : Math.sin(T * 0.7 + i) * 0.12 + (i === 0 ? 0.18 : i === 1 ? -0.18 : 0), s * -Math.min(0.7, away * 1.4))
      p.root.visible = !after && away < 2.2
      p.fly(T + i * 0.7, (away > 0 ? 1 : 0.15) + pop * 0.2)
      const l = leads[i]!
      l.mesh.visible = !after && away < 1.4
      if (away > 0) l.span(fly[i]!, v2.copy(fly[i]!).add(ring).multiplyScalar(0.5).lerp(fly[i]!, Math.min(1, 0.3 + away * 0.6)).add(v1.set(Math.sin(T * 17) * 0.5, -0.6, 0)))
      else l.span(fly[i]!, ring)
    })
    const lh = n ? h(Math.min(3, n) - 1) : -1
    const shot = lh >= 0 && lh < 0.09 && n <= 3
    arrow.mesh.visible = shot
    if (shot) {
      const k = sat(lh / 0.06)
      v1.copy(rig.pos).add(v2.set(1, -0.9, -1.4))
      v2.copy(v1).lerp(cutAt[n - 1]!, E.out2(k))
      arrow.span(v1.lerp(cutAt[n - 1]!, Math.max(0, k - 0.45)), v2)
      arrow.u.uC.value.set('#fff0c0'), (arrow.u.uK.value = 5), (arrow.u.uT.value = T)
    }

    /* Взрыв и крылья из света. */
    blaze.mesh.visible = after && since < 1.3
    blaze.u.uT.value = T * 2, blaze.u.uC.value.set('#ffa040'), (blaze.u.uK.value = after ? 0.9 * Math.exp(-since * 4) : 0)
    pillar.mesh.visible = after && since < 1.7
    pillar.mesh.scale.x = pillar.mesh.scale.z = Math.max(0.01, at(since, [[0, 0.2], [0.1, 2.6, E.out3], [0.7, 1.5], [1.7, 0.01, E.in2]]))
    pillar.u.uT.value = T * 0.6, pillar.u.uC.value.set('#ffc070'), (pillar.u.uK.value = 1.1 * (1 - ramp(since, 0.8, 1.7)))
    for (const [a, z, y] of [[aura, -6.5, 1.1], [aura2, -4.5, 0.5]] as const) {
      a.mesh.position.set(star.root.position.x * (1 - z / 6.2), SPOT.y + y, z)
      a.u.uFall.value = 0.1
      a.u.uK.value = after ? mix(1.1, 0.13, ramp(since, REVEAL, REVEAL + 0.7)) + Math.sin(T * 2.2) * 0.04 : 0
      a.mesh.scale.y = 1 + Math.sin(T * 1.6) * 0.03
    }

    star.root.visible = since > 0.6
    const up = ramp(since, 0.6, REVEAL - 0.05, E.out3)
    const turn = ramp(since, NAME + 0.55, NAME + 3.1, E.io), beat = ramp(since, NAME + 1.1, NAME + 1.5) * (1 - ramp(since, NAME + 2.5, NAME + 3.1))
    star.root.position.set(SPOT.x + mix(0, -1.55, ramp(since, NAME - 0.35, NAME + 0.4)), mix(-2.6, SPOT.y, up) + Math.sin(T * 1.8) * 0.08 + beat * 0.16, SPOT.z)
    star.root.rotation.y = mix(-0.8, 0.08, up) + turn * Math.PI * 2 + Math.sin((since - NAME - 3.1) * 0.9) * 0.22 * ramp(since, NAME + 3.1, NAME + 3.6)
    star.u.uFlap.value = since < REVEAL - 0.12 ? -0.9 : at(since, [[REVEAL - 0.12, -0.9], [REVEAL + 0.18, 0.7, E.back], [REVEAL + 0.62, 0.3]]) + Math.sin((since - REVEAL) * 3) * (0.12 + beat * 0.26) * ramp(since, REVEAL + 0.5, REVEAL + 1)
    star.u.uGain.value = 1.3
    star.u.uSheen.value = -0.4 + ((since - REVEAL - 0.2) % 3) * 2.8
    star.u.uThruC.value.set('#ff9a5a')
    star.u.uThru.value = show * 0.22
    star.pose(at(since, [[0.6, 1], [REVEAL, 0.7], [REVEAL + 0.35, 0.1]]), since > REVEAL ? 1 : 0)
    star.update(dt)

    if (x > 0.16) rush.fire(-4, v1.copy(box)), (rush.alpha = ramp(x, 0.16, 0.5) * 0.9)
    else rush.stop()
    wisps.alpha = after ? 0 : 0.16
    down.alpha = after ? 0 : 0.9 * (1 - drop)
    if (after) gold.fire(boomAt - 3), fall.fire(boomAt - 3)
    gold.alpha = show, fall.alpha = ramp(since, 0.6, 1.6)
    all.forEach((s) => s.update(T))
    shocks.forEach((s) => s.update(T))
    aura.update(T), aura2.update(T)

    camera(x, drop, since, after)

    film.sun.copy(after && since < 0.9 ? v1.copy(SPLASH) : v1.copy(rig.pos).addScaledVector(sky.u.uSun.value, 200))
    film.rayTone.set('#ffd0a0')
    look.rays = after ? mix(1.0, 0.55, calm) : 0.55 + pop * 0.3
    look.bloom = 0.11 + pop * 0.06 + (after ? 0.05 * Math.exp(-since * 2) : 0)
    look.streak = 0.06 + pop * 0.18 + (after ? 0.2 * Math.exp(-since * 2) : 0) + show * 0.02
    look.exposure = after ? at(since, [[0, 0.7], [0.07, 0.92], [REVEAL - 0.1, 0.72], [REVEAL + 0.08, 1.05], [REVEAL + 0.5, 0.92]]) : at(T, [[0, 0.2], [0.5, 0.95]])
    look.flash = 0
    look.ca = pop * 0.012 + (after ? 0.02 * Math.exp(-since * 2.4) : drop * 0.01)
    look.vig = 0.55
    look.con = 0.34
    look.sat = 1.08
    look.black = at(real, [[0, 1], [0.35, 0]])
    film.lift.set('#2a1440').multiplyScalar(0.3)
    S.draw(T, dtReal)
  }

  function camera(x: number, drop: number, since: number, after: boolean) {
    // Из-за облачной башни, под крылом фантома, крупно на замок, назад — весь караван.
    const p = v1.set(at(T, [[0, -17], [0.95, -6.8], [1.75, 0.95], [2.2, 0.85], [INTRO, 0.5]]), at(T, [[0, 64], [0.95, 66.2], [1.75, 60.3], [2.2, 60.35], [INTRO, 58.6]]), at(T, [[0, 30], [0.95, 13], [1.75, 4.9, E.out3], [2.2, 4.6], [INTRO, 14.6, E.io]]))
    const l = v2.set(at(T, [[0, 2], [1.6, 0]]), at(T, [[0, 61.5], [1.0, 63], [1.75, 60], [2.2, 60], [INTRO, 63.4]]), at(T, [[0, -8], [1.75, 0], [INTRO, -1.5]]))
    rig.fov = at(T, [[0, 60], [0.95, 58], [1.75, 38], [2.2, 36], [INTRO, 50]])
    rig.roll = at(T, [[0, -0.2], [0.95, 0.12], [1.75, 0]])
    const idle = Math.max(0, T - INTRO)
    if (!rig.still) (p.x += Math.sin(idle * 0.55) * 0.9), (p.z -= Math.min(1.2, idle * 0.2))
    if (x > 0) {
      // Нырок: сначала провал под ногами, потом летим сверху вслед, крутясь, и у воды камера обгоняет.
      const b = ramp(x, 0.04, 0.34, E.io), f = ramp(x, 0.7, 1, E.io)
      const a = 0.5 + x * 2.2
      const dive = new Vector3(box.x + Math.sin(a) * (3.4 + f * 9), box.y + mix(6.4, 5.2, x), box.z + Math.cos(a) * (3.4 + f * 9) + f * 5)
      p.lerp(dive, b).lerp(new Vector3(1.2, Math.max(2.6, box.y * 0.18 + 2.2), 11.5), f)
      l.lerp(new Vector3(box.x, box.y - 1.4, box.z), ramp(x, 0, 0.2))
      rig.fov = mix(mix(rig.fov, 78, b), 62, f)
      rig.roll = mix(0, 0.34, b) * (1 - f) + drop * 0.1
      rig.trauma = Math.max(rig.trauma, ramp(x, 0.3, 0.9) * 0.36)
    }
    if (after) {
      const b = E.out5(sat(since / 1.2)), e = ramp(since, 0.6, 1.5, E.io)
      p.set(mix(1.2, -2.6, b), mix(2.6, 7.4, b), mix(11.5, 25, b)).lerp(new Vector3(0.35 + (rig.still ? 0 : Math.sin(T * 0.25) * 0.3), SPOT.y - 0.3, SPOT.z + mix(5.6, 6.2, ramp(since, NAME - 0.4, NAME + 0.6)) - (rig.still ? 0 : ramp(since, 3.6, 9) * 0.5)), e)
      l.set(0, mix(1.8, 4.6, b), 0).lerp(new Vector3(0.05, SPOT.y + 0.08, 0), e)
      rig.fov = mix(at(since, [[0, 66], [0.8, 54]]), 42, e)
      rig.roll = at(since, [[0, 0.06], [0.45, -0.2, E.out3], [1.5, 0]])
    }
    rig.pos.copy(p)
    rig.look.copy(l)
  }

  const ready = Promise.all([Promise.race([star.load('FALLEN_ANGEL_WINGS', 'WINGS'), new Promise((ok) => setTimeout(ok, 8000))]), voice.ready]).then(() => S.warm())
  return {
    stage: S, hero: star, since: () => T - boomAt,
    focus: () => (T - boomAt > 0.7 ? star.root.position : box),
    step, hit, cues: voice.log, ready,
    asks: () => boomAt === Infinity && T >= askAt() && hits.length <= 3,
    named: () => sat((T - boomAt - NAME) / 0.22),
    resize: (w, hh, r) => S.resize(w, hh, r),
    restart: begin,
    time: () => real,
    over: () => T - boomAt > 5.5,
  }
}
