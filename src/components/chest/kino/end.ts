import { CatmullRomCurve3, Color, Mesh, Vector3 } from 'three'
import { Coffer } from './coffer'
import { Crystal, Ray } from './crystal'
import { Dragon } from './dragon'
import { altar, endIsle, Isle, Rubble, tower, type Kind } from './isle'
import { at, E, mix, ramp, sat } from './keys'
import { PAL } from './paint'
import { EndSky } from './sky'
import { Sparks, type Spray } from './sparks'
import { Blaze, rim, Shock, Stage } from './stage'
import { Voice, type Cue } from './voice'
import { Star } from './wearer'

/**
 * Край. Дракон проносится над камерой к острову, где три кристалла питают сундук. Игрок бьёт кристаллы, небо меняет
 * цвет; разлом раскрывается, дракон падает из него и разбивает сундук. Остров рвётся на блоки, всё гаснет, в столбе
 * света поднимается герой в вещи.
 */
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const TONE = { base: '#b04dff', hit: ['#2f9dff', '#c13cff', '#ffab2e'], last: '#ff2e63', calm: '#2446ff', sun: '#ffcf8f' }
const HEART = V(0, 2.05, 0)
const PILLARS = [
  { x: -8, z: -6, h: 8, r: 1.7 },
  { x: 8.5, z: -7, h: 10, r: 2 },
  { x: -8.5, z: -19, h: 15, r: 2.2 },
]
const INTRO = 2.9
/** Крылья раскрылись; имя. */
const REVEAL = 1.75
const NAME = 2.7
/** От третьего удара до удара дракона. */
const DIVE = 1.75
const GOLD = ['#6b3d0d', '#a8691a', '#d99a2c', '#f6c853', '#ffe9a0', '#fff8dc']

export interface Show {
  /** Шаг настоящего времени. */
  step(dt: number): void
  hit(): boolean
  /** Ждёт ли сцена удара. */
  asks(): boolean
  /** Когда вещь названа: 0…1. */
  named(): number
  cues: Cue[]
  resize(w: number, h: number, ratio: number): void
  restart(): void
  ready: Promise<unknown>
  /** Только для замеров: сцена и плёнка. */
  stage?: Stage
  hero?: Star
  /** Сколько прошло после взрыва; до него — меньше нуля. */
  since(): number
  /** Когда после взрыва камера встала и можно смыкать петлю; по умолчанию 3,7 с. */
  calm?: number
  /** На что смотрит кадр: по этой точке плеер режет узкий экран. */
  focus(): Vector3
  time(): number
  over(): boolean
  probe?(): unknown
}

