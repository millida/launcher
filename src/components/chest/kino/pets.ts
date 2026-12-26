import { Color, FogExp2, Vector3 } from 'three'
import { Coffer } from './coffer'
import type { Show } from './end'
import { BREEDS, Critter, glade, Peek, Tufts } from './glade'
import { Isle } from './isle'
import { at, E, mix, ramp, sat } from './keys'
import { Sparks, type Spray } from './sparks'
import { Blaze, rim, Shock, Stage } from './stage'
import { Voice } from './voice'
import { Star } from './wearer'
import { AuroraSky } from './worlds'

/**
 * Питомцы. Ночная поляна, светлячки, ящик под ленточкой — и внутри кто-то есть. Каждый удар его дразнит: высунулся нос,
 * потом две лапы, потом из темноты смотрит дюжина глаз. Крышку выбивает, и вся стая несётся мимо камеры. Пыль осела —
 * на пень спрыгивает герой, звери сбегаются и садятся вокруг, за ними огромная луна.
 */
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const INTRO = 2.7
const LAST = 1.9
const REVEAL = 1.5
const NAME = 3.3
/** Питомца показываем крупно до имени: подъехали, посветили, отъехали. */
const CLOSE = [REVEAL + 0.22, REVEAL + 0.62, NAME - 0.5, NAME + 0.3] as const
const CRATE = V(0, 0.5, 0)
const SIZE = 2.6 / 16
/** Середина героя, когда он стоит на земле. */
const SPOT = V(0, 2.02, 0)
const TONE = { base: '#ffcf6a', hit: ['#ffd24a', '#ffa94a', '#a8ff6a'], last: '#ffe2a0' }
const PACK = ['fox', 'pup', 'rabbit', 'wolf', 'cat', 'chick', 'fox', 'rabbit', 'pup', 'wolf', 'chick', 'cat', 'rabbit', 'fox', 'chick', 'pup'] as const

