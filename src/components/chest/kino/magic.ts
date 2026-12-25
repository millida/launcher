import { Color, FogExp2, Quaternion, Vector3 } from 'three'
import { landHero, perform } from './act'
import { CARDS, Cards, Hat, HATS, Spot, velvet } from './cards'
import { Cloth } from './cloth'
import { Coffer } from './coffer'
import type { Show } from './end'
import { BREEDS, Critter } from './glade'
import { Isle, type Kind } from './isle'
import { at, E, mix, ramp } from './keys'
import { hash } from './paint'
import { Blaze, rim } from './stage'
import { AuroraSky } from './worlds'

/**
 * Шапки. Сцена фокусника: изумрудный занавес, один прожектор, сундук в цилиндре. Удар — и из-под крышки веером летят
 * карты и встают хороводом; второй — выглядывает кролик; третий — вся колода сворачивается вихрем вокруг сундука.
 * Свет гаснет, хлопок — ящика нет: карты в зал, занавес настежь, с неба сыплются шляпы, одна — на голову герою.
 */
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const SIZE = 2.6 / 16, FLOOR = 0.5
const LAST = 1.9, REVEAL = 1.55, NAME = 3.15

function boards() {
  const out = new Map<string, Kind>()
  for (let x = -17; x <= 17; x++)
    for (let z = -11; z <= 12; z++) {
      const r = Math.hypot(x, z), rim_ = Math.abs(r - 5.4) < 0.55
      out.set(x + ',0,' + z, rim_ ? 'gild' : r < 5 ? ((x + z) & 1 ? 'black' : 'plank') : 'plank')
      out.set(x + ',-1,' + z, 'black')
    }
  // Порталы по бокам: колонны с золотом держат занавес.
  for (const s of [-1, 1])
    for (let y = 1; y < 17; y++) for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) out.set(s * (11 + a) + ',' + y + ',' + (-6 - b), y < 3 || y % 5 === 0 ? 'gild' : 'black')
  return out
}