export function endShow(canvas: HTMLCanvasElement): Show {
  const S = new Stage(canvas)
  const { scene, rig, film, key, fill, lamps } = S
  const look = film.look
  const sky = new EndSky()
  scene.add(sky.mesh)

  /* ── Мир ── */
  const blocks = new Map<string, Kind>()
  endIsle(15, 3, blocks)
  for (const p of PILLARS) endIsle(5, p.x, blocks, p.x, 0, p.z, 0.9), tower(blocks, p.x, p.z, p.h, p.r, p.x + 40)
  altar(blocks)
  const isle = new Isle(blocks)
  isle.u.uHit.value.set(0, 1, 0)
  scene.add(isle.mesh)
  // Дальние острова: глубина, мимо которой летит камера.
  const far = new Map<string, Kind>()
  for (const [x, y, z, r] of [[-34, -5, -30, 9], [36, 3, -44, 11], [-20, 12, -62, 7], [24, -12, 6, 7], [-30, -10, 14, 8], [6, 20, -80, 9], [52, 14, -80, 12]] as const) endIsle(r, x, far, x, y, z, 0.95), tower(far, x, z, y + (r > 8 ? 9 : 5), 1.2, x)
  const outer = new Isle(far)
  scene.add(outer.mesh)

  const coffer = new Coffer('mythic')
  coffer.root.position.set(0, 1.5, 0)
  scene.add(coffer.root)
  const crystals = PILLARS.map((p) => new Crystal(V(p.x, p.h + 0.55, p.z)))
  const rays = crystals.map((c) => {
    const r = new Ray(0.17)
    r.span(c.at, HEART)
    scene.add(c.root, r.mesh)
    return r
  })
  const dragon = new Dragon(0.1)
  scene.add(dragon.root)
  const blaze = new Blaze(13)
  blaze.mesh.position.copy(HEART)
  scene.add(blaze.mesh)
  const pillar = new Ray(1.0)
  pillar.span(V(0, -60, -5), V(0, 90, -5))
  scene.add(pillar.mesh)
  const star = new Star(3.0)
  star.root.visible = false
  scene.add(star.root)

  S.reflect(sky.mesh, [{ at: V(7, 8, 9), color: '#ffdca8', k: 26, size: 2.6 }, { at: V(-9, 5, 7), color: '#ff9ae8', k: 12, size: 2.2 }, { at: V(0, 9, -13), color: '#c48cff', k: 26, size: 4.5 }, { at: V(2, -4, 9), color: '#5a2aa0', k: 5, size: 4 }])
  key.position.set(3, 17, -21)
  key.target.position.set(0, 0, 0)
  const front = lamps[3]!
  front.position.set(3.4, 5.2, 7.5)
  const glow = lamps[0]!
  glow.position.set(0, 2.6, 1.4)
  const boomLamp = lamps[1]!
  const skyLamp = lamps[2]!

  /* ── Частицы ── */
  const all: Sparks[] = []
  let seed = 1
  const spray = (s: Spray) => {
    const x = new Sparks(s, seed++)
    all.push(x)
    scene.add(x.mesh)
    return x
  }
  const o = () => V(0, 0, 0)
  const motes = spray({ shape: 'ember', n: 900, at: V(0, 6, -4), box: [46, 22, 46], speed: [0.05, 0.5], life: [4, 9], size: [0.012, 0.045], from: '#e6b8ff', to: '#7a3cff', heat: 2.4, cool: 1, curl: 2.4, loop: true })
  const pull = spray({ shape: 'spark', n: 260, at: HEART.clone(), speed: [1.6, 4.6], life: [0.9, 2.2], size: [0.01, 0.022], from: '#c060ff', to: '#fff0ff', heat: 1.6, cool: 6, swirl: 2.6, suck: true, loop: true, stretch: 0.22 })
  const mist = spray({ shape: 'smoke', n: 46, at: V(0, -3.5, -2), box: [44, 3, 34], speed: [0.1, 0.5], flat: 0, life: [9, 16], size: [3, 7], from: '#3d1c70', to: '#1a0a36', loop: true, alpha: 0.34 })
  // Взрыв кристалла: вспышка-искры, стекло, жар, дым, пыль башни.
  const burst = crystals.map(() => ({
    sparks: spray({ shape: 'spark', n: 700, at: o(), speed: [3, 24], life: [0.25, 1.1], size: [0.02, 0.06], from: '#ffffff', to: '#ff40c0', heat: 14, cool: 2, drag: 3.2, gravity: 5, stretch: 2.4 }),
    glass: spray({ shape: 'shard', n: 170, at: o(), speed: [2, 11], life: [0.8, 2.4], size: [0.05, 0.22], from: '#dffcff', to: '#3aa8d8', heat: 2.4, cool: 1, drag: 1.2, gravity: 7 }),
    ember: spray({ shape: 'ember', n: 260, at: o(), speed: [0.8, 6], life: [0.7, 2.2], size: [0.03, 0.1], from: '#ffe0ff', to: '#b030ff', heat: 7, cool: 1.5, drag: 1.8, curl: 2, gravity: 0.6 }),
    smoke: spray({ shape: 'smoke', n: 46, at: o(), speed: [0.8, 6], life: [0.5, 1.3], over: 0.08, size: [0.5, 1.5], from: '#8a3cb8', to: '#3a2266', drag: 2.8, curl: 1.2 }),
    shock: new Shock(),
  }))
  const trail = spray({ shape: 'ember', n: 240, at: o(), box: [0.8, 0.8, 0.8], speed: [0.4, 3], life: [0.2, 0.6], over: DIVE, size: [0.03, 0.1], from: '#ffb0ff', to: '#6a18d8', heat: 6, cool: 1, curl: 2 })
  // Удар: слои по очереди, гаснут в разное время.
  const boom = {
    core: spray({ shape: 'spark', n: 2600, at: HEART.clone(), speed: [6, 58], life: [0.35, 1.5], size: [0.02, 0.07], from: '#ffffff', to: '#ff2e63', heat: 16, cool: 2, drag: 2.6, gravity: 3, stretch: 2.6 }),
    gold: spray({ shape: 'shard', n: 420, at: HEART.clone(), speed: [3, 22], life: [0.9, 2.2], size: [0.05, 0.16], from: '#fff0b0', to: '#d98a20', heat: 3, cool: 1.2, drag: 1.1, gravity: 1.2 }),
    ember: spray({ shape: 'ember', n: 1700, at: HEART.clone(), box: [2, 2, 2], speed: [1, 20], life: [0.8, 3], size: [0.02, 0.08], from: '#ffe6d0', to: '#ff2e86', heat: 7, cool: 1.2, drag: 1.5, curl: 3.4 }),
    smoke: spray({ shape: 'smoke', n: 120, at: HEART.clone(), box: [2, 1, 2], speed: [2, 17], life: [0.6, 1.5], over: 0.1, size: [1.2, 3.6], from: '#8a2c58', to: '#2a1030', drag: 2.5, curl: 2.2 }),
    ring: spray({ shape: 'smoke', n: 110, at: V(0, 0.9, 0), speed: [13, 21], flat: 0, life: [0.6, 1.4], size: [1, 2.6], from: '#b06a86', to: '#3a1c38', drag: 1.5, curl: 1 }),
    rune: spray({ shape: 'rune', n: 180, at: HEART.clone(), speed: [2, 13], life: [0.8, 2.2], size: [0.07, 0.2], from: '#ffd0ff', to: '#ff3c8c', heat: 4, cool: 1.2, drag: 1.5, curl: 1.4 }),
    wave: new Shock(),
    wave2: new Shock(),
  }
  const rise = spray({ shape: 'spark', n: 700, at: V(0, -6, -0.6), box: [2.2, 4, 1.6], speed: [3, 9], dir: V(0, 1, 0), cone: 0.02, life: [1.2, 2.8], size: [0.012, 0.035], from: '#ffffff', to: '#ff7aa8', heat: 4, cool: 2, loop: true, stretch: 2 })
  const feather = spray({ shape: 'ember', n: 340, at: V(0, 3, 0), box: [7, 6, 4], speed: [0.1, 0.7], life: [2, 5], size: [0.02, 0.06], from: '#fff0e0', to: '#ff6a90', heat: 4, cool: 1.5, curl: 1.4, loop: true })
  const rubble = [
    new Rubble(PAL.end, 520, { size: 7, speed: 21, gravity: 0.9, drag: 1.1, rough: 0.9, metal: 0, dir: V(0, 0.7, 0.35), box: 3 }, 3),
    new Rubble(PAL.obsidian, 260, { size: 8, speed: 24, gravity: 0.7, drag: 1.0, rough: 0.2, metal: 0.3, dir: V(0, 0.8, 0.3), box: 4 }, 5),
    new Rubble(GOLD, 200, { size: 4.5, speed: 17, gravity: 1, drag: 1.2, rough: 0.2, metal: 0.95, dir: V(0, 0.9, 0.4), box: 1 }, 9),
  ]
  const towerDust = crystals.map((_, i) => new Rubble(PAL.obsidian, 90, { size: 6, speed: 9, gravity: 9, drag: 0.7, rough: 0.2, metal: 0.3, dir: V(0, 0.8, 0.4), box: 1.6 }, 21 + i))
  for (const r of [...rubble, ...towerDust]) scene.add(r.root)
  for (const s of [...burst.map((b) => b.shock), boom.wave, boom.wave2]) film.warpScene.add(s.warp), scene.add(s.rim)
  // Стрелы: черта света от игрока к кристаллу.
  const arrow = new Ray(0.05)
  arrow.mesh.visible = false
  scene.add(arrow.mesh)

  /* ── Пути дракона ── */
  const pass = new CatmullRomCurve3([V(27, 13, 76), V(17.5, 8.6, 47), V(7.5, 8.2, 24), V(-5, 9.6, 4), V(-12, 13, -9), V(-17, 18, -34), V(4, 22, -50), V(28, 20, -40), V(34, 17, -16), V(18, 19, -52), V(-14, 22, -52)])
  const dive = new CatmullRomCurve3([V(-5, -22, -66), V(-3.5, -8, -60), V(-1.5, 6, -54), V(0, 18, -48), V(0.8, 25, -40), V(1.2, 23, -30), V(1, 15, -18), V(0.4, 6.5, -6.5), V(0, 2.6, 0.2), V(0, 1.6, 7)])
  const orbit = new CatmullRomCurve3(Array.from({ length: 14 }, (_, i) => V(Math.cos(i * 0.62) * 30, 11 + Math.sin(i * 0.9) * 3, -34 + Math.sin(i * 0.62) * 15)))
  const passL = pass.getLength(), diveL = dive.getLength(), orbL = orbit.getLength()

  /* ── Время ── */
  let real = 0
  let T = 0
  let hits: number[] = []
  let boomAt = Infinity
  let hold = 0
  let started = false
  const FILES = ['end-void', 'end-wing-1', 'end-wing-2', 'end-wing-3', 'end-call', 'end-roar', 'end-zap-1', 'end-zap-2', 'end-zap-3', 'end-arrow', 'end-crystal-1', 'end-crystal-2', 'end-crystal-3', 'end-rift', 'end-dive', 'end-boom', 'end-after', 'end-unfold', 'chord-mythic', 'sigh', 'hero-thud']
  const voice = new Voice(FILES)
  const said = new Set<string>()
  /** Прозвучать один раз, когда пришло время. */
  const say = (on: boolean, f: string, gain = 1, more: { rate?: number; from?: number; pan?: number; loop?: boolean } = {}, id = f) => {
    if (!on || said.has(id)) return
    said.add(id)
    voice.play(real, f, gain, more)
  }
  /** Ход времени в пике — и сколько настоящих секунд осталось до удара: свист обрывается ровно перед ним. */
  const diveRate = (x: number) => at(x, [[DIVE * 0.68, 1], [DIVE * 0.76, 0.34], [DIVE * 0.9, 0.34], [DIVE * 0.97, 1.3, E.in3]])
  const left = (x: number) => {
    let s = 0
    for (let q = x; q < DIVE; q += 0.004) s += 0.004 / diveRate(q)
    return s
  }
  function speak(since: number) {
    say(T >= 0, 'end-void', 0.5, { loop: true })
    say(T > 0.32, 'end-wing-1', 0.8, { pan: 0.15 })
    say(T > 0.8, 'end-call', 0.55, { pan: -0.3 })
    say(T > 1.3, 'end-wing-2', 0.5, { pan: -0.4 })
    say(T > 2.3, 'end-wing-3', 0.3, { pan: -0.6 })
    for (let i = 0; i < 3; i++) {
      say(T > 0.95 + i * 0.16, 'end-zap-' + (i + 1), 0.5, { pan: [-0.5, 0.5, -0.2][i] })
      const h = hits[i]
      if (h === undefined) continue
      say(true, 'end-arrow', 0.7, {}, 'arrow' + i)
      say(T >= h + 0.1, 'end-crystal-' + (i + 1), 0.8 + i * 0.06, { pan: [-0.35, 0.35, -0.2][i] })
    }
    if (hits.length >= 3) {
      const x = T - hits[2]!
      say(x > 0.12, 'end-rift', 0.75)
      say(x > DIVE * 0.2, 'end-roar', 0.9)
      say(x > DIVE * 0.42, 'end-wing-1', 0.6, { rate: 0.8 }, 'beat')
      if (boomAt === Infinity) {
        const s = left(x)
        say(s < 1.43, 'end-dive', 0.8, { from: Math.max(0, 1.43 - s) })
        if (s < 0.17 && !said.has('hush')) said.add('hush'), voice.quiet(real, 70)
      }
    }
    say(since > 0.42, 'end-after', 0.8)
    say(since > REVEAL - 0.3, 'end-unfold', 0.9)
    say(since > REVEAL - 0.09, 'chord-mythic', 0.95)
    say(since > REVEAL + 0.35, 'sigh', 0.5)
    say(since > NAME, 'hero-thud', 0.6)
    say(since > 1.6, 'end-void', 0.35, { loop: true }, 'void3')
  }
  const tone = new Color(TONE.base), want = new Color(TONE.base), white = new Color(1, 1, 1), c1 = new Color(), c2 = new Color()
  const warm = new Color()
  const v1 = V(0, 0, 0), v2 = V(0, 0, 0)

  const askAt = () => (hits.length < 3 ? (hits.length ? hits[hits.length - 1]! + 0.42 : INTRO) : hits.length === 3 ? hits[2]! + DIVE * 0.7 : Infinity)

  function hit(): boolean {
    if (T < askAt() || hits.length > 3) return false
    const i = hits.length
    hits.push(T)
    if (i < 3) {
      const c = crystals[i]!, b = burst[i]!
      want.set(TONE.hit[i]!)
      c1.copy(want).lerp(white, 0.25)
      b.sparks.tint(white, want), b.sparks.fire(T + 0.1, c.at)
      b.glass.fire(T + 0.1, c.at), b.ember.tint(c1, want), b.ember.fire(T + 0.1, c.at)
      b.smoke.tint(c2.copy(want).multiplyScalar(0.6)), b.smoke.lit(want, 1.6), b.smoke.fire(T + 0.1, c.at)
      b.shock.fire(T + 0.1, c.at, 13 + i * 2, 0.7, c1, 1)
      towerDust[i]!.fire(T + 0.1, c.at)
    }
    return true
  }

  function begin() {
    T = 0
    hits = []
    boomAt = Infinity
    hold = 0
    tone.set(TONE.base)
    want.set(TONE.base)
    all.forEach((s) => s.stop())
    for (const s of [motes, pull, mist]) s.fire(-6)
    rubble.concat(towerDust).forEach((r) => r.fire(1e9, HEART))
    isle.u.uBlastT.value = 0
    isle.u.uWaveK.value = 0
    outer.u.uBlastT.value = 0
    coffer.root.visible = true
    star.root.visible = false
    star.pose(0, 0)
    voice.clear()
    said.clear()
    real = 0
    started = true
  }

  /* ── Кадр ── */
  function step(dtReal: number) {
    if (!started) begin()
    real += dtReal
    const since = T - boomAt
    // Время вязнет перед ударом дракона и сразу после взрыва.
    let rate = 1
    if (hits.length >= 3 && boomAt === Infinity) rate = diveRate(T - hits[2]!)
    if (since >= 0) rate = at(since, [[0, 1], [0.2, 1], [0.28, 0.2], [0.34, 0.2], [0.52, 1, E.in2]])
    if (hold > 0) {
      hold -= dtReal
      rate = 0
    }
    if (hits.length >= 3 && since < 0 && T > hits[2]! + DIVE * 0.8 && star.stall(dtReal)) rate = 0.05
    const dt = dtReal * rate
    T += dt
    const h3 = hits[2] ?? Infinity
    if (T >= h3 + DIVE && boomAt === Infinity) blow()
    speak(T - boomAt)
    draw(dt, dtReal)
  }

  function blow() {
    boomAt = T
    hold = 0.065
    want.set(TONE.last)
    tone.copy(want)
    c1.copy(want).lerp(white, 0.4)
    for (const s of [boom.core, boom.gold, boom.ember, boom.smoke, boom.ring, boom.rune]) s.fire(T - 0.012)
    boom.smoke.lit(want, 2.6)
    boom.ring.lit(want, 1)
    boom.wave.fire(T, HEART, 44, 1.0, c1, 1.25)
    boom.wave2.fire(T + 0.1, HEART, 24, 0.7, white, 0.7)
    rubble.forEach((r) => r.fire(T - 0.01, HEART))
    rise.fire(T - 2)
    feather.fire(T - 3)
    rig.trauma = 1
    voice.play(real, 'end-boom', 1)
  }

  function draw(dt: number, dtReal: number) {
    const n = hits.length
    const h = (i: number) => (hits[i] === undefined ? -1 : T - hits[i]!)
    const lastHit = n ? T - hits[n - 1]! : -1
    const since = T - boomAt
    const diving = n >= 3 ? sat((T - hits[2]!) / DIVE) : 0
    const after = since >= 0
    const calm = ramp(since, 0.7, 1.5)
    const show = ramp(since, REVEAL - 0.1, REVEAL + 0.3)

    /* Цвет: удар меняет всё небо разом, но не мгновенно. */
    if (after && since > 0.62) want.set(TONE.calm)
    tone.lerp(want, 1 - Math.exp(-dtReal * (after ? 3.4 : 7)))
    warm.set(TONE.sun)
    sky.u.uTone.value.copy(tone)
    c1.copy(tone).multiplyScalar(0.14).lerp(c2.set('#150a34'), 0.78)
    sky.u.uDeep.value.copy(c1)
    let pop = 0
    for (let i = 0; i < Math.min(3, n); i++) pop = Math.max(pop, Math.exp(-Math.max(0, h(i) - 0.1) * 7) * (h(i) > 0.1 ? 1 : 0))
    sky.u.uFlash.value = pop * 0.16 + (after ? Math.exp(-since * 5) * 0.8 : 0)
    sky.u.uOpen.value = after ? mix(1, 0.34, ramp(since, 0.4, 2.4)) : 0.42 + n * 0.09 + ramp(diving, 0, 0.6) * 0.55
    sky.u.uRage.value = after ? 1.4 * Math.exp(-since) + 0.15 : 0.1 + n * 0.25 + diving * 1.8
    sky.u.uDim.value = after ? mix(1, 0.5, calm) + show * 0.2 : mix(1, 0.72, ramp(diving, 0.05, 0.3)) 
    sky.u.uCore.value = after ? 2.2 * Math.exp(-since * 2.2) : 0.9 * ramp(diving, 0.02, 0.2) + 0.9 * ramp(diving, 0.55, 0.95)
    sky.update(T, dt)
    ;(scene.fog as unknown as { color: Color }).color.copy(tone).multiplyScalar(0.07).lerp(c2.set('#0d0720'), 0.62)

    /* Свет. */
    key.color.copy(tone).lerp(white, 0.42).lerp(warm, calm)
    key.intensity = after ? mix(5, 2.2, calm) : 3.1 + pop * 3 + diving * 1.4
    fill.color.copy(tone).lerp(white, 0.25)
    fill.intensity = after ? mix(0.6, 0.25, calm) + show * 0.75 : 0.42
    rim.uRimC.value.copy(tone).lerp(white, 0.2).lerp(warm, calm)
    rim.uRimK.value = after ? mix(2.4, 2.1, calm) + show * 1.1 : 1.15 + pop * 1.6 + diving
    front.color.set(after ? '#fff4ea' : '#ffd9b0')
    front.position.set(after ? 4.8 : 3.4, after ? 5.2 : 5.2, after ? 5.8 : 7.5)
    front.intensity = after ? 135 * show : 13 + at(T, [[1.4, 0], [2.0, 16], [2.7, 0]])
    glow.color.copy(tone).lerp(white, 0.2)
    glow.intensity = after ? 0 : 5 + n * 3 + pop * 22 + diving * 12
    boomLamp.color.copy(want).lerp(white, 0.35)
    if (after) boomLamp.position.set(0, 3.4, 0.6), (boomLamp.intensity = 1300 * Math.exp(-since * 3.4)), (boomLamp.distance = 60)
    else if (n) boomLamp.position.copy(crystals[Math.min(2, n - 1)]!.at), (boomLamp.intensity = pop * 700), (boomLamp.distance = 40)
    else boomLamp.intensity = 0
    skyLamp.color.copy(tone)
    skyLamp.position.set(-7, 6, 4)
    skyLamp.intensity = after ? 0 : 14

    /* Сундук. */
    const shiver = after ? 0 : Math.exp(-Math.max(0, lastHit - 0.1) * 6) * (n ? 1 : 0) * 0.5 + diving * diving * 0.5 + 0.04 + at(T, [[1.6, 0], [2.1, 0.4], [2.5, 0.1]])
    coffer.root.visible = !after
    coffer.root.rotation.y = -0.42 + Math.sin(T * 0.7) * 0.05 + diving * 0.42
    coffer.root.position.y = 1.5 + n * 0.12 + diving * 0.55 + Math.sin(T * 1.7) * 0.05
    coffer.pose(Math.max(0, Math.sin(T * 13) * 0.06 * n * (0.3 + shiver)) + diving * 0.14, shiver, T)
    coffer.cracks.k = [at(T, [[1.7, 0], [2.0, 0.08]]), 0.2, 0.36, 0.52][Math.min(3, n)]! + diving * 0.3
    coffer.cracks.glow = 1.8 + at(T, [[1.6, 0], [2.1, 4], [2.6, 0]]) + pop * 5 + diving * 3.4 + Math.sin(T * 11) * 0.6
    coffer.cracks.tone.copy(tone)

    /* Кристаллы и лучи. */
    crystals.forEach((c, i) => {
      const gone = h(i) > 0.1
      c.root.visible = !gone && !after
      c.update(T, 0.5 + 0.5 * ramp(T, 0.9, 1.7))
      const r = rays[i]!
      r.u.uT.value = T
      r.u.uC.value.copy(tone).lerp(white, 0.1)
      const born = ramp(T, 0.95 + i * 0.16, 1.35 + i * 0.16, E.out3)
      r.u.uK.value = born * (gone ? Math.max(0, 1 - (h(i) - 0.1) * 3.4) : 1) * (1 + pop * 2)
      r.u.uCut.value = gone ? sat((h(i) - 0.1) / 0.3) : 0
      r.mesh.visible = r.u.uK.value > 0.01 && !after
      v1.copy(HEART).setY(coffer.root.position.y + 0.55)
      r.span(c.at, v1)
    })
    // Стрела света летит десятую долю секунды.
    const fly = lastHit >= 0 && lastHit < 0.13 && n <= 3
    arrow.mesh.visible = fly
    if (fly) {
      const c = crystals[n - 1]!.at
      v1.set(rig.pos.x + 1.1, rig.pos.y - 0.8, rig.pos.z - 1.2)
      const a = sat(lastHit / 0.1)
      v2.copy(v1).lerp(c, E.out2(a))
      arrow.span(v1.lerp(c, Math.max(0, a - 0.45)), v2)
      arrow.u.uC.value.copy(want).lerp(white, 0.4)
      arrow.u.uK.value = 5
      arrow.u.uT.value = T
    }

    /* Земля. */
    const ring = lastHit > 0.1 && !after ? lastHit - 0.1 : -1
    isle.u.uWaveR.value = after ? since * 34 : ring * 17
    isle.u.uWaveK.value = after ? 3.2 * Math.exp(-since * 2) : ring >= 0 ? 0.42 * Math.exp(-ring * 2.2) * (0.7 + n * 0.3) : 0
    isle.u.uBlastT.value = after ? Math.max(0.0001, since) : 0
    isle.u.uFree.value = 0.16
    isle.u.uTorn.value = 0.62
    isle.u.uGone.value = ramp(since, 0.6, 1.45, E.lin)
    for (const r of rubble) r.gone = isle.u.uGone.value
    isle.mat.emissiveIntensity = 1.7 + pop * 4 + diving * 1.6

    /* Дракон. */
    if (T < h3dive()) {
      const s = at(T, [[0, 24], [1.5, 88, E.sine], [INTRO, 112], ...(rig.still ? ([[INTRO + 0.45, passL - 4]] as [number, number][]) : ([[INTRO + 3, 138], [INTRO + 12, passL - 4]] as [number, number][]))])
      dragon.fly(pass, Math.min(passL - 1, s), T * 5.2, 1, at(T, [[0, 0.1], [0.55, 0.9], [1.0, 0.2]]), -0.35 * ramp(T, 0.5, 1.2))
      dragon.root.visible = !(rig.still && T > INTRO + 0.45)
    } else if (!after) {
      dragon.root.visible = true
      const k = (T - hits[2]!) / DIVE
      const s = at(k, [[0.06, diveL * 0.24], [0.4, diveL * 0.52, E.out2], [0.56, diveL * 0.6, E.sine], [0.76, diveL * 0.815, E.in2], [0.9, diveL * 0.905, E.lin], [1, diveL * 0.95, E.lin]])
      dragon.fly(dive, s, 0.4 + k * 8, mix(1, 0.55, ramp(k, 0.56, 0.7)) + ramp(k, 0.74, 0.9) * 0.45, at(k, [[0.16, 0], [0.34, 1], [0.56, 0.5], [0.8, 1]]), 0)
      trail.fire(hits[2]!, dragon.jawAt)
    } else {
      dragon.root.visible = since > 1.9 && !rig.still
      dragon.fly(orbit, 16 + ((since * 3.2) % (orbL - 20)), T * 3.4, 1, 0, 0.3)
    }
    dragon.glow = 1.3 + diving * 1.6

    blaze.mesh.visible = after && since < 1.4
    blaze.u.uT.value = T * 2
    blaze.u.uC.value.copy(tone)
    blaze.u.uK.value = after ? 2.6 * Math.exp(-since * 2.6) * (1 - ramp(since, 0.9, 1.4)) : 0

    /* Столб света и герой. */
    const col = ramp(since, 0.7, 1.4, E.out3)
    pillar.mesh.visible = col > 0.002
    pillar.u.uT.value = T * 0.35
    pillar.u.uC.value.copy(warm)
    pillar.u.uK.value = col * mix(1.5, 0.62, show)
    pillar.mesh.scale.x = pillar.mesh.scale.z = mix(0.12, 2.6, col)
    star.root.visible = since > 0.75
    const up = ramp(since, 0.75, 1.5, E.out3)
    // После имени — полный оборот: на спине к зрителю два сильных взмаха.
    const turn = ramp(since, NAME + 0.55, NAME + 3.1, E.io), beat = ramp(since, NAME + 1.1, NAME + 1.5) * (1 - ramp(since, NAME + 2.5, NAME + 3.1))
    star.root.position.set(mix(0, -1.55, ramp(since, NAME - 0.35, NAME + 0.4)), mix(-4.2, 2.9, up) + Math.sin(T * 1.9) * 0.07 + beat * 0.12, 0)
    star.root.rotation.y = mix(0.9, 0.08, up) + turn * Math.PI * 2 + Math.sin((since - NAME - 3.1) * 0.9) * 0.22 * ramp(since, NAME + 3.1, NAME + 3.6)
    star.u.uFlap.value = since < REVEAL - 0.1 ? -0.9 : at(since, [[REVEAL - 0.1, -0.9], [REVEAL + 0.2, 0.62, E.back], [REVEAL + 0.65, 0.1]]) + Math.sin((since - REVEAL) * 3.1) * (0.22 + beat * 0.2) * ramp(since, REVEAL + 0.5, REVEAL + 1)
    star.u.uGain.value = 1.35
    star.u.uSheen.value = -0.4 + ((since - REVEAL - 0.2) % 3.2) * 2.6
    star.u.uThruC.value.set('#ffb27a')
    star.u.uThru.value = show * (0.7 + 0.25 * Math.sin(T * 2.7))
    pillar.mesh.position.x = star.root.position.x * 1.5
    star.pose(at(since, [[1.0, 1], [REVEAL, 0.75], [REVEAL + 0.4, 0.12]]), since > REVEAL ? 1 : 0)
    star.update(dt)
    rise.alpha = ramp(since, 0.8, 1.5)
    feather.alpha = ramp(since, REVEAL, REVEAL + 0.6)
    pull.alpha = after ? 0 : 0.6 + n * 0.14
    motes.tint(c1.copy(tone).lerp(white, 0.5), tone)
    mist.tint(c1.copy(tone).multiplyScalar(0.34), c2.copy(tone).multiplyScalar(0.1))
    mist.alpha = after ? 0.34 * (1 - calm * 0.5) : 0.34
    all.forEach((s) => s.update(T))
    ;[...rubble, ...towerDust].forEach((r) => r.update(T))
    for (const s of [...burst.map((b) => b.shock), boom.wave, boom.wave2]) s.update(T)

    camera(n, h, since, diving, after, show)

    /* Плёнка. */
    film.sun.copy(after ? v1.set(0, mix(2.4, 7, calm), -5) : v1.set(0, 34, -100))
    film.rayTone.copy(tone).lerp(white, 0.3).lerp(warm, calm)
    look.rays = after ? mix(1.5, 0.75, calm) : 0.55 + diving * 0.6 + pop * 0.4
    look.raysLong = 0.85
    look.bloom = after ? mix(0.2, 0.13, calm) : 0.12 + pop * 0.1
    look.streak = after ? 0.3 * Math.exp(-since * 2) + 0.07 : 0.07 + pop * 0.3 + diving * 0.1
    look.exposure = after ? at(since, [[0, 0.75], [0.1, 1.1], [0.9, 0.9], [REVEAL - 0.1, 0.72], [REVEAL + 0.06, 1.3], [REVEAL + 0.55, 1.02]]) : at(T, [[0, 0.2], [0.5, 1.02]]) + pop * 0.25
    look.flash = after ? Math.max(0, 0.36 * Math.exp(-since * 34)) : 0
    film.flashTone.copy(want).lerp(white, 0.7)
    look.ca = pop * 0.02 + (after ? 0.03 * Math.exp(-since * 2.4) : diving * 0.008)
    look.vig = after ? 0.6 : 0.62
    look.black = at(real, [[0, 1], [0.35, 0]])
    look.con = 0.36
    film.lift.set('#150a33').multiplyScalar(0.55)
    S.draw(T, dtReal)
  }
  const h3dive = () => (hits.length >= 3 ? hits[2]! + DIVE * 0.08 : Infinity)

  /* ── Камера ── */
  let popped = -1
  const spy = import.meta.env.DEV && new URLSearchParams(location.search).has('spy')
  function camera(n: number, h: (i: number) => number, since: number, diving: number, after: boolean, show: number) {
    // Пролёт: высоко над бездной, под брюхом дракона, крупно на замок, потом назад — остров встаёт целиком.
    const p = v1.set(at(T, [[0, 11], [1.15, 6.6], [1.95, 1.05], [2.35, 0.95], [INTRO, 0.9]]), at(T, [[0, 14.5], [1.15, 7.8], [1.95, 2.75], [2.35, 2.8], [INTRO, 2.15]]), at(T, [[0, 37], [1.15, 18.5], [1.95, 3.9, E.out3], [2.35, 3.6], [INTRO, 7.6, E.io]]))
    const l = v2.set(at(T, [[0, -3], [1.5, 0]]), at(T, [[0, 9.5], [1.0, 6.2], [1.95, 2.35], [2.35, 2.35], [INTRO, 3.75]]), at(T, [[0, 4], [1.95, 0], [INTRO, -1]]))
    rig.fov = at(T, [[0, 58], [1.15, 54], [1.95, 38], [2.35, 36], [INTRO, 50]])
    rig.roll = at(T, [[0, 0.16], [1.1, -0.08], [1.95, 0]])
    // Между ударами камера медленно обходит сундук.
    const idle = Math.max(0, T - INTRO)
    if (!rig.still) (p.x += Math.sin(idle * 0.5) * 0.5), (p.z -= Math.min(1.1, idle * 0.16))
    for (let i = 0; i < Math.min(3, n); i++) {
      const q = h(i)
      const w = at(q, [[0, 0], [0.1, 1, E.out2], [0.3, 1], [0.7, 0]])
      const c = crystals[i]!.at
      // Взгляд идёт за выстрелом, но сундук из кадра не уходит.
      l.x += (c.x - l.x) * w * 0.2
      l.y += (c.y - l.y) * w * 0.12
      rig.fov += w * 3
    }
    const last = n ? n - 1 : -1
    if (last !== popped && last >= 0 && last < 3 && h(last) > 0.1) {
      popped = last
      const s = Math.sign(crystals[last]!.at.x)
      rig.trauma = Math.min(1, rig.trauma + 0.62)
      rig.kick(-s * 3.4, 1.6, 4.4, s * 1.5)
    }
    if (!n) popped = -1
    if (diving > 0 && !after) {
      // Присели за сундуком и смотрим вверх: дракон растёт на весь кадр.
      const d = ramp(diving, 0.04, 0.42, E.io)
      p.lerp(new Vector3(0.9, 1.9, 5.6), d)
      l.lerp(new Vector3(0.05, 4.9, -3), d)
      const f = ramp(diving, 0.55, 1, E.in2)
      p.z += f * 0.7
      rig.fov = mix(rig.fov, 60, d) + f * 12
      rig.roll = -0.1 * d
      rig.trauma = Math.max(rig.trauma, ramp(diving, 0.35, 1) * 0.42)
    }
    if (after) {
      // Волна сносит камеру назад, она кувыркается и зависает в пустоте.
      const b = E.out5(sat(since / 1.5))
      const e = ramp(since, 0.6, 1.6, E.io)
      p.set(mix(1.5, 5.2, b), mix(1.3, 5.6, b), mix(6.7, 25, b)).lerp(new Vector3(0.35 + (rig.still ? 0 : Math.sin(T * 0.23) * 0.4), 2.45, 5.6 + ramp(since, NAME - 0.4, NAME + 0.6) * 0.6 - (rig.still ? 0 : ramp(since, 3.6, 9) * 0.5)), e)
      l.set(0, mix(3, 3.6, b), 0).lerp(new Vector3(0.05, 2.95, 0), e)
      rig.fov = mix(at(since, [[0, 72], [0.8, 54]]), 42, e)
      rig.roll = at(since, [[0, -0.1], [0.5, 0.34, E.out3], [1.7, 0]])
    }
    rig.pos.copy(p)
    rig.look.copy(l)
    void show
    if (spy) {
      dragon.bones.body!.getWorldPosition(rig.look)
      rig.pos.copy(rig.look).add(V(6, 5, 16))
      rig.fov = 60
    }
  }

  const ready = Promise.race([star.load('MILLIDA_GREAT_DRAGON_WINGS', 'WINGS', '/kino-tex/dragon-wings-2.png'), new Promise((ok) => setTimeout(ok, 8000))])
  scene.traverse((m) => void ((m as Mesh).isMesh && (m.matrixAutoUpdate = true)))
  return {
    stage: S, hero: star, since: () => T - boomAt,
    focus: () => (T >= boomAt && T - boomAt > 0.8 ? star.root.position : HEART),
    step, hit, cues: voice.log, ready: Promise.all([ready, voice.ready]).then(() => S.warm()),
    asks: () => boomAt === Infinity && T >= askAt() && hits.length <= 3,
    named: () => sat((T - boomAt - NAME) / 0.22),
    resize: (w, hh, r) => S.resize(w, hh, r),
    restart: begin,
    time: () => real,
    probe: () => ({ T, hits, vis: dragon.root.visible, jaw: dragon.jawAt.toArray().map((x) => +x.toFixed(1)), body: dragon.bones.body!.getWorldPosition(V(0, 0, 0)).toArray().map((x) => +x.toFixed(1)), q: dragon.bones.body!.quaternion.toArray() }),
    over: () => T - boomAt > 6,
  }
}
