import { Color, Vector3 } from 'three'
import type { Show } from './end'
import { ramp, sat } from './keys'
import { Sparks, type Spray } from './sparks'
import { Shock, Stage } from './stage'
import { Voice } from './voice'
import { Star } from './wearer'

/**
 * Общий ход открытия: вход → три удара → заряд → взрыв → герой. Сцена отвечает за мир, движение и камеру, а счёт времени,
 * удары, паузы, звук и герой — здесь. Собраны так «Входной», «Эмоции» и «Шапки»; у ранних сцен этот ход свой.
 */
export interface Now {
  T: number
  real: number
  dt: number
  dtReal: number
  /** Сколько ударов сделано (не больше трёх). */
  n: number
  /** Секунд с i-го удара, −1 — ещё не было. */
  h: (i: number) => number
  /** Секунд с последнего удара. */
  last: number
  /** Заряд: 0…1 и в секундах; до третьего удара −1. */
  x: number
  xs: number
  since: number
  after: boolean
  /** Толчок последнего удара, гаснет за полсекунды. */
  pop: number
  tone: Color
  /** Запись: рука не дышит, петли стоят. */
  still: boolean
}
type Say = (on: boolean, f: string, gain?: number, more?: { rate?: number; from?: number; pan?: number; loop?: boolean }, id?: string) => void
export interface Act {
  intro: number
  last: number
  reveal: number
  name: number
  tones: { base: string; hit: [string, string, string]; last: string }
  sounds: string[]
  prize: [code: string, slot: string]
  chest: Vector3
  /** Стоп-кадр при ударе, с. */
  hold?: number
  begin?: () => void
  hit: (i: number, T: number) => void
  blow: (T: number) => void
  /** Ход времени после взрыва: у самого красивого мгновения оно вязнет. */
  rate?: (since: number) => number
  speak: (say: Say, now: Now) => void
  draw: (now: Now) => void
}
export interface Kit {
  S: Stage
  star: Star
  spray: (s: Spray) => Sparks
  shock: () => Shock
  /** Частицы, что живут всю сцену: пускать в `begin`. */
  always: (s: Spray) => Sparks
}