export function petsShow(canvas: HTMLCanvasElement): Show {
  const S = new Stage(canvas)
  const { scene, rig, film, key: moon, fill, lamps } = S
  const look = film.look
  const sky = new AuroraSky()
  sky.u.uA.value.set('#1f7a6a'), sky.u.uB.value.set('#2a4a9a')
  scene.add(sky.mesh)
  const g = glade()
  const land = new Isle(g.blocks)
  scene.add(land.mesh)
  const grass = new Tufts(g.tufts)
  scene.add(grass.mesh)
  const coffer = new Coffer('pets')
  coffer.root.scale.setScalar(SIZE)
  // Внутри темно: светится только то, что смотрит оттуда.
  coffer.mats.forEach((m) => (m.emissiveIntensity = 0.25))
  scene.add(coffer.root)
  const peek = new Peek(0.15)
  scene.add(peek.root)
  const pack = PACK.map((k, i) => {
    const c = new Critter(BREEDS[k]!, 0.075 + (i % 3) * 0.006, i + 1)
    scene.add(c.root)
    return c
  })
  const inside = new Blaze(3.4), burst = new Blaze(12)
  burst.mesh.position.set(0, 2.4, 0)
  scene.add(inside.mesh, burst.mesh)
  const star = new Star(3.0)
  star.root.visible = false
  scene.add(star.root)
  S.reflect(sky.mesh, [{ at: V(6, 7, 9), color: '#ffe0a8', k: 14, size: 2.6 }, { at: V(-9, 5, 7), color: '#7ad8c0', k: 9, size: 2.6 }, { at: V(0, 7, -13), color: '#bfe0ff', k: 16, size: 4.5 }, { at: V(2, -4, 8), color: '#3a6a3a', k: 6, size: 4 }])
  moon.position.set(-10, 17, -14)
  moon.color.set('#b8d4ff')
  const c = moon.shadow.camera
  c.left = c.bottom = -18
  c.right = c.top = 18
  c.updateProjectionMatrix()
  const front = lamps[0]!, core = lamps[1]!, shroomA = lamps[2]!, back = lamps[3]!

  const all: Sparks[] = []
  let seed = 171
  const spray = (s: Spray) => {
    const x = new Sparks(s, seed++)
    all.push(x)
    scene.add(x.mesh)
    return x
  }
  const flies = spray({ shape: 'ember', n: 260, at: V(0, 2.6, -1), box: [32, 5, 28], speed: [0.1, 0.6], life: [3, 7], size: [0.03, 0.085], from: '#e8ff8a', to: '#9aff4a', heat: 5, cool: 2.6, curl: 3.4, loop: true })
  const dustmote = spray({ shape: 'ember', n: 420, at: V(0, 4, -3), box: [30, 9, 24], speed: [0.05, 0.3], life: [4, 9], size: [0.01, 0.026], from: '#cfe8ff', to: '#7ab0a8', heat: 1.6, curl: 1.4, loop: true })
  const mist = spray({ shape: 'smoke', n: 40, at: V(0, 0.9, -4), box: [36, 1.2, 28], speed: [0.1, 0.45], flat: 0, life: [9, 16], size: [2.4, 6], from: '#3a5a8a', to: '#16244a', loop: true, alpha: 0.18 })
  const hitFx = [0, 1, 2].map(() => ({
    chips: spray({ shape: 'pixel', n: 240, at: V(0, 1.9, 1.2), speed: [2, 11], dir: V(0, 0.6, 1), cone: 0.9, life: [0.5, 1.5], size: [0.03, 0.1], from: '#d8a868', to: '#6a4322', heat: 1.1, drag: 1.4, gravity: 10 }),
    glint: spray({ shape: 'spark', n: 300, at: V(0, 2, 1.3), speed: [3, 16], dir: V(0, 0.5, 1), cone: 0.9, life: [0.25, 0.9], size: [0.016, 0.045], from: '#fff6d0', to: '#ffb43a', heat: 10, cool: 2, drag: 3, gravity: 6, stretch: 2.1 }),
    leaf: spray({ shape: 'pixel', n: 150, at: V(0, 0.8, 0), box: [3, 0.3, 3], speed: [2, 8], flat: 0.5, life: [0.9, 2.2], size: [0.05, 0.12], from: '#74b256', to: '#2c5c2c', heat: 1, drag: 1.8, gravity: 2.4, curl: 2.6 }),
    shock: new Shock(),
  }))
  const boom = {
    glint: spray({ shape: 'spark', n: 1000, at: V(0, 2.2, 0), speed: [8, 40], life: [0.3, 1.2], size: [0.02, 0.06], from: '#fff2c0', to: '#ffa02a', heat: 10, cool: 2, drag: 2.6, gravity: 6, stretch: 2.3 }),
    wood: spray({ shape: 'pixel', n: 620, at: V(0, 1.8, 0), box: [2, 2, 2], speed: [4, 20], dir: V(0, 0.8, 0.3), cone: 0.9, life: [0.8, 2.2], size: [0.05, 0.18], from: '#c89058', to: '#5a3c26', heat: 1.1, drag: 0.9, gravity: 11 }),
    leaf: spray({ shape: 'pixel', n: 900, at: V(0, 0.9, 0), box: [5, 0.5, 5], speed: [5, 19], flat: 0.6, life: [1.2, 3.4], size: [0.05, 0.14], from: '#8fd06a', to: '#2c5c2c', heat: 1.1, drag: 1.7, gravity: 2, curl: 3.4 }),
    dust: spray({ shape: 'smoke', n: 26, at: V(0, 0.8, 0), speed: [6, 16], flat: 0.08, life: [0.5, 1.4], size: [0.7, 2], from: '#f0dcae', to: '#c8b088', drag: 2, curl: 1.4 }),
    wave: new Shock(), wave2: new Shock(),
  }
  const trot = spray({ shape: 'smoke', n: 20, at: V(0, 0.7, 5), box: [9, 0.3, 12], speed: [0.6, 2.4], flat: 0.4, life: [0.5, 1.2], over: 0.8, size: [0.35, 0.95], from: '#d8d0a8', to: '#7a8a66', drag: 2, curl: 1.2 })
  const thud = spray({ shape: 'smoke', n: 18, at: V(0, 0.6, 0), speed: [4, 10], flat: 0.06, life: [0.35, 0.9], size: [0.35, 0.9], from: '#e8e0b8', to: '#8aa070', drag: 2.4, curl: 0.8 })
  const swirl = spray({ shape: 'ember', n: 460, at: V(0, 3.4, -1.4), box: [13, 7, 6], speed: [0.15, 0.9], dir: V(0, 1, 0), cone: 0.6, life: [2, 5], size: [0.022, 0.075], from: '#f0ffa8', to: '#a8ff4a', heat: 5.5, cool: 2, curl: 2.4, swirl: 0.12, loop: true })
  const shocks = [...hitFx.map((b) => b.shock), boom.wave, boom.wave2]
  for (const s of shocks) film.warpScene.add(s.warp), scene.add(s.rim)

  let real = 0, T = 0, hold = 0, boomAt = Infinity, started = false, popped = 0, landed = false
  let hits: number[] = []
  const tone = new Color(TONE.base), want = new Color(TONE.base), white = new Color(1, 1, 1), c1 = new Color()
  const v1 = V(0, 0, 0), v2 = V(0, 0, 0)
  const moonFrom = sky.u.uMoon.value.clone()
  const voice = new Voice(['pet-night', 'pet-scratch', 'pet-hit-1', 'pet-hit-2', 'pet-hit-3', 'pet-rattle', 'pet-boom', 'pet-run', 'pet-land', 'chord-legendary', 'sigh'])
  const said = new Set<string>()
  const say = (on: boolean, f: string, gain = 1, more: { rate?: number; from?: number; pan?: number; loop?: boolean } = {}, id = f) => {
    if (on && !said.has(id)) said.add(id), voice.play(real, f, gain, more)
  }
  const askAt = () => (hits.length < 3 ? (hits.length ? hits[hits.length - 1]! + 0.55 : INTRO) : hits.length === 3 ? hits[2]! + LAST * 0.7 : Infinity)
  function hit(): boolean {
    if (T < askAt() || hits.length > 3) return false
    hits.push(T)
    if (hits.length <= 3) {
      const i = hits.length - 1, b = hitFx[i]!
      popped = i + 1
      want.set(TONE.hit[i]!)
      for (const s of [b.chips, b.glint, b.leaf]) s.fire(T)
      b.shock.fire(T, v1.set(0, 2, 1.2), 9 + i * 2, 0.6, c1.copy(want).lerp(white, 0.4), 0.8)
      hold = 0.035 + i * 0.01
      rig.trauma = Math.min(1, rig.trauma + 0.5 + i * 0.1)
      rig.kick((i % 2 ? 1 : -1) * 1.3, 0.7, 3.8 + i, (i % 2 ? -1 : 1) * 0.9)
    }
    return true
  }
  function begin() {
    T = real = hold = popped = 0
    hits = []
    boomAt = Infinity
    landed = false
    tone.set(TONE.base), want.set(TONE.base)
    all.forEach((s) => s.stop())
    for (const s of [flies, dustmote, mist]) s.fire(-9)
    coffer.root.visible = peek.root.visible = true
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
    // Стая у самой камеры: время вязнет, успеваешь разглядеть каждого.
    if (since >= 0) rate = at(since, [[0, 1], [0.3, 1], [0.4, 0.3], [0.62, 0.3], [0.82, 1, E.in2]])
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
    hold = 0.04
    want.set(TONE.last), tone.copy(want)
    const go = T + 0.001
    for (const s of [boom.glint, boom.wood, boom.leaf, boom.dust]) s.fire(go)
    trot.fire(go + 0.2)
    boom.wave.fire(go, v1.set(0, 2, 0), 30, 0.9, c1.set('#ffe0a0'), 1)
    boom.wave2.fire(go + 0.07, v1, 15, 0.6, c1.set('#d8ffb0'), 0.6)
    rig.trauma = 0.9
    voice.play(real, 'pet-boom', 1)
  }
  function speak(since: number) {
    say(T >= 0, 'pet-night', 0.55, { loop: true })
    say(T > 1.3, 'pet-scratch', 0.6)
    for (let i = 0; i < 3; i++) say(hits[i] !== undefined, 'pet-hit-' + (i + 1), 0.9 + i * 0.03)
    if (hits.length >= 3) {
      const x = T - hits[2]!
      say(x > 0.42, 'pet-rattle', 0.85)
      if (x > LAST - 0.08 && boomAt === Infinity && !said.has('hush')) said.add('hush'), voice.quiet(real, 60)
    }
    say(since > 0.1, 'pet-run', 0.9)
    say(since > REVEAL, 'pet-land', 0.95)
    say(since > REVEAL - 0.05, 'chord-legendary', 0.9)
    say(since > REVEAL + 0.5, 'sigh', 0.4)
    say(since > 1.4, 'pet-night', 0.45, { loop: true }, 'night2')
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

    sky.u.uT.value = T
    sky.u.uK.value = 0.3
    // Луна к финалу поднимается за спину героя.
    const nimb = ramp(since, 0.8, 1.5)
    sky.u.uMoon.value.copy(moonFrom)
    if (nimb > 0) sky.u.uMoon.value.lerp(v1.set(star.root.position.x * 0.6, 3.6, 0).sub(rig.pos).normalize(), nimb).normalize()
    sky.u.uMoonR.value = mix(0.07, 0.24, nimb)
    ;(scene.fog as FogExp2).color.set('#122640')
    ;(scene.fog as FogExp2).density = 0.017
    moon.intensity = 2.7
    fill.color.set('#6f9ae0')
    fill.groundColor.set('#2a3a5a')
    fill.intensity = 0.6 + show * 0.35
    rim.uRimC.value.set('#a8d8ff').lerp(c1.copy(tone), popped ? 0.25 : 0)
    rim.uRimK.value = 1.4 + pop * 0.9 + (after ? show * 1.1 : 0)
    rim.uRimD.value.set(after ? 0 : -0.3, 0.45, -1)
    land.mat.emissiveIntensity = 2 + Math.sin(T * 1.6) * 0.3 + pop
    land.u.uWaveR.value = after ? since * 18 : n ? h(Math.min(3, n) - 1) * 12 : 0
    land.u.uWaveK.value = after ? 0.8 * Math.exp(-since * 2.4) : n ? 0.12 * Math.exp(-h(Math.min(3, n) - 1) * 3) : 0
    grass.u.uT.value = T
    grass.u.uR.value = after ? since * 16 : n ? h(Math.min(3, n) - 1) * 11 : -1
    grass.u.uK.value = after ? 1.2 * Math.exp(-since * 1.4) : n ? 0.7 * Math.exp(-h(Math.min(3, n) - 1) * 2.4) : 0
    front.color.set(after ? '#fff0dc' : '#ffdcae')
    if (after) front.position.set(4.6, 4.8, 5.8)
    else front.position.set(3, 3.6, 6.4)
    front.distance = 34
    front.intensity = after ? 50 + 175 * show : 105
    shroomA.color.set('#4affd8')
    shroomA.position.set(4.6, 4.6, -1)
    shroomA.distance = 14
    shroomA.intensity = 26 + Math.sin(T * 1.3) * 4
    back.color.set('#4affd8')
    back.position.set(-4, 5, -5)
    back.distance = 16
    back.intensity = 26

    /* Ящик и тот, кто внутри. */
    const lh = n ? h(Math.min(3, n) - 1) : -1
    const jolt = lh >= 0 ? Math.exp(-lh * 5) * Math.sin(lh * 30) : 0
    const open = [0, 0.3, 0.52, 0.72]
    const lid = popped ? mix(open[popped - 1]!, open[popped]!, ramp(lh, 0.12, 0.34, E.back)) : at(T, [[1.55, 0], [1.66, 0.1], [1.78, 0.01], [2.0, 0.01], [2.08, 0.13], [2.22, 0]])
    // Захлопнулся перед взрывом: собрались с силами — и вышибли крышку.
    const shut = ramp(x, 0.34, 0.42, E.in2)
    const bulge = x > 0.42 ? (0.5 + 0.5 * Math.sin(T * mix(18, 46, x))) * ramp(x, 0.42, 1) : 0
    const strain = at(T, [[1.4, 0], [1.6, 0.5], [2.2, 0.4], [2.6, 0.06]]) + pop * 0.4 + ramp(x, 0.42, 1) * 1.1
    const leap = Math.abs(Math.sin(T * 13)) * ramp(x, 0.5, 1) * 0.35
    coffer.root.visible = !after
    coffer.root.scale.set(SIZE * (1 + bulge * 0.05), SIZE * (1 - bulge * 0.04 + leap * 0.1), SIZE * (1 + bulge * 0.05))
    coffer.root.position.set(CRATE.x + jolt * 0.1, CRATE.y + leap, CRATE.z - pop * 0.22)
    coffer.root.rotation.set(-pop * 0.1, -0.3 + Math.sin(T * 0.7) * 0.02 + jolt * 0.06, jolt * 0.06 + Math.sin(T * 27) * 0.06 * ramp(x, 0.42, 1))
    coffer.pose(lid * (1 - shut) + bulge * 0.12, strain * 0.7, T)
    coffer.cracks.k = ramp(x, 0.4, 1) * 0.6
    coffer.cracks.glow = 1.4 + pop * 4 + x * 4
    coffer.cracks.tone.set('#ffd27a')
    const wide = lid * (1 - shut)
    inside.mesh.visible = !after && wide > 0.03
    inside.mesh.position.set(0, 2.35, 0.5)
    inside.u.uT.value = T, inside.u.uC.value.set('#ffb84a'), (inside.u.uK.value = popped >= 3 ? 0 : wide * 0.1)
    core.color.copy(tone)
    core.position.set(0, after ? 2.6 : 1.55, after ? 1 : 0.1)
    // В развязке этот же свет светит на питомца, где бы герой ни стоял.
    if (after && since > REVEAL) core.color.set('#fff0d8'), core.position.set(star.root.position.x + 1.5, 4.9, 2.7)
    core.distance = after ? 50 : 18
    core.intensity = after ? 420 * Math.exp(-since * 3) + 15 * show : (popped >= 3 ? 0.6 : 1) * wide * 26 + pop * 10 + ramp(x, 0.5, 1) * 26
    peek.root.visible = !after
    peek.root.position.copy(coffer.root.position).add(v1.set(0, 1.6, 0.8))
    peek.root.rotation.y = coffer.root.rotation.y
    const nose = (popped >= 1 ? ramp(h(0), 0.22, 0.42, E.back) : 0) * (popped >= 3 ? 1 - ramp(h(2), 0, 0.12) : 1)
    const sniff = Math.sin(T * 13) * Math.max(0, Math.sin(T * 1.9)) * 0.5
    peek.bones.nose!.position.set(Math.sin(T * 0.9) * 1.1, 1.3 + sniff * 0.5, mix(-9, 2.8, nose))
    peek.bones.nose!.rotation.set(-0.12 + sniff * 0.06, Math.sin(T * 0.9) * 0.16, 0)
    peek.bones.nose!.visible = nose > 0.01
    const grip = (popped >= 2 ? ramp(h(1), 0.2, 0.4, E.back) : 0) * (1 - shut)
    ;(['pawL', 'pawR'] as const).forEach((p, i) => {
      const b = peek.bones[p]!
      b.visible = grip > 0.01
      b.position.set((i ? 1 : -1) * 4.7, 0.9 + Math.max(0, Math.sin(T * 7 + i * 3)) * 0.6, mix(-8, 2.0, grip))
      b.rotation.set(0.5, 0, 0)
    })
    const eyes = (popped >= 3 ? ramp(h(2), 0.14, 0.24) : 0) * (1 - shut)
    // Моргают вразнобой.
    peek.bones.eyes!.visible = eyes > 0.02
    peek.bones.eyes!.position.set(0, 1.5, -1.6)
    peek.bones.eyes!.scale.set(1, Math.max(0.08, eyes * (Math.sin(T * 9) > 0.93 ? 0.1 : 1)), 1)
    peek.glow = 2.2
    peek.warm = 0.35

    /* Стая: из ящика веером, мимо камеры, а потом садится вокруг героя. */
    pack.forEach((p, i) => {
      const q = since - i * 0.028
      p.root.visible = after && q > 0
      if (!p.root.visible) return
      const side = i % 2 ? 1 : -1, lane = side * (0.7 + ((i * 7) % 8) * 0.34), speed = 13 + ((i * 5) % 4) * 1.1
      const back_ = 0.95 + (i % 5) * 0.05
      if (since < back_) {
        const d = q * speed, jump = Math.sin(Math.min(1, q * 2.4) * Math.PI) * (1.3 + (i % 3) * 0.5)
        p.root.position.set(lane * (0.35 + d * 0.17), 0.5 + (q < 0.42 ? jump + (1 - Math.min(1, q * 2.4)) * 1.2 : 0), d)
        p.root.rotation.set(0, side * 0.1 + lane * 0.05, 0)
        p.pose(T * 21 + i, 1, 0)
      } else {
        const a = ((i + 0.5) / pack.length) * Math.PI * 1.5 - Math.PI * 0.75, r = 3.3 + (i % 3) * 0.95
        const seat = v2.set(Math.sin(a) * r * 1.15, 0.5, -Math.cos(a) * r * 0.8 - 0.1), k = ramp(since, back_, back_ + 0.75, E.out2)
        v1.set(Math.sign(seat.x || 1) * 11, 0.5, seat.z + 2)
        p.root.position.copy(v1).lerp(seat, k)
        const run = 1 - ramp(since, back_ + 0.55, back_ + 0.85), glad = Math.max(0, Math.sin((since - REVEAL) * 9 + i * 1.7)) * Math.exp(-Math.max(0, since - REVEAL - 0.1) * 1.6) * (since > REVEAL ? 1 : 0)
        p.root.position.y += glad * 0.55
        const dir = Math.atan2(seat.x - v1.x, seat.z - v1.z), face = Math.atan2(star.root.position.x - seat.x, 0.8 - seat.z)
        p.root.rotation.set(0, mix(dir, face, 1 - run), 0)
        p.pose(T * (run > 0.1 ? 19 : 7) + i * 2, run, 1 - run, 1)
      }
    })

    burst.mesh.visible = after && since < 1
    burst.u.uT.value = T * 2, burst.u.uC.value.set('#ffb03a'), (burst.u.uK.value = after ? 0.55 * Math.exp(-since * 5) : 0)

    /* Герой прыгает на середину поляны. */
    if (since > REVEAL && !landed) {
      landed = true
      thud.fire(T)
      rig.trauma = 0.45, rig.kick(0, -2.6, 0.6, 0)
    }
    star.root.visible = since > 0.85
    const air = sat((since - 0.85) / (REVEAL - 0.85))
    const turn = ramp(since, NAME + 0.55, NAME + 3.1, E.io)
    const squash = since > REVEAL ? Math.exp(-(since - REVEAL) * 9) * Math.sin((since - REVEAL) * 26) : 0
    // На съёмке размером героя правит запись: он не должен попасть в кадр.
    if (!rig.still) star.root.scale.set(1 + squash * 0.08, 1 - squash * 0.12, 1 + squash * 0.08)
    star.root.position.set(SPOT.x + mix(0, -1.5, ramp(since, NAME - 0.35, NAME + 0.4)), SPOT.y + (1 - air * air) * 7.5, mix(-2, SPOT.z, air))
    star.root.rotation.y = mix(-2.4, 0.08, E.out2(air)) + turn * Math.PI * 2 + Math.sin((since - NAME - 3.1) * 0.9) * 0.2 * ramp(since, NAME + 3.1, NAME + 3.6)
    star.u.uFlap.value = Math.sin(since * 3) * 0.1
    star.u.uGain.value = 1.3
    star.u.uSheen.value = -9
    star.u.uThruC.value.set('#d8ffb0')
    star.u.uThru.value = 0
    star.pose(at(since, [[0.85, 0.8], [REVEAL, 0.5], [REVEAL + 0.3, 0.08], [REVEAL + 0.9, 0.08]]), since > 1.2 ? 1 : 0)
    star.update(dt)
    if (after) swirl.fire(boomAt - 3)
    swirl.alpha = ramp(since, 1.2, 2.2)
    all.forEach((s) => s.update(T))
    shocks.forEach((s) => s.update(T))

    camera(x, since, after)

    film.sun.copy(v1.copy(rig.pos).addScaledVector(sky.u.uMoon.value, 200))
    film.rayTone.set('#bfe0ff')
    look.rays = after ? mix(0.7, 0.5, calm) : 0.6 + pop * 0.2
    look.bloom = 0.13 + pop * 0.06 + (after ? 0.05 * Math.exp(-since * 2) : 0)
    look.streak = 0.05 + pop * 0.14 + (after ? 0.16 * Math.exp(-since * 2.4) : 0)
    look.exposure = after ? at(since, [[0, 0.9], [0.08, 1.05], [REVEAL - 0.1, 0.95], [REVEAL + 0.4, 1.05]]) : at(T, [[0, 0.2], [0.5, 1.1]])
    look.flash = 0
    look.ca = pop * 0.012 + (after ? 0.018 * Math.exp(-since * 2.4) : 0)
    look.vig = 0.6
    look.con = 0.32
    look.sat = 1.1
    look.black = at(real, [[0, 1], [0.35, 0]])
    film.lift.set('#0a1a38').multiplyScalar(0.4)
    S.draw(T, dtReal)
  }

  function camera(x: number, since: number, after: boolean) {
    // Сквозь траву у самой земли, вверх к замку — он дёргается, — назад.
    const p = v1.set(at(T, [[0, -3.2], [0.95, -2.2], [1.7, 0.95], [2.25, 0.85], [INTRO, 0.35]]), at(T, [[0, 1.25], [0.95, 1.35], [1.7, 2.1], [2.25, 2.15], [INTRO, 1.9]]), at(T, [[0, 17], [0.95, 10], [1.7, 4.7, E.out3], [2.25, 4.4], [INTRO, 8.4, E.io]]))
    const l = v2.set(at(T, [[0, -1.5], [1.6, 0]]), at(T, [[0, 2.4], [1.0, 2.2], [1.7, 1.75], [2.25, 1.75], [INTRO, 2.75]]), 0)
    rig.fov = at(T, [[0, 58], [0.95, 54], [1.7, 38], [2.25, 36], [INTRO, 45]])
    rig.roll = at(T, [[0, 0.12], [0.95, -0.06], [1.7, 0]])
    const idle = Math.max(0, T - INTRO)
    if (!rig.still) (p.x += Math.sin(idle * 0.55) * 0.6), (p.z -= Math.min(1, idle * 0.2))
    if (popped === 1 || popped === 2) {
      // Кто-то высунулся — подходим ближе: нос и лапы должны быть видны и на телефоне.
      const b = popped === 2 ? 1 : ramp(T - hits[0]!, 0.06, 0.5, E.io)
      p.lerp(new Vector3(0.45, 2.45, 5.9), b)
      l.lerp(new Vector3(0, 2.0, 0), b)
      rig.fov = mix(rig.fov, 41, b)
    }
    if (x > 0) {
      p.set(0.45, 2.45, 5.9), l.set(0, 2.0, 0), (rig.fov = 41)
      // Наклонились заглянуть: глаза смотрят прямо на игрока.
      const b = ramp(x, 0.02, 0.22, E.io), f = ramp(x, 0.36, 0.6, E.io)
      p.lerp(new Vector3(0.25, 2.6, 5.4), b).lerp(new Vector3(0.6, 1.5, 8.2), f)
      l.lerp(new Vector3(0, 2.15, 0), b)
      rig.fov = mix(mix(rig.fov, 40, b), 50, f)
      rig.trauma = Math.max(rig.trauma, ramp(x, 0.42, 1) * 0.4)
    }
    if (after) {
      const e = ramp(since, 0.8, 1.45, E.io)
      p.set(mix(0.6, 0.1, sat(since * 2)), 1.35, mix(8.2, 9.2, E.out3(sat(since / 0.6)))).lerp(new Vector3(0.35 + (rig.still ? 0 : Math.sin(T * 0.25) * 0.3), 2.0, mix(6.9, 7.5, ramp(since, NAME - 0.4, NAME + 0.6)) - (rig.still ? 0 : ramp(since, 3.6, 9) * 0.5)), e)
      l.set(0, 1.9, 0).lerp(new Vector3(0.05, 2.6, 0), e)
      rig.fov = mix(at(since, [[0, 56], [0.7, 60]]), 42, e)
      const near = ramp(since, CLOSE[0], CLOSE[1], E.io) * (1 - ramp(since, CLOSE[2], CLOSE[3], E.io))
      if (near > 0) {
        p.lerp(new Vector3(0.75, 3.75, 3.5), near), l.lerp(new Vector3(0, 3.62, 0), near)
        rig.fov = mix(rig.fov, 34, near)
      }
      rig.roll = at(since, [[0, 0], [0.4, 0.06], [1.2, 0]])
    }
    rig.pos.copy(p)
    rig.look.copy(l)
  }

  const ready = Promise.all([Promise.race([star.load('FOX', 'PET'), new Promise((ok) => setTimeout(ok, 8000))]), voice.ready]).then(() => S.warm())
  return {
    stage: S, hero: star, since: () => T - boomAt,
    calm: NAME + 1.25,
    focus: () => (T - boomAt > 1 ? star.root.position : CRATE),
    step, hit, cues: voice.log, ready,
    asks: () => boomAt === Infinity && T >= askAt() && hits.length <= 3,
    named: () => sat((T - boomAt - NAME) / 0.22),
    resize: (w, hh, r) => S.resize(w, hh, r),
    restart: begin,
    time: () => real,
    over: () => T - boomAt > 5.5,
  }
}
