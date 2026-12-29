import { Color, Quaternion, Vector3 } from 'three'
import { Ray } from './crystal'
import { Coffer } from './coffer'
import type { Show } from './end'
import { Flames, Lightning } from './flame'
import { hash, PAL } from './paint'
import { Isle, Rubble, type Kind, type Slab } from './isle'
import { at, E, mix, ramp, sat } from './keys'
import { Sparks, type Spray } from './sparks'
import { Blaze, Dome, rim, Shock, Stage } from './stage'
import { StormSky } from './storm'
import { Voice } from './voice'
import { Star } from './wearer'
import { Witherling } from './witherling'

/**
 * Визер. Камера летит сквозь рёбра великана над огнём душ к тотему, в груди которого зажат сундук. Каждый удар игрока
 * роняет с неба череп — и красит затмение. Третий череп садится, песок осыпается: сундук — сердце Иссушителя. Он
 * поднимается, моргает белым всё чаще, тишина — и волна сносит долину до горизонта и сдувает тучи. Молния бьёт в пустоту:
 * в ней герой в грозовых крыльях.
 */
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const TONE = { base: '#22c9c0', hit: ['#2f8dff', '#9a4dff', '#ff3527'], last: '#dff4ff', calm: '#2f62ff' }
const INTRO = 2.7
const BIRTH = 2.35
const WARM = new Color('#ff9a3a')
const HEART = V(0, 3.0, 0)
const SKULLS = [V(-1.25, 4.35, 0), V(1.25, 4.35, 0), V(0, 4.35, 0)]
const key = (x: number, y: number, z: number) => x + ',' + y + ',' + z

/** Рёбра великана: дуга из наклонных позвонков, к вершине тоньше; часть обломана. Уходят к затмению. */
function ribs() {
  const out: Slab[] = []
  const z = V(0, 0, 1)
  for (let i = 0; i < 7; i++)
    for (const s of [-1, 1]) {
      const at_ = 14 - i * 8.8 + (hash(i, s, 9) - 0.5) * 1.6, H = 13.5 + i * 1.5 + hash(i, s, 1) * 2, W = 10.6 + i * 0.55 + hash(i, s, 4)
      const cut = hash(i, s, 2) > 0.7 ? 0.6 + hash(i, s, 3) * 0.15 : 1, N = 15, lean = (hash(i, s, 6) - 0.5) * 3
      const p = (k: number) => V(s * W * Math.cos(k * 1.5) ** 0.72 * (1 + 0.1 * Math.sin(k * 3.1)), H * Math.sin(k * 1.5) - 1.4, at_ + lean * k * k)
      for (let j = 0; j < N && j / N < cut; j++) {
        const a = p(j / N), b = p(Math.min(0.999, (j + 1) / N)), d = b.clone().sub(a), k = j / N
        const wide = mix(2.5, 0.75, k ** 1.25) * (j % 2 ? 0.94 : 1.06)
        out.push({ at: a.add(b).multiplyScalar(0.5), turn: new Quaternion().setFromAxisAngle(z, Math.atan2(d.y, d.x) - Math.PI / 2), size: [wide, d.length() * 1.12 + 0.12, wide * 0.86], kind: 'fossil', dark: 0.5 * (1 - sat(k * 4)) })
      }
    }
  return out
}
/** Долина: барханы песка душ и базальтовые столбы. */
function valley(fires: { p: Vector3; s: number }[]) {
  const out = new Map<string, Kind>()
  const R = 34
  for (let x = -R; x <= R; x++)
    for (let z = -R - 22; z <= R - 8; z++) {
      const r = Math.hypot(x, (z + 11) * 0.8)
      if (r > R + hash(x, z, 1) * 2) continue
      const d = Math.hypot(x, z)
      const dune = Math.sin(x * 0.21 + z * 0.07) * 1.2 + Math.sin(z * 0.17 - x * 0.05) * 1.1 + (hash(x >> 1, z >> 1, 3) - 0.5) * 0.9
      const lane = sat((Math.abs(x) - 4) / 9)
      // Дорога камеры ровная: бархан, поднятый поперёк неё, закрывал бы весь кадр.
      const y = d < 9 || Math.abs(x) < 5 ? (d < 5.5 ? 0 : hash(x >> 2, z >> 2, 8) > 0.8 ? -1 : 0) : Math.round(dune * (0.25 + lane) + lane * lane * 3.4)
      const hot = d > 4 && hash(x >> 1, z >> 1, 9) > 0.88 && Math.abs(x) > 2
      for (let k = 0; k < 3; k++) out.set(key(x, y - k, z), hot && !k ? 'ember' : hash(x >> 2, z >> 2, 5) > 0.45 ? 'soul' : 'soil')
      if (hot && hash(x, z, 11) > 0.5 && !(z > 8 && Math.abs(x) < 7)) fires.push({ p: V(x + hash(x, z, 1) - 0.5, y + 0.45, z + hash(z, x, 2) - 0.5), s: 0.7 + hash(x, z, 4) * 1.15 })
    }
  for (const [x, z, h] of [[-14, -4, 9], [15, -9, 12], [-17, -22, 15], [18, -26, 17], [13, 9, 6], [-12, 11, 5], [-21, 2, 8], [22, 2, 10], [-10, -38, 13], [12, -42, 15]] as const)
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let y = -2; y < h - Math.floor(hash(x + a, z + b, 6) * h * 0.5); y++) out.set(key(x + a, y, z + b), 'basalt')
  return out
}