export function perform(canvas: HTMLCanvasElement, seed0: number, make: (k: Kit) => Act): Show {
  const S = new Stage(canvas)
  const { scene, rig, film } = S
  const star = new Star(3.0)
  star.root.visible = false
  scene.add(star.root)
  const all: Sparks[] = [], bed: Sparks[] = [], shocks: Shock[] = []
  let seed = seed0
  const spray = (s: Spray) => {
    const x = new Sparks(s, seed++)
    all.push(x), scene.add(x.mesh)
    return x
  }
  const always = (s: Spray) => {
    const x = spray(s)
    bed.push(x)
    return x
  }
  const shock = () => {
    const x = new Shock()
    shocks.push(x), film.warpScene.add(x.warp), scene.add(x.rim)
    return x
  }
  const act = make({ S, star, spray, shock, always })
  const voice = new Voice(act.sounds)
  const said = new Set<string>()
  let real = 0, T = 0, hold = 0, boomAt = Infinity, started = false
  let hits: number[] = []
  const tone = new Color(act.tones.base), want = new Color(act.tones.base)
  const say: Say = (on, f, gain = 1, more = {}, id = f) => {
    if (on && !said.has(id)) said.add(id), voice.play(real, f, gain, more)
  }
  const askAt = () => (hits.length < 3 ? (hits.length ? hits[hits.length - 1]! + 0.55 : act.intro) : hits.length === 3 ? hits[2]! + act.last * 0.7 : Infinity)
  function hit(): boolean {
    if (T < askAt() || hits.length > 3) return false
    hits.push(T)
    if (hits.length > 3) return true
    const i = hits.length - 1
    want.set(act.tones.hit[i]!)
    act.hit(i, T)
    hold = (act.hold ?? 0.035) + i * 0.01
    rig.trauma = Math.min(1, rig.trauma + 0.5 + i * 0.1)
    rig.kick((i % 2 ? 1 : -1) * 1.3, 0.7, 3.8 + i, (i % 2 ? -1 : 1) * 0.9)
    return true
  }
  function begin() {
    T = real = hold = 0
    hits = []
    boomAt = Infinity
    tone.set(act.tones.base), want.set(act.tones.base)
    all.forEach((s) => s.stop()), bed.forEach((s) => s.fire(-9))
    star.root.visible = false
    star.pose(0, 0)
    voice.clear(), said.clear()
    act.begin?.()
    started = true
  }
  function step(dtReal: number) {
    if (!started) begin()
    real += dtReal
    const since = T - boomAt, xs = hits.length >= 3 ? T - hits[2]! : -1
    let rate = since >= 0 ? (act.rate?.(since) ?? 1) : 1
    // Вещь ещё едет: заряд тянется, а не обрывается пустым кадром.
    if (xs > act.last * 0.8 && since < 0 && star.stall(dtReal)) rate = 0.05
    if (hold > 0) (hold -= dtReal), (rate = 0)
    const dt = dtReal * rate
    T += dt
    if (hits.length >= 3 && boomAt === Infinity && T >= hits[2]! + act.last) {
      boomAt = T
      hold = 0.04
      want.set(act.tones.last), tone.copy(want)
      rig.trauma = 0.9
      act.blow(T + 0.001)
    }
    draw(dt, dtReal)
  }
  function draw(dt: number, dtReal: number) {
    const h = (i: number) => (hits[i] === undefined ? -1 : T - hits[i]!)
    const n = Math.min(3, hits.length), since = T - boomAt, after = since >= 0
    let pop = 0
    for (let i = 0; i < 3; i++) if (h(i) >= 0) pop = Math.max(pop, Math.exp(-h(i) * 7))
    tone.lerp(want, 1 - Math.exp(-dtReal * 5))
    const now: Now = { T, real, dt, dtReal, n, h, last: n ? h(n - 1) : -1, x: n >= 3 && !after ? sat(h(2) / act.last) : 0, xs: n >= 3 ? h(2) : -1, since, after, pop, tone, still: rig.still }
    act.speak(say, now)
    // Перед взрывом должно стать совсем тихо.
    if (n >= 3 && h(2) > act.last - 0.08 && !after && !said.has('hush')) said.add('hush'), voice.quiet(real, 60)
    act.draw(now)
    star.update(dt)
    all.forEach((s) => s.update(T))
    shocks.forEach((s) => s.update(T))
    film.look.flash = 0
    film.look.black = 1 - ramp(real, 0, 0.35)
    S.draw(T, dtReal)
  }
  const ready = Promise.all([Promise.race([star.load(act.prize[0], act.prize[1]), new Promise((ok) => setTimeout(ok, 8000))]), voice.ready]).then(() => S.warm())
  return {
    stage: S, hero: star, since: () => T - boomAt,
    calm: act.name + 1.25,
    focus: () => (T - boomAt > 1 ? star.root.position : act.chest),
    step, hit, cues: voice.log, ready,
    asks: () => boomAt === Infinity && T >= askAt() && hits.length <= 3,
    named: () => sat((T - boomAt - act.name) / 0.22),
    resize: (w, hh, r) => S.resize(w, hh, r),
    restart: begin,
    time: () => real,
    over: () => T - boomAt > 5.5,
  }
}

/** Прыжок героя сверху: падает, приседает, отходит влево, даёт место имени и оборачивается. Одинаков у всех сцен. */
export function landHero(star: Star, now: Now, o: { spot: Vector3; from: number; reveal: number; name: number; drop: number; still: boolean; spin?: boolean }): { air: number; squash: number } {
  const { since } = now
  star.root.visible = since > o.from
  const air = sat((since - o.from) / (o.reveal - o.from))
  const squash = since > o.reveal ? Math.exp(-(since - o.reveal) * 9) * Math.sin((since - o.reveal) * 26) : 0
  // На съёмке размером героя правит запись: он не должен попасть в кадр.
  if (!o.still) star.root.scale.set(1 + squash * 0.08, 1 - squash * 0.12, 1 + squash * 0.08)
  star.root.position.set(o.spot.x - 1.5 * ramp(since, o.name - 0.35, o.name + 0.4), o.spot.y + (1 - air * air) * o.drop, o.spot.z)
  const turn = o.spin === false ? 0 : ramp(since, o.name + 0.55, o.name + 3.1)
  star.root.rotation.y = -2.4 + 2.48 * (1 - (1 - air) ** 2) + turn * Math.PI * 2 + Math.sin((since - o.name - 3.1) * 0.9) * 0.2 * ramp(since, o.name + 3.1, o.name + 3.6)
  star.u.uFlap.value = Math.sin(since * 3) * 0.1
  star.u.uGain.value = 1.3
  star.u.uSheen.value = -9
  star.u.uThru.value = 0
  const arms = since < o.reveal ? 0.8 - 0.3 * air : 0.5 - 0.42 * ramp(since, o.reveal, o.reveal + 0.3)
  star.pose(Math.max(0.08, arms), since > o.reveal - 0.3 ? 1 : 0)
  return { air, squash }
}