export function magicShow(canvas: HTMLCanvasElement): Show {
  return perform(canvas, 801, ({ S, star, spray, always, shock }) => {
    const { scene, rig, film, key, fill, lamps } = S, look = film.look
    const sky = new AuroraSky()
    sky.u.uA.value.set('#2affa0'), sky.u.uB.value.set('#2a7aff'), sky.u.uMoon.value.set(0.16, 0.46, -1).normalize(), (sky.u.uMoonR.value = 0.1)
    scene.add(sky.mesh)
    const land = new Isle(boards())
    scene.add(land.mesh)
    // Занавес: две половины по три полотна и ламбрекен сверху.
    const drapes = [-1, 1].flatMap((s) => [0, 1, 2].map((i) => { const c = new Cloth(4.2, 14, 7, velvet(i * 3 + s, s > 0), undefined, i * 2 + (s > 0 ? 1 : 0)); c.u.uFold.value = 0.34; c.mesh.position.set(s * (1.95 + i * 3.7), 14.4, -6.4 - i * 0.14); scene.add(c.mesh); return { c, s, i } }))
    const top = [-2, -1, 0, 1, 2].map((i) => { const c = new Cloth(5.2, 3, 7, velvet(i + 20, false), undefined, i + 9); c.u.uFold.value = 0.4; c.mesh.position.set(i * 4.9, 15.2, -5.7); scene.add(c.mesh); return c })
    const deck = new Cards(1.12)
    const hats = Array.from({ length: 16 }, (_, i) => { const x = new Hat(HATS[i % HATS.length]!, 0.082 + hash(i, 7) * 0.02); scene.add(x.root); return x })
    const rabbit = new Critter({ ...BREEDS.rabbit!, coat: ['#5a4a3a', '#7a6650', '#967f66', '#b09a80', '#cab69c'], belly: ['#a89a88', '#c4b8a6', '#dcd2c2'] }, 0.088, 3), cap = new Hat('top', 0.05)
    rabbit.root.add(cap.root)
    const beam = new Spot(0.3, 3.4, 17), sideA = new Spot(0.24, 2.4, 19), sideB = new Spot(0.24, 2.4, 19)
    const coffer = new Coffer('hats')
    coffer.root.scale.setScalar(SIZE)
    const burst = new Blaze(8), inside = new Blaze(3.2)
    burst.mesh.position.set(0, 2.4, 0)
    scene.add(deck.mesh, rabbit.root, beam.mesh, sideA.mesh, sideB.mesh, coffer.root, burst.mesh, inside.mesh)
    S.reflect(sky.mesh, [{ at: V(6, 7, 9), color: '#e8fff0', k: 16, size: 2.6 }, { at: V(-9, 5, 7), color: '#7affc0', k: 10, size: 2.6 }, { at: V(0, 9, -9), color: '#bfffe0', k: 16, size: 4.5 }, { at: V(2, -4, 8), color: '#c89040', k: 8, size: 4 }])
    key.position.set(-5, 20, 10)
    const front = lamps[0]!, core = lamps[1]!, back = lamps[2]!, foot = lamps[3]!

    const dust = always({ shape: 'ember', n: 420, at: V(0, 5, -1), box: [18, 10, 14], speed: [0.05, 0.3], life: [4, 9], size: [0.01, 0.03], from: '#eafff4', to: '#7ad8a8', heat: 1.8, curl: 1.4, loop: true })
    const hitFx = [0, 1, 2].map((i) => ({
      glint: spray({ shape: 'spark', n: 380, at: V(0, 2.4, 1.3), speed: [3, 18], dir: V(0, 0.5, 1), cone: 0.9, life: [0.25, 0.9], size: [0.016, 0.048], from: '#fffbe0', to: ['#4affa0', '#ffd24a', '#ff5a6a'][i]!, heat: 10, cool: 2.4, drag: 3, gravity: 6, stretch: 2.1 }),
      star: spray({ shape: 'pixel', n: 150, at: V(0, 3, 0.4), speed: [3, 11], dir: V(0, 1, 0.2), cone: 0.7, life: [0.8, 2], size: [0.04, 0.1], from: '#fff0a0', to: '#2ac880', heat: 2, drag: 1.7, gravity: 5, curl: 2 }),
      shock: shock(),
    }))
    const pull = spray({ shape: 'ember', n: 460, at: V(0, 2.8, 0), speed: [4, 10], life: [0.6, 1.5], over: LAST - 0.2, size: [0.02, 0.05], from: '#4affa0', to: '#fffbe0', heat: 4, cool: 9, swirl: 3, suck: true })
    const boom = [
      spray({ shape: 'spark', n: 820, at: V(0, 2.4, 0), box: [1.2, 1.2, 1.2], speed: [10, 44], life: [0.3, 1.2], size: [0.02, 0.06], from: '#fffbe0', to: '#2aff9a', heat: 9, cool: 2.4, drag: 2.6, gravity: 6, stretch: 2.4 }),
      spray({ shape: 'pixel', n: 700, at: V(0, 2.2, 0), speed: [5, 24], dir: V(0, 1, 0.3), cone: 0.7, life: [1, 2.8], size: [0.045, 0.12], from: '#ffe88a', to: '#1fb868', heat: 2, drag: 1.4, gravity: 5, curl: 2.4 }),
      // Хлопок фокусника: зелёный дым столбом, ящик исчезает в нём.
      spray({ shape: 'smoke', n: 46, at: V(0, 1.4, 0), box: [1.6, 2, 1.6], speed: [2, 9], life: [0.45, 1.05], size: [0.7, 1.8], from: '#5af0a8', to: '#2a9a6a', drag: 2.4, curl: 2, alpha: 0.6 }),
      spray({ shape: 'smoke', n: 24, at: V(0, 0.8, 0), speed: [7, 18], flat: 0.06, life: [0.5, 1.3], size: [0.6, 1.8], from: '#c8ffe4', to: '#3aa878', drag: 2, curl: 1.4, alpha: 0.7 }),
    ]
    const wave = shock(), wave2 = shock()
    const poof = spray({ shape: 'smoke', n: 22, at: V(0, 0.8, 0.4), speed: [3, 10], flat: 0.12, life: [0.4, 1], size: [0.35, 0.95], from: '#8affc8', to: '#1a6a48', drag: 2.4, curl: 1 })
    const glitter = spray({ shape: 'ember', n: 420, at: V(0, 5, -1.5), box: [15, 9, 8], speed: [0.2, 0.9], dir: V(0, -1, 0), cone: 0.4, life: [3, 6], size: [0.016, 0.05], from: '#fff0a0', to: '#5affb0', heat: 4.5, cool: 2, curl: 1.8, loop: true })
    const c1 = new Color(), white = new Color(1, 1, 1), v1 = V(0, 0, 0), v2 = V(0, 0, 0), v3 = V(0, 0, 0), q1 = new Quaternion(), q2 = new Quaternion(), ax = V(0, 0, 0), spot = V(0, FLOOR + 1.52, 0.6), lamp = V(0, 16.5, 5), UP = V(0, 1, 0), aim = V(0, 0, 0)
    let landed = false

    return {
      intro: 2.75, last: LAST, reveal: REVEAL, name: NAME,
      tones: { base: '#bfffe0', hit: ['#4affa0', '#ffe07a', '#7affc8'], last: '#eafff0' },
      sounds: ['hat-bed', 'hat-hit-1', 'hat-hit-2', 'hat-hit-3', 'hat-roll', 'hat-boom', 'hat-open', 'hat-land', 'chord-rare', 'sigh'],
      prize: ['MILLIDA_COSMO_HAT', 'HAT'],
      chest: V(0, 1.9, 0),
      begin: () => void (landed = false),
      hit(i, T) {
        const b = hitFx[i]!
        b.glint.fire(T), b.star.fire(T)
        b.shock.fire(T, v1.set(0, 2.2, 1.2), 9 + i * 2, 0.6, c1.set('#a8ffd0').lerp(white, 0.3), 0.8)
        if (i === 2) pull.fire(T + 0.1)
      },
      blow(T) {
        boom.forEach((s) => s.fire(T))
        wave.fire(T, v1.set(0, 2.4, 0), 30, 0.9, c1.set('#a8ffd8'), 1)
        wave2.fire(T + 0.07, v1, 15, 0.6, c1.set('#ffe8a0'), 0.6)
      },
      // Карты у самой камеры: время вязнет, видно масти.
      rate: (s) => at(s, [[0, 1], [0.2, 1], [0.3, 0.26], [0.52, 0.26], [0.74, 1, E.in2]]),
      speak(say, { T, h, n, xs, since }) {
        say(T >= 0, 'hat-bed', 0.55, { loop: true })
        for (let i = 0; i < 3; i++) say(n > i && h(i) >= 0, 'hat-hit-' + (i + 1), 0.9 + i * 0.03)
        say(xs > 0.1, 'hat-roll', 0.9)
        say(since >= 0, 'hat-boom', 1)
        say(since > 0.45, 'hat-open', 0.8)
        say(since > REVEAL, 'hat-land', 0.95)
        say(since > REVEAL - 0.05, 'chord-rare', 0.9)
        say(since > REVEAL + 0.5, 'sigh', 0.4)
        say(since > 1.4, 'hat-bed', 0.45, { loop: true }, 'bed2')
      },
      draw(now) {
        const { T, n, h, last, x, xs, since, after, pop, tone, still } = now
        const show = ramp(since, REVEAL, REVEAL + 0.25), dark = ramp(x, 0.9, 0.95) * (after ? 0 : 1), open = ramp(since, 0.3, 1.25, E.io)
        sky.u.uT.value = T, sky.u.uK.value = 0.75
        ;(scene.fog as FogExp2).color.set('#04140e'), ((scene.fog as FogExp2).density = 0.012)

        /* Занавес колышется, на ударах дёргается, после взрыва разлетается в стороны. */
        for (const { c, s, i } of drapes) {
          c.u.uT.value = T
          c.u.uWind.value = 0.5 + pop * 1.4 + open * (1 - ramp(since, 1.2, 2.2)) * 2.4
          c.u.uTug.value.set(s * open * 1.6 * (1 - ramp(since, 1.1, 1.9)), 0, pop * 0.7 + (after ? 1.4 * Math.exp(-since * 2.4) : 0))
          c.mesh.position.x = s * (1.95 + i * 3.7 * (1 - open * 0.72) + open * 7.6)
          c.mesh.scale.x = 1 - open * 0.5
          c.u.uFold.value = 0.34 + open * 0.3
        }
        top.forEach((c) => ((c.u.uT.value = T), (c.u.uWind.value = 0.4 + pop)))

        /* Свет: один прожектор на сундук; на взрыве включается всё. */
        const lx = after ? star.root.position.x * ramp(since, REVEAL, REVEAL + 0.3) : at(T, [[0, -7], [1.3, 1.6], [1.9, 0]])
        const lit = (T < 0.4 ? 0 : 1) * (1 - dark)
        aim.set(lx, FLOOR, after ? 0.6 : 0)
        beam.aim(lamp, aim), beam.u.uT.value = T, beam.u.uC.value.set(after ? '#fff6e0' : '#d8ffec'), (beam.u.uK.value = lit * (0.62 + pop * 0.2 - (after ? 0.44 : 0)))
        const sw = Math.sin(T * 0.8) * (still ? 0.4 : 1)
        sideA.aim(v1.set(-9, 15, 2), v2.set(-3.4 + sw * 2, FLOOR, -2)), sideB.aim(v1.set(9, 15, 2), v2.set(3.4 - sw * 2, FLOOR, -2))
        for (const [s, col] of [[sideA, '#2affa0'], [sideB, '#ffc84a']] as const) (s.u.uT.value = T), s.u.uC.value.set(col), (s.u.uK.value = (after ? 0.22 : n >= 2 ? 0.34 : 0) * (1 - dark))
        key.color.set('#d8ffe8'), (key.intensity = (after ? 1.0 + show * 0.9 : 0.3) * (1 - dark * 0.85))
        fill.color.set('#3aa078'), fill.groundColor.set('#5a4424'), (fill.intensity = (after ? 0.7 : 0.26) * (1 - dark * 0.8))
        rim.uRimC.value.set('#8affc8').lerp(c1.copy(tone), n ? 0.3 : 0), (rim.uRimK.value = 1.2 + pop + show * 0.9), rim.uRimD.value.set(0.1, 0.45, -1)
        front.color.set('#fff4e0'), front.position.set(after ? 4.4 : 2.6, after ? 5 : 6.4, after ? 6 : 6.2), (front.distance = after ? 34 : 13)
        front.intensity = (after ? 60 + 150 * show : 135) * lit
        core.color.copy(tone), core.position.set(0, after ? 2.8 : 2.4, after ? 1.4 : 0.6), (core.distance = after ? 50 : 16)
        core.intensity = after ? 330 * Math.exp(-since * 3.2) : (pop * 14 + ramp(x, 0.3, 0.9) * 34) * (1 - dark)
        back.color.set('#2affa0'), back.position.set(-5, 4.4, -4), (back.distance = 20), (back.intensity = (14 + (after ? 40 : 0)) * (1 - dark))
        foot.color.set('#ffb84a'), foot.position.set(5.4, 1.6, 2.6), (foot.distance = 18), (foot.intensity = (18 + (after ? 16 : 0)) * (1 - dark))
        land.mat.emissiveIntensity = 0.35
        land.u.uWaveR.value = after ? since * 18 : n ? last * 12 : 0, (land.u.uWaveK.value = after ? 0.4 * Math.exp(-since * 2.6) : 0)

        /* Сундук в цилиндре. */
        const jolt = last >= 0 ? Math.exp(-last * 5) * Math.sin(last * 30) : 0
        const lift = ramp(x, 0.1, 0.85, E.io), shake = Math.sin(T * mix(22, 50, x)) * ramp(x, 0.2, 1) * (1 - dark)
        const lid = n === 0 ? at(T, [[1.7, 0], [1.78, 0.12], [1.9, 0.01], [2.1, 0.01], [2.18, 0.16], [2.32, 0]]) : n === 1 ? mix(0.55, 0.16, ramp(last, 0.1, 0.5)) : n === 2 ? 0.16 + 0.44 * ramp(last, 0.12, 0.34, E.back) : mix(0.6, 0.1, ramp(xs, 0.1, 0.3)) + Math.abs(shake) * 0.12
        coffer.root.visible = !after
        coffer.root.scale.set(SIZE * (1 + pop * 0.03), SIZE * (1 - pop * 0.04), SIZE * (1 + pop * 0.03))
        coffer.root.position.set(jolt * 0.1, FLOOR + lift * 1.1, -pop * 0.22)
        coffer.root.rotation.set(-pop * 0.1, -0.3 + jolt * 0.06 + E.in2(ramp(x, 0.05, 0.93, E.lin)) * Math.PI * 4, jolt * 0.06 + shake * 0.04)
        coffer.pose(lid, 0.05 + pop * 0.3 + ramp(x, 0.3, 1) * 0.4, T)
        coffer.cracks.k = ramp(x, 0.25, 0.9) * 0.7, (coffer.cracks.glow = (1.4 + pop * 4 + x * 5) * (1 - dark * 0.4)), coffer.cracks.tone.set('#6affb4')
        inside.mesh.visible = !after, inside.mesh.position.set(0, 2.4 + lift * 1.1, 0.6)
        inside.u.uT.value = T, inside.u.uC.value.set('#4affa0'), (inside.u.uK.value = (pop * 0.35 + ramp(x, 0.3, 0.9) * 0.6) * (1 - dark))
        burst.mesh.visible = after && since < 1
        burst.u.uT.value = T * 2, burst.u.uC.value.set('#4affa0'), (burst.u.uK.value = after ? 0.42 * Math.exp(-since * 7) : 0)

        /* Кролик: выглянул на втором ударе, спрятался на третьем; потом сидит у ног в своём цилиндре. */
        const peep = after ? 0 : n === 2 ? ramp(h(1), 0.22, 0.46, E.back) : n >= 3 ? 1 - ramp(xs, 0, 0.14) : 0
        cap.root.position.set(0, 1.2, 0.42), (cap.root.rotation.x = -0.12), (cap.root.visible = after)
        rabbit.root.visible = after ? since > 2.95 : peep > 0.01
        if (!after) rabbit.root.position.set(0.42, FLOOR + mix(-0.2, 0.72, peep), 0.34), rabbit.root.rotation.set(0, Math.sin(T * 1.7) * 0.4, 0), rabbit.pose(T * 5, 0, 1)
        else {
          // Герой отошёл влево — и на его место выскакивает кролик: между героем и именем он никому не мешает.
          const k = ramp(since, 2.95, 3.75, E.out2), hop = Math.abs(Math.sin(k * Math.PI * 3)) * (1 - k) * 1.2
          rabbit.root.position.set(mix(6.5, 0.22, k), FLOOR + hop + Math.max(0, Math.sin(since * 4.2)) * 0.05, 0.7), rabbit.root.rotation.set(0, mix(-1.5, 0.1, ramp(since, 3.6, 3.9)), 0), rabbit.pose(T * 8, 1 - k, k, 1)
        }

        /* Карты: веер из-под крышки → хоровод → вихрь → в зал → медленный листопад. */
        for (let i = 0; i < CARDS; i++) {
          const wave_ = i < 34 ? 0 : i < 80 ? 1 : 2, t = h(wave_), r1 = hash(i, 11), r2 = hash(i, 12), r3 = hash(i, 13)
          let k = 0
          if (!after && t >= 0) {
            const e = ramp(t, 0.02 + r1 * 0.24, 0.6 + r1 * 0.3, E.out3), sp = 0.55 + r2 * 0.3, a = i * 2.39996 + T * sp + (n >= 3 ? E.in2(x) * 16 : 0)
            const R = mix(3.3 + r3 * 1.7, 1.75 + r3 * 0.25, ramp(x, 0.1, 0.72)), ahead = ramp(Math.cos(a), -0.1, 0.55), y = FLOOR + mix(mix(0.9 + r2 * 4.2, 4.5 + r2 * 1.5, ahead), 1.1 + ((i * 0.618) % 1) * 3.6, ramp(x, 0.1, 0.7)) + Math.sin(T * 1.3 + i) * 0.14
            v1.set(Math.sin(a) * R, y, Math.cos(a) * R * 0.9)
            v3.set(Math.sin(i) * 0.4, 2.3, 0.7).lerp(v1, e)
            // Стоят лицом наружу, верхом к небу; вылетая — кувыркаются.
            q1.setFromAxisAngle(UP, a + (r1 - 0.5) * 0.5), ax.set(r1 - 0.5, r2 - 0.5, r3 - 0.5).normalize(), q2.setFromAxisAngle(ax, (1 - e) * 14 + (r3 - 0.5) * 0.5 * (1 - x)), q1.multiply(q2)
            k = Math.min(1, t * 9) * (1 - dark * 0.6)
          } else if (after) {
            const fly = i < 110
            if (fly) {
              // Веером в зал: часть проносится мимо самой камеры.
              const th = r1 * 6.283, sp = 7 + r2 * 13, up = (r3 - 0.28) * 9, d = (1 - Math.exp(-since * 1.5)) / 1.5
              v3.set(Math.sin(th) * sp * d, 2.6 + up * d * 1.2 - 1.3 * since * since * 0.5, (Math.cos(th) * 0.6 + 0.55) * sp * d)
              if (v3.y < FLOOR + 0.04) v3.y = FLOOR + 0.04 + i * 0.0004
              const land_ = v3.y < FLOOR + 0.1 ? 1 : 0
              ax.set(r2 - 0.5, r1 - 0.5, r3 - 0.5).normalize(), q1.setFromAxisAngle(ax, since * (6 + r1 * 8))
              if (land_) q1.setFromAxisAngle(V(1, 0, 0), -Math.PI / 2 + (r2 > 0.5 ? Math.PI : 0)), q2.setFromAxisAngle(V(0, 0, 1), th), q1.multiply(q2)
              // Кто лёг у героя под ногами или летит в лицо — убираем.
              k = 1 - ramp(since, 1.1 + r2 * 0.5, 1.7 + r2 * 0.5) * (land_ && Math.hypot(v3.x, v3.z - 0.6) > 1.6 && v3.z < 5 ? 0 : 1)
            } else {
              const life = 6, u = ((T * 0.9 + r1 * life) % life) / life, s = 1 + Math.floor(r2 * 3) * 0.2
              v3.set((r3 - 0.5) * 17 + Math.sin(T * 1.1 + i) * 0.5, mix(10.5, FLOOR + 0.1, u), -2.4 - r2 * 2.6)
              q1.setFromAxisAngle(ax.set(1, r1, 0.3).normalize(), T * 1.6 * s + i)
              k = ramp(since, 1, 1.7) * Math.min(1, u * 8, (1 - u) * 8)
            }
          }
          deck.put(i, v3, q1, k)
        }
        deck.done()

        /* Шляпы: дождём, скачут и ложатся вокруг героя полукругом. */
        hats.forEach((o, i) => {
          const t = since - 0.62 - (i % 8) * 0.075
          o.root.visible = after && t > 0
          if (!o.root.visible) return
          const a = ((i + 0.5) / hats.length - 0.5) * 2.7, R = 3.5 + (i % 3) * 1.15, hx = Math.sin(a) * R * 1.25, hz = 1.4 - Math.cos(a) * R
          const fall = 0.52, y0 = 11
          let y: number, spin = 0
          if (t < fall) (y = mix(y0, 0, (t / fall) ** 2)), (spin = (1 - t / fall) * 7)
          else { const u = t - fall, b1 = 0.46, b2 = 0.26; y = u < b1 ? Math.sin((u / b1) * Math.PI) * 1.5 : u < b1 + b2 ? Math.sin(((u - b1) / b2) * Math.PI) * 0.45 : 0; spin = u < b1 ? (1 - u / b1) * -2.4 : 0 }
          o.root.position.set(hx, FLOOR + y, hz)
          o.root.rotation.set(spin * 0.8, i * 1.3 + spin, (i % 2 ? 1 : -1) * 0.1 + spin * 0.4)
        })

        if (since > REVEAL && !landed) (landed = true), poof.fire(T), (rig.trauma = 0.45), rig.kick(0, -2.6, 0.6, 0)
        landHero(star, now, { spot, from: 0.92, reveal: REVEAL, name: NAME, drop: 8, still })
        star.u.uThruC.value.set('#c8ffe0')
        if (after) glitter.fire(T - since - 6)
        glitter.alpha = ramp(since, 1, 2), void dust

        /* Камера: из-за кулис за лучом прожектора к сундуку; хлопок — назад, в зал. */
        const p = v1.set(at(T, [[0, -6.4], [1.0, -3.4], [1.8, 0.9], [2.75, 0.4]]), at(T, [[0, 5.6], [1.0, 3.2], [1.8, 2.3], [2.75, 2.1]]), at(T, [[0, 11.5], [1.0, 9.4], [1.8, 5.2, E.out3], [2.75, 8.6, E.io]]))
        const l = v2.set(at(T, [[0, -3.4], [1.3, 0.2], [1.8, 0]]), at(T, [[0, 1.6], [1.0, 2.0], [1.8, 2.3], [2.75, 2.95]]), 0)
        rig.fov = at(T, [[0, 60], [1.0, 52], [1.8, 41], [2.75, 46]])
        rig.roll = at(T, [[0, -0.12], [1.0, 0.05], [1.8, 0]])
        const idle = Math.max(0, T - 2.75)
        if (!still) (p.x += Math.sin(idle * 0.55) * 0.6), (p.z -= Math.min(1, idle * 0.2))
        if (n >= 3) {
          const f = ramp(x, 0.06, 0.8, E.io)
          p.lerp(new Vector3(0.6, 1.5, 7), f), l.lerp(new Vector3(0, 3.0, 0), f)
          rig.fov = mix(rig.fov, 50, f)
          rig.trauma = Math.max(rig.trauma, ramp(x, 0.2, 1) * 0.36 * (1 - dark))
        }
        if (after) {
          const e = ramp(since, 0.8, 1.45, E.io)
          p.set(0.6, mix(1.5, 1.9, Math.min(1, since * 2)), mix(7, 10.4, E.out3(Math.min(1, since / 0.55)))).lerp(new Vector3(0.35 + (still ? 0 : Math.sin(T * 0.25) * 0.3), 2.05, mix(7, 7.7, ramp(since, NAME - 0.4, NAME + 0.6)) - (still ? 0 : ramp(since, 3.6, 9) * 0.5)), e)
          l.set(0, mix(3, 3.8, ramp(since, 0, 0.4)), 0).lerp(new Vector3(0.05, 2.65, 0), e)
          rig.fov = mix(at(since, [[0, 50], [0.4, 66]]), 42, e)
          rig.roll = at(since, [[0, 0], [0.4, 0.06], [1.2, 0]])
        }
        rig.pos.copy(p), rig.look.copy(l)

        film.sun.copy(after ? v1.copy(rig.pos).addScaledVector(sky.u.uMoon.value, 200) : lamp), film.rayTone.set('#d8ffe8')
        look.rays = after ? 0.4 * open : 0.2 + pop * 0.2
        look.bloom = 0.11 + pop * 0.05 + (after ? 0.05 * Math.exp(-since * 2) : 0)
        look.streak = 0.05 + pop * 0.12 + (after ? 0.16 * Math.exp(-since * 2.4) : 0)
        look.exposure = (after ? at(since, [[0, 0.95], [0.08, 1.05], [REVEAL - 0.1, 0.96], [REVEAL + 0.4, 1.05]]) : at(T, [[0, 0.3], [0.5, 1.1]])) * (1 - dark * 0.2)
        look.ca = pop * 0.012 + (after ? 0.02 * Math.exp(-since * 2.4) : 0)
        look.vig = 0.62, look.con = 0.32, look.sat = 1.1
        film.lift.set('#04201a').multiplyScalar(0.35)
      },
    }
  })
}