export function witherShow(canvas: HTMLCanvasElement): Show {
  const S = new Stage(canvas)
  const { scene, rig, film, key: sunLight, fill, lamps } = S
  const look = film.look
  const sky = new StormSky()
  scene.add(sky.mesh)

  const fires: { p: Vector3; s: number }[] = []
  const land = new Isle(valley(fires), ribs())
  land.u.uHit.value.set(0, 0, 0)
  land.u.uSpread.value = 0.034
  scene.add(land.mesh)
  const flames = new Flames(fires)
  scene.add(flames.mesh)
  // Тотем: буква Т из песка душ; сундук — средний блок.
  const totem = new Isle(new Map<string, Kind>([[key(0, 1, 0), 'wake'], [key(-1, 3, 0), 'wake'], [key(1, 3, 0), 'wake'], [key(0, 2, 0), 'wake']].map(([k, v]) => [k as string, v as Kind])))
  totem.mesh.scale.setScalar(1.25)
  totem.mesh.position.set(0, -0.62, 0)
  totem.u.uHit.value.copy(V(0, 2.4, 0))
  scene.add(totem.mesh)
  const coffer = new Coffer('dark')
  scene.add(coffer.root)
  const wither = new Witherling(0.105)
  scene.add(wither.root)
  const dome = new Dome(), dome2 = new Dome(), pillar = new Ray(1)
  dome.mesh.position.copy(HEART), dome2.mesh.position.copy(HEART)
  scene.add(dome.mesh, dome2.mesh, pillar.mesh)
  pillar.span(V(0, -1, 0), V(0, 120, 0))
  const bolts = Array.from({ length: 4 }, () => new Lightning())
  bolts.forEach((b) => scene.add(b.mesh))
  const blaze = new Blaze(17)
  blaze.mesh.position.copy(HEART)
  scene.add(blaze.mesh)
  const heart = new Blaze(3.4)
  scene.add(heart.mesh)
  const star = new Star(3.0)
  star.root.visible = false
  scene.add(star.root)

  S.reflect(sky.mesh, [{ at: V(7, 7, 9), color: '#ffcf90', k: 22, size: 2.6 }, { at: V(-9, 4, 7), color: '#5fd8ff', k: 14, size: 2.6 }, { at: V(0, 9, -13), color: '#9fe8ff', k: 24, size: 4.5 }, { at: V(2, -4, 8), color: '#1c6c80', k: 6, size: 4 }])
  sunLight.position.set(5, 15, -24)
  const front = lamps[3]!, core = lamps[0]!, boomLamp = lamps[1]!, side = lamps[2]!

  /* ── Частицы ── */
  const all: Sparks[] = []
  let seed = 31
  const spray = (s: Spray) => {
    const x = new Sparks(s, seed++)
    all.push(x)
    scene.add(x.mesh)
    return x
  }
  const o = () => V(0, 0, 0)
  const ash = spray({ shape: 'pixel', n: 1300, at: V(0, 9, -6), box: [52, 24, 52], speed: [0.2, 1.1], dir: V(0.6, -1, 0.2), cone: 0.4, life: [4, 9], size: [0.02, 0.06], from: '#9fb4bd', to: '#4a5a62', heat: 0.9, curl: 2.6, loop: true, alpha: 0.7 })
  const souls = spray({ shape: 'ember', n: 700, at: V(0, 1, -8), box: [40, 2, 44], speed: [0.5, 2], dir: V(0, 1, 0), cone: 0.25, life: [1.8, 4], size: [0.02, 0.07], from: '#c8fbff', to: '#18a8d8', heat: 4, cool: 1.4, curl: 1.8, loop: true })
  const fog = spray({ shape: 'smoke', n: 54, at: V(0, 0.4, -10), box: [46, 1.4, 44], speed: [0.1, 0.6], flat: 0, life: [9, 16], size: [3, 7.5], from: '#1f4a55', to: '#0c1c26', loop: true, alpha: 0.36 })
  const pull = spray({ shape: 'spark', n: 340, at: HEART.clone(), speed: [2, 7], life: [0.5, 1.3], size: [0.012, 0.03], from: '#38b8ff', to: '#ffffff', heat: 2, cool: 9, swirl: 3.4, suck: true, loop: true, stretch: 0.16 })
  const land3 = SKULLS.map((p) => ({
    ring: spray({ shape: 'smoke', n: 34, at: V(p.x, 0.4, 0), speed: [6, 12], flat: 0, life: [0.4, 0.9], size: [0.5, 1.3], from: '#7a93a0', to: '#40535e', drag: 2, curl: 0.8 }),
    fire: spray({ shape: 'ember', n: 420, at: p.clone(), speed: [1, 11], life: [0.5, 1.7], size: [0.03, 0.11], from: '#e6ffff', to: '#1aa0ff', heat: 8, cool: 2, drag: 2.4, curl: 1.6, gravity: -1.4 }),
    sparks: spray({ shape: 'spark', n: 520, at: p.clone(), speed: [4, 24], life: [0.2, 0.9], size: [0.018, 0.05], from: '#ffffff', to: '#46c8ff', heat: 14, cool: 2, drag: 3, gravity: 9, stretch: 2.2 }),
    sand: spray({ shape: 'pixel', n: 300, at: p.clone(), speed: [1, 8], life: [0.6, 1.6], size: [0.03, 0.09], from: '#8f7159', to: '#3a2820', heat: 1.1, drag: 1.2, gravity: 9 }),
    shock: new Shock(),
  }))
  const crumble = spray({ shape: 'pixel', n: 900, at: V(0, 2.2, 0), box: [3.6, 3, 1.4], speed: [0.4, 4], life: [0.6, 1.9], over: 0.5, size: [0.03, 0.1], from: '#8f7159', to: '#3a2820', heat: 1.2, drag: 0.8, gravity: 9 })
  const crumb = new Rubble(PAL.soul, 160, { size: 4, speed: 3.2, gravity: 13, drag: 0.6, rough: 0.95, metal: 0, dir: V(0, 0.5, 0), box: 3 }, 41)
  const boom = {
    core: spray({ shape: 'spark', n: 1900, at: HEART.clone(), speed: [26, 92], life: [0.35, 1.5], size: [0.02, 0.06], from: '#ffffff', to: '#4fb8ff', heat: 17, cool: 2, drag: 2.3, gravity: 3, stretch: 2.8 }),
    ember: spray({ shape: 'ember', n: 1400, at: HEART.clone(), box: [2, 2, 2], speed: [9, 34], life: [0.8, 3.4], size: [0.025, 0.09], from: '#f0ffff', to: '#2a7cff', heat: 8, cool: 1.4, drag: 1.4, curl: 3 }),
    dust: spray({ shape: 'smoke', n: 170, at: V(0, 1.2, 0), speed: [16, 34], flat: 0.03, life: [0.9, 2.4], over: 0.12, size: [1.6, 4.6], from: '#8aa0ac', to: '#22323c', drag: 0.9, curl: 2 }),
    smoke: spray({ shape: 'smoke', n: 90, at: HEART.clone(), box: [2, 1, 2], speed: [3, 16], life: [0.5, 1.5], size: [1.4, 3.8], from: '#5a7c90', to: '#1a2a38', drag: 2.2, curl: 2 }),
    bone: spray({ shape: 'shard', n: 360, at: HEART.clone(), speed: [4, 26], life: [0.9, 2.4], size: [0.05, 0.18], from: '#d8e6ec', to: '#50606a', heat: 1.6, cool: 0.8, drag: 1, gravity: 4 }),
    wave: new Shock(),
    wave2: new Shock(),
    roar: new Shock(),
  }
  const rubble = [
    new Rubble(PAL.soul, 520, { size: 7, speed: 26, gravity: 7, drag: 0.8, rough: 0.95, metal: 0, dir: V(0, 0.8, 0.3), box: 4 }, 43),
    new Rubble(PAL.fossil, 240, { size: 8, speed: 25, gravity: 6, drag: 0.8, rough: 0.7, metal: 0, dir: V(0, 0.8, 0.3), box: 8 }, 45),
    new Rubble(PAL.wither, 160, { size: 6, speed: 22, gravity: 5, drag: 0.9, rough: 0.5, metal: 0.1, dir: V(0, 0.9, 0.3), box: 2 }, 47),
  ]
  for (const r of [...rubble, crumb]) scene.add(r.root)
  const shocks = [...land3.map((b) => b.shock), boom.wave, boom.wave2, boom.roar]
  for (const s of shocks) film.warpScene.add(s.warp), scene.add(s.rim)
  const halo = spray({ shape: 'ember', n: 420, at: V(0, 3, 0), box: [8, 6, 4], speed: [0.1, 0.9], life: [1.6, 4], size: [0.02, 0.06], from: '#e8fbff', to: '#3a9cff', heat: 5, cool: 1.6, curl: 1.6, loop: true })
  const arcs = spray({ shape: 'spark', n: 260, at: V(0, 3.4, 0), box: [6.4, 2.4, 0.6], speed: [0.6, 4], life: [0.12, 0.42], size: [0.012, 0.035], from: '#ffffff', to: '#58c8ff', heat: 14, cool: 4, drag: 2, loop: true, stretch: 2.4 })

  /* ── Время и звук ── */
  let real = 0, T = 0, hold = 0, boomAt = Infinity, started = false, popped = -1, struck = false
  let hits: number[] = []
  const tone = new Color(TONE.base), want = new Color(TONE.base), white = new Color(1, 1, 1), c1 = new Color(), c2 = new Color(), cold = new Color('#bfe0ff')
  const v1 = o(), v2 = o()
  const voice = new Voice(['wit-wind', 'wit-choir', 'wit-skull-1', 'wit-skull-2', 'wit-skull-3', 'wit-birth', 'wit-roar', 'wit-charge', 'wit-boom', 'wit-after', 'wit-bolt', 'chord-relic', 'sigh', 'hero-thud'])
  const said = new Set<string>()
  const say = (on: boolean, f: string, gain = 1, more: { rate?: number; from?: number; pan?: number; loop?: boolean } = {}, id = f) => {
    if (on && !said.has(id)) said.add(id), voice.play(real, f, gain, more)
  }
  const askAt = () => (hits.length < 3 ? (hits.length ? hits[hits.length - 1]! + 0.5 : INTRO) : hits.length === 3 ? hits[2]! + BIRTH * 0.62 : Infinity)
  function hit(): boolean {
    if (T < askAt() || hits.length > 3) return false
    hits.push(T)
    return true
  }
  function begin() {
    T = real = hold = 0
    hits = []
    boomAt = Infinity
    popped = -1
    struck = false
    tone.set(TONE.base), want.set(TONE.base)
    all.forEach((s) => s.stop())
    for (const s of [ash, souls, fog]) s.fire(-7)
    ;[...rubble, crumb].forEach((r) => r.fire(1e9, HEART))
    for (const i of [land, totem]) (i.u.uBlastT.value = 0), (i.u.uWaveK.value = 0), (i.u.uGone.value = 0)
    totem.mesh.visible = coffer.root.visible = wither.root.visible = true
    star.root.visible = false
    star.pose(0, 0)
    wither.white(0)
    voice.clear(), said.clear()
    started = true
  }

  const DROP = 0.16
  function step(dtReal: number) {
    if (!started) begin()
    real += dtReal
    const since = T - boomAt
    let rate = 1
    if (since >= 0) rate = at(since, [[0, 1], [0.24, 1], [0.34, 0.24], [0.44, 0.24], [0.64, 1, E.in2]])
    if (hold > 0) (hold -= dtReal), (rate = 0)
    // Вещь ещё едет по сети: Иссушитель дрожит в замедлении, пока она не придёт.
    if (hits.length >= 3 && since < 0 && T > hits[2]! + DROP + BIRTH * 0.84 && star.stall(dtReal)) rate = 0.05
    const dt = dtReal * rate
    T += dt
    // Череп долетел: удар.
    for (let i = 0; i < Math.min(3, hits.length); i++) if (popped < i && T >= hits[i]! + DROP) land_(i)
    if (hits.length >= 3 && boomAt === Infinity && T >= hits[2]! + DROP + BIRTH) blow()
    speak(T - boomAt)
    draw(dt, dtReal)
  }
  function land_(i: number) {
    popped = i
    want.set(TONE.hit[i]!)
    const p = SKULLS[i]!, b = land3[i]!
    c1.copy(want).lerp(white, 0.3)
    b.fire.tint(c1, want), b.sparks.tint(white, want)
    for (const s of [b.ring, b.fire, b.sparks, b.sand]) s.fire(T)
    b.shock.fire(T, p, 12 + i * 2, 0.6, c1, 0.9)
    bolts[i]!.fire(T, V(p.x + (i - 1) * 9 + 3, 46, -16), V(p.x, p.y + 0.6, 0), 0.32 + i * 0.1)
    bolts[i]!.u.uC.value.copy(want).lerp(white, 0.4)
    hold = 0.045 + i * 0.012
    rig.trauma = Math.min(1, rig.trauma + 0.7 + i * 0.1)
    rig.kick((i - 0.5) * 1.6, -3.2, 3.6 + i, (i % 2 ? -1 : 1) * 1.1)
    if (i === 2) boom.roar.fire(T + BIRTH * 0.34, V(0, 5.6, 0), 13, 0.75, c1.set('#ff5a48'), 0.75), crumble.fire(T + 0.12), crumb.fire(T + 0.14, V(0, 2.4, 0))
  }
  function blow() {
    boomAt = T
    hold = 0.1
    want.set(TONE.last)
    tone.copy(want)
    // Взрыв начинается после стоп-кадра.
    const go = T + 0.001
    boom.wave.fire(go, HEART, 60, 1.25, cold, 1.3)
    boom.wave2.fire(go + 0.1, HEART, 28, 0.7, white, 0.7)
    for (const s of [boom.core, boom.ember, boom.dust, boom.smoke, boom.bone]) s.fire(go)
    boom.smoke.lit(cold, 2), boom.dust.lit(cold, 0.9)
    rubble.forEach((r) => r.fire(go, HEART))
    rig.trauma = 1
    voice.play(real, 'wit-boom', 1)
  }
  function speak(since: number) {
    say(T >= 0, 'wit-wind', 0.45, { loop: true })
    say(since > 1, 'wit-wind', 0.35, { loop: true }, 'wind2')
    say(T > 0.5, 'wit-choir', 0.5)
    for (let i = 0; i < 3; i++) say(hits[i] !== undefined && T > hits[i]!, 'wit-skull-' + (i + 1), 0.85 + i * 0.05, { pan: [-0.3, 0.3, 0][i] })
    if (hits.length >= 3) {
      const x = T - hits[2]! - DROP
      say(x > 0.1, 'wit-birth', 0.6)
      say(x > 0.7, 'wit-roar', 0.9)
      const s = BIRTH - x
      say(s < 1.7 && boomAt === Infinity, 'wit-charge', 0.85, { from: Math.max(0, 1.7 - s) })
      if (s < 0.2 && boomAt === Infinity && !said.has('hush')) said.add('hush'), voice.quiet(real, 80)
    }
    say(since > 0.5, 'wit-after', 0.7)
    say(since > STRIKE, 'wit-bolt', 1)
    say(since > STRIKE - 0.36, 'chord-relic', 0.95)
    say(since > STRIKE + 0.1, 'sigh', 0.45)
    say(since > NAME, 'hero-thud', 0.7)
  }
  /** Молния находит героя и когда бьёт имя. */
  const STRIKE = 1.72, NAME = 2.5

  function draw(dt: number, dtReal: number) {
    const n = hits.length
    const h = (i: number) => (hits[i] === undefined ? -1 : T - hits[i]! - DROP)
    // Стоп-кадр взрыва — рисунок тушью: негатив, следом позитив. Иссушитель в нём ещё цел, взрыва ещё нет.
    const ink = T >= boomAt && T - boomAt < 0.0005 && hold > 0 ? (hold > 0.05 ? 1 : -1) : 0
    const since = ink ? -1 : T - boomAt, after = since >= 0
    const birth = ink ? 0.95 : n >= 3 ? sat(h(2) / BIRTH) : 0
    const calm = ramp(since, 0.6, 1.6), show = ramp(since, STRIKE, STRIKE + 0.25)
    if (after && since > 0.7) want.set(TONE.calm)
    if (!after && birth > 0.72) want.copy(c2.set('#ff3527')).lerp(c1.set('#bfe9ff'), ramp(birth, 0.72, 0.95))
    tone.lerp(want, 1 - Math.exp(-dtReal * (after ? 3.2 : 8)))
    let pop = 0
    for (let i = 0; i < 3; i++) if (h(i) >= 0) pop = Math.max(pop, Math.exp(-h(i) * 7.5))
    // Белое моргание перед взрывом: всё чаще.
    const blink = birth > 0.5 && !after && !ink ? (Math.sin(birth ** 5 * 74) > 0.1 ? ramp(birth, 0.5, 0.95) : 0) : 0

    let flash = 0
    if (after && !struck && since > STRIKE) (struck = true), bolts[3]!.fire(T, V(7, 48, -14), V(star.root.position.x, star.root.position.y + 0.6, 0.2), 0.5), (rig.trauma = 0.75), rig.kick(0, 1, 3, 0.6)
    bolts.forEach((b) => (flash = Math.max(flash, b.update(T))))
    // Зарницы в тучах по пути.
    const far = !after ? Math.max(0, Math.sin(T * 3.1 + 1) * Math.sin(T * 7.3)) ** 6 * 1.6 + (T > 0.75 && T < 1.0 ? 1.3 : 0) : 0

    const u = sky.u
    u.uT.value = T
    u.uTone.value.copy(tone)
    u.uDeep.value.set('#07131c').lerp(c1.copy(tone).multiplyScalar(0.07), 0.4)
    u.uCorona.value = after ? mix(1.25, 1.05, calm) + show * 0.25 + flash * 0.5 : 0.9 + n * 0.28 + birth * 0.9
    u.uFlash.value = flash * 2.2 + far
    u.uFlashAt.value.set(popped === 1 || after ? 0.5 : -0.5, 0.45, -1)
    u.uClear.value = after ? ramp(since, 0.05, 1.25, E.out2) * 1.5 : 0
    u.uSwirl.value = T * 0.05 + birth * 0.9
    // В финале затмение встаёт за героем нимбом: направление — от камеры через его грудь.
    const nimb = ramp(since, 0.7, 1.4)
    u.uSun.value.set(0, 0.24, -1).normalize()
    if (nimb > 0) u.uSun.value.lerp(v1.copy(star.root.position).add(v2.set(0, 0.62, 0)).sub(rig.pos).normalize(), nimb).normalize()
    u.uR.value = mix(0.15, 0.315, nimb)
    u.uDim.value = after ? mix(0.72, 0.8, calm) : mix(1, 0.5, ramp(birth, 0.55, 0.95))
    ;(scene.fog as unknown as { color: Color; density: number }).color.copy(tone).multiplyScalar(0.075).lerp(c2.set('#07141c'), 0.55)
    ;(scene.fog as unknown as { density: number }).density = after ? 0.013 : 0.021

    sunLight.color.copy(tone).lerp(white, 0.45)
    sunLight.intensity = after ? mix(3.4, 2.6, calm) + flash * 6 : 2.6 + pop * 2 + flash * 7 + far * 1.4
    fill.color.copy(tone).lerp(white, 0.2)
    fill.groundColor.set('#0b2a34')
    fill.intensity = after ? mix(0.4, 1.05, show) : 0.42 + flash * 0.9
    rim.uRimC.value.copy(tone).lerp(white, 0.3)
    rim.uRimK.value = after ? 2.2 + show * 1.2 : 1.3 + pop * 1.6 + birth
    rim.uRimD.value.set(0.1, 0.5, -1)
    flames.u.uT.value = T
    flames.u.uC.value.copy(tone).lerp(c1.set('#24d4ff'), n < 1 ? 1 : 0.25)
    flames.u.uK.value = after ? Math.max(0, 1 - since * 6) : 0.5 + pop * 0.7 + birth * 0.2
    flames.u.uWind.value = 0.12 + Math.sin(T * 2.3) * 0.08
    land.mat.emissiveIntensity = after ? 2.4 * Math.max(0, 1 - since) : 2.4 + pop * 3
    side.color.copy(flames.u.uC.value)
    side.position.set(-4.2, 1.3, 3.2)
    side.intensity = after ? 0 : 17 + Math.sin(T * 13) * 2 + pop * 20
    front.color.set(after ? '#f4f8ff' : '#ffd2a0')
    front.position.set(after ? 5.2 : 2.6, after ? 5.4 : 4.4, after ? 5.6 : 6.4)
    front.intensity = after ? 128 * show : 34 + birth * 20
    boomLamp.color.copy(c1.copy(tone).lerp(white, 0.4))
    boomLamp.distance = 70
    if (after) boomLamp.position.set(0, 4.2, 0.4), (boomLamp.intensity = 620 * Math.exp(-since * 2.6))
    else boomLamp.position.set(SKULLS[Math.max(0, popped)]!.x * 1.4, 5.2, 2.6), (boomLamp.intensity = pop * 260 + flash * 120)

    /* Тотем, сундук, Иссушитель. */
    const lift = E.io(sat((birth - 0.12) / 0.6)) * 2.1
    const sway = Math.sin(T * 1.7) * 0.08
    const imp = birth > 0.965 && !after ? 1 - (birth - 0.965) / 0.035 : 1
    const crumbled = h(2) > 0.14
    totem.mesh.visible = !crumbled && !after
    totem.mat.emissive.copy(tone).lerp(white, 0.25)
    totem.mat.emissiveIntensity = [0.25, 1.1, 2.4, 5][Math.min(3, popped + 1)]! + pop * 9 + at(T, [[1.55, 0], [1.75, 3.2], [2.2, 0.8], [2.6, 0]]) * (n ? 0 : 1) + (n ? 0.4 * Math.sin(T * 9) : 0)
    totem.u.uWaveK.value = 0
    const thump = pop * 0.11
    totem.mesh.position.y = -0.62 - thump
    const cy = 2.27 - thump + lift + (birth ? sway : 0)
    const tremble = after ? 0 : 0.05 + pop * 0.5 + birth ** 3 * 0.9 + at(T, [[1.5, 0], [2.1, 0.32], [2.6, 0.1]])
    coffer.root.visible = !after
    coffer.root.scale.setScalar((1 / 16) * 1.22 * imp)
    coffer.root.position.set(0, cy, 0)
    coffer.root.rotation.y = Math.sin(T * 0.8) * 0.04 * (birth ? 2 : 1)
    coffer.pose(Math.max(0, Math.sin(T * 17)) * 0.09 * tremble + birth * 0.12, tremble * 0.8, T)
    coffer.cracks.k = [0, 0.18, 0.34, 0.5][Math.min(3, n && popped + 1)]! + birth * 0.34
    coffer.cracks.glow = 1.9 + pop * 6 + birth * 2 + Math.sin(T * 9) * 0.6 + blink * 5
    const warm = c2.copy(WARM).lerp(tone, sat(n * 0.5) * (popped >= 0 ? 1 : 0))
    coffer.cracks.tone.copy(warm)
    heart.mesh.visible = !after
    heart.mesh.position.set(0, cy + 0.72, 0.3)
    heart.u.uT.value = T
    heart.u.uC.value.copy(warm)
    heart.u.uK.value = 0.12 + pop * 0.4 + birth * 0.22 + at(T, [[1.4, 0], [2.0, 0.07], [2.7, 0.05]])
    core.color.copy(warm)
    core.position.set(0, cy + 0.7, 1.4)
    core.intensity = after ? 0 : 5 + pop * 18 + birth * 9

    const w = wither.bones
    wither.root.visible = !after
    wither.root.position.set(0, cy + 0.55, 0)
    wither.root.scale.setScalar(imp)
    w.spine!.visible = crumbled
    ;(['left', 'right', 'mid'] as const).forEach((b, i) => {
      const head = w[b]!, fallT = hits[i] === undefined ? -1 : (T - hits[i]!) / DROP
      const fall = fallT < 0 ? 0 : E.in2(sat(fallT))
      // Пока не ударил — черепа кружат высоко в темноте, видны одни глаза.
      const orbit = T * 0.8 + i * 2.1
      v1.set(Math.cos(orbit) * 5.4, 6.6 + Math.sin(orbit * 1.7) * 0.7, Math.sin(orbit) * 3 - 3.4)
      const seat = v2.set([-1.25, 1.25, 0][i]!, 4.35 - thump, 0)
      const k = 1 / 0.105
      // Место в мире → в кости: фигура повёрнута на пол-оборота.
      const wx = fall < 1 ? mix(v1.x, seat.x, fall) : crumbled ? seat.x * 0.84 : seat.x
      const wy = fall < 1 ? mix(v1.y + 5 * Math.sin(fall * Math.PI) * 0.4, seat.y, fall) : crumbled ? cy + 1.94 + Math.sin(T * 2.2 + i * 2) * 0.05 : seat.y
      const wz = fall < 1 ? mix(v1.z, seat.z, fall) : 0
      head.position.set(-(wx - 0) * k, (wy - wither.root.position.y) * k, -wz * k)
      const roar = birth ? at(birth, [[0.26, 0], [0.36, 1], [0.62, 0.7], [0.8, 0.2], [0.9, 1]]) : pop * (popped === i ? 0.7 : 0.1)
      head.rotation.set(birth ? -0.34 * roar + Math.sin(T * 7 + i) * 0.05 * birth : fall < 1 ? 0.35 : 0.06, fall < 1 ? -orbit * 0.4 * (1 - fall) : (i === 0 ? 0.22 : i === 1 ? -0.22 : 0) + Math.sin(T * 1.3 + i * 2) * 0.1, (i - 1) * -0.06 * birth)
      w[b + 'j']!.rotation.x = -roar * 0.62
    })
    w.spine!.rotation.set(Math.sin(T * 1.9) * 0.04, 0, 0)
    wither.glow = 1.6 + pop * 3 + birth * 2 + far
    wither.white(blink)

    /* Земля: удар поднимает кольцо, взрыв уносит долину до горизонта. */
    const lh = popped >= 0 ? h(popped) : -1
    land.u.uWaveR.value = after ? since * 30 : lh * 15
    land.u.uWaveK.value = after ? 3.4 * Math.exp(-since * 1.3) : lh >= 0 ? (0.4 + popped * 0.2) * Math.exp(-lh * 2) : 0
    land.u.uBlast.value = 1.25
    land.u.uBlastT.value = after ? Math.max(0.0001, since) : 0
    land.u.uFree.value = 4.4
    land.u.uTorn.value = 0.5
    land.u.uGone.value = ramp(since, 0.62, 1.45, E.lin)
    for (const r of rubble) r.gone = ramp(since, 0.6, 1.3, E.lin)
    // Взрыв — форма, а не россыпь: купол, столб до туч, за ним второй купол.
    for (const [m, d0, len, size] of [[dome, 0, 0.72, 15], [dome2, 0.07, 1.05, 27]] as const) {
      const x = (since - d0) / len
      m.mesh.visible = after && x > 0 && x < 1
      m.mesh.scale.setScalar(Math.max(0.01, E.out3(sat(x)) * size))
      m.u.uT.value = T * 2.2, m.u.uHole.value = mix(0.12, 0.86, sat(x) ** 1.3), m.u.uK.value = (m === dome ? 1.15 : 0.6) * ramp(x, 0, 0.1) * (1 - sat(x) ** 2)
    }
    pillar.mesh.visible = after && since < 1.3
    pillar.mesh.scale.x = pillar.mesh.scale.z = Math.max(0.01, at(since, [[0, 0.2], [0.09, 3.4, E.out3], [0.5, 2.1], [1.25, 0, E.in2]]))
    pillar.u.uT.value = T, pillar.u.uC.value.set('#4aa8ff'), (pillar.u.uK.value = 2.4 * (1 - ramp(since, 0.7, 1.3)))
    blaze.mesh.visible = after && since < 1.5
    blaze.u.uT.value = T * 2
    blaze.u.uC.value.set('#58b8ff')
    blaze.u.uK.value = after ? 1.7 * Math.exp(-since * 2.8) * (1 - ramp(since, 0.9, 1.5)) : 0

    /* Герой: силуэт в темноте, молния зажигает крылья. */
    star.root.visible = since > 0.75
    const up = ramp(since, 0.75, 1.45, E.out3)
    // После имени герой показывает вещь: полный оборот, на спине к зрителю — два сильных взмаха.
    const turn = ramp(since, NAME + 0.55, NAME + 3.1, E.io), beat = ramp(since, NAME + 1.1, NAME + 1.5) * (1 - ramp(since, NAME + 2.5, NAME + 3.1))
    star.root.position.set(mix(0, -1.55, ramp(since, NAME - 0.35, NAME + 0.4)), mix(-2.6, 2.7, up) + Math.sin(T * 1.8) * 0.07 + beat * 0.12, 0)
    star.root.rotation.y = mix(-0.7, 0.08, up) + turn * Math.PI * 2 + Math.sin((since - NAME - 3.1) * 0.9) * 0.22 * ramp(since, NAME + 3.1, NAME + 3.6)
    star.u.uFlap.value = since < STRIKE - 0.12 ? -0.85 : at(since, [[STRIKE - 0.12, -0.85], [STRIKE + 0.16, 0.6, E.back], [STRIKE + 0.6, 0.08]]) + Math.sin((since - STRIKE) * 3.2) * (0.22 + beat * 0.16) * ramp(since, STRIKE + 0.5, STRIKE + 1)
    star.u.uGain.value = 1.4 + flash * 1.5
    star.u.uSheen.value = -0.4 + ((since - STRIKE - 0.2) % 3) * 2.8
    star.u.uThruC.value.set('#59c4ff')
    star.u.uThru.value = show * (0.9 + 0.5 * Math.sin(T * 17) * Math.sin(T * 5.3) + flash * 3)
    star.pose(at(since, [[1, 0.9], [STRIKE, 0.7], [STRIKE + 0.35, 0.1]]), since > STRIKE ? 1 : 0)
    star.update(dt)
    arcs.fire(-3), halo.fire(-4)
    arcs.alpha = show, halo.alpha = show
    arcs.tint(white, c1.set('#58c8ff'))
    ;(arcs.s.at as Vector3).set(star.root.position.x, star.root.position.y + 0.5, 0.2)
    pull.fire(-3, v1.set(0, cy + 0.7, 0))
    pull.alpha = after ? 0 : 0.1 + birth * (rig.still ? 0.6 : 1.2)
    pull.tint(tone, white)
    souls.tint(c1.copy(flames.u.uC.value).lerp(white, 0.5), flames.u.uC.value)
    souls.alpha = after ? Math.max(0, 1 - since * 3) + show * 0 : 1
    fog.tint(c1.copy(tone).multiplyScalar(0.24).lerp(c2.set('#1d3038'), 0.4), c2.copy(tone).multiplyScalar(0.07))
    boom.dust.alpha = 1 - ramp(since, 0.6, 1.1), boom.smoke.alpha = 1 - ramp(since, 0.5, 1)
    fog.alpha = after ? 0.24 * (1 - calm * 0.5) : 0.26
    all.forEach((s) => s.update(T))
    ;[...rubble, crumb].forEach((r) => r.update(T))
    shocks.forEach((s) => s.update(T))

    camera(birth, since, after)

    film.sun.copy(after && since < 1.2 ? v1.copy(HEART) : v1.set(0, 24, -100))
    film.rayTone.copy(tone).lerp(white, 0.35)
    look.rays = after ? mix(0.8, 0.5, calm) + flash * 0.5 : 0.6 + pop * 0.5 + flash * 0.6
    look.bloom = after ? 0.13 + flash * 0.1 : 0.14 + pop * 0.08 + blink * 0.12
    look.streak = 0.08 + flash * 0.28 + (after ? 0.24 * Math.exp(-since * 2) : pop * 0.16 + blink * 0.2)
    look.exposure = after ? at(since, [[0, 0.16], [0.045, 0.32], [0.12, 0.66], [1.0, 0.86], [1.5, 0.8], [STRIKE, 0.72], [STRIKE + 0.06, 1.35], [STRIKE + 0.5, 1.06]]) : at(T, [[0, 0.2], [0.5, 1.08]]) * mix(1, 0.8, ramp(birth, 0.8, 0.97)) + flash * 0.08
    // Без белой пелены: миг удара и так держат молния и проявка.
    look.flash = 0
    film.flashTone.set('#e8f6ff')
    look.ca = pop * 0.016 + (after ? 0.026 * Math.exp(-since * 2.4) : birth * 0.006) + flash * 0.006
    look.vig = 0.66
    look.ink = ink
    look.con = 0.38
    look.sat = 1.08
    look.black = at(real, [[0, 1], [0.35, 0]])
    film.lift.set('#06202c').multiplyScalar(0.45)
    S.draw(T, dtReal)
  }

  function camera(birth: number, since: number, after: boolean) {
    // Сквозь рёбра низко над огнём, крупно на замок, потом назад — весь тотем.
    const p = v1.set(at(T, [[0, -5.2], [0.8, 2.2], [1.7, 0.55], [2.15, 0.5], [INTRO, -0.4]]), at(T, [[0, 5.4], [0.8, 1.6], [1.7, 2.75], [2.15, 2.85], [INTRO, 1.55]]), at(T, [[0, 31], [0.85, 15.5], [1.7, 3.3, E.out3], [2.15, 3.05], [INTRO, 8.3, E.io]]))
    const l = v2.set(at(T, [[0, 1.5], [1.7, 0]]), at(T, [[0, 4.8], [0.9, 3.6], [1.7, 2.95], [2.15, 2.95], [INTRO, 3.75]]), 0)
    rig.fov = at(T, [[0, 66], [0.9, 60], [1.7, 40], [2.15, 38], [INTRO, 52]])
    rig.roll = at(T, [[0, -0.22], [0.8, 0.12], [1.7, 0]])
    const idle = Math.max(0, T - INTRO)
    if (!rig.still) (p.x += Math.sin(idle * 0.55) * 0.7), (p.z -= Math.min(1, idle * 0.2))
    if (birth > 0) {
      // Обходим поднимающегося снизу: он вырастает на фоне затмения.
      const b = ramp(birth, 0.02, 0.5, E.io), f = ramp(birth, 0.5, 0.95, E.io)
      p.lerp(new Vector3(mix(2.7, 1.25, f), mix(1.0, 2.5, f), mix(6.0, 4.0, f)), b)
      l.lerp(new Vector3(0, mix(4.7, 5.35, f), 0), b)
      rig.fov = mix(rig.fov, 54 - f * 8, b)
      rig.roll = 0.07 * b
      rig.trauma = Math.max(rig.trauma, birth ** 3 * 0.55)
    }
    if (after) {
      // Волна подбрасывает камеру: долина видна до горизонта.
      const b = E.out5(sat(since / 1.3)), e = ramp(since, 0.68, 1.5, E.io)
      p.set(mix(1.25, -3.5, b), mix(2.5, 14.5, b), mix(4.0, 30, b)).lerp(new Vector3(0.35 + (rig.still ? 0 : Math.sin(T * 0.25) * 0.35), 2.25, mix(5.6, 6.2, ramp(since, NAME - 0.4, NAME + 0.6)) - (rig.still ? 0 : ramp(since, 3.6, 9) * 0.5)), e)
      l.set(0, mix(5.2, 4.6, b), mix(0, -9, b)).lerp(new Vector3(0.05, 2.75, 0), e)
      rig.fov = mix(at(since, [[0, 70], [0.8, 56]]), 42, e)
      rig.roll = at(since, [[0, 0.1], [0.5, -0.26, E.out3], [1.6, 0]])
    }
    rig.pos.copy(p)
    rig.look.copy(l)
  }

  const ready = Promise.all([Promise.race([star.load('WARDEN_WINGS', 'WINGS'), new Promise((ok) => setTimeout(ok, 8000))]), voice.ready]).then(() => S.warm())
  return {
    stage: S, hero: star, since: () => T - boomAt,
    focus: () => (T >= boomAt && T - boomAt > 0.7 ? star.root.position : hits.length >= 3 && T < boomAt ? wither.root.position : HEART),
    step, hit, cues: voice.log, ready,
    asks: () => boomAt === Infinity && T >= askAt() && hits.length <= 3,
    named: () => sat((T - boomAt - NAME) / 0.22),
    resize: (w, hh, r) => S.resize(w, hh, r),
    restart: begin,
    time: () => real,
    over: () => T - boomAt > 5.5,
  }
}
