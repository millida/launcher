import { Color, FogExp2, Vector3 } from 'three'
import { landHero, perform } from './act'
import { DanceFloor, Equalizer, Lasers, MirrorBall, Speaker } from './club'
import { Coffer } from './coffer'
import type { Show } from './end'
import { at, E, mix, ramp } from './keys'
import { Blaze, rim } from './stage'
import { AuroraSky } from './worlds'

/**
 * Эмоции. Пустой ночной клуб: эквалайзер еле дышит, сундук-бумбокс качает головой. Удар — и включились колонки, второй —
 * лазеры, третий — весь зал. Ритм частит, свет стягивается к сундуку, всё гаснет — и дроп: конфетти, лазеры веером,
 * герой приземляется на танцпол и танцует ту самую эмоцию.
 */
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const SIZE = 2.6 / 16
const LAST = 2.0, REVEAL = 1.5, NAME = 3.1
/** Доля до взрыва и после: петли ожидания (2,2 с) и развязки (3 с) смыкаются ровно на счёт. */
const BEAT = 0.55, DROP = 0.5
const NEON = ['#ff2aa8', '#7a3aff', '#22c8ff', '#ffc62a', '#ff5ad0', '#4affc8']

export function partyShow(canvas: HTMLCanvasElement): Show {
  return perform(canvas, 601, ({ S, star, spray, always, shock }) => {
    const { scene, rig, film, key, fill, lamps } = S, look = film.look
    const sky = new AuroraSky()
    sky.u.uA.value.set('#ff2aa8'), sky.u.uB.value.set('#5a2aff'), sky.u.uMoon.value.set(0, -1, 0)
    scene.add(sky.mesh)
    const floor = new DanceFloor(), eq = new Equalizer(15), ball = new MirrorBall(1.5)
    ball.root.position.set(0, 9.6, -4)
    const speakers = [-1, 1].map((s, i) => { const x = new Speaker(0.125, i + 3); x.root.position.set(s * 7.4, 0, -4.6); x.root.rotation.y = -s * 0.5; scene.add(x.root); return x })
    const lasers = new Lasers([-9, -6.4, -3.8, 3.8, 6.4, 9, -7.6, 7.6, -5, 5].map((x, i) => V(x, 13.5, -9 + (i % 3))), NEON)
    const coffer = new Coffer('emotes')
    coffer.root.scale.setScalar(SIZE)
    const burst = new Blaze(8), inside = new Blaze(3.2)
    burst.mesh.position.set(0, 2.4, 0)
    scene.add(floor.mesh, eq.mesh, ball.root, lasers.root, coffer.root, burst.mesh, inside.mesh)
    S.reflect(sky.mesh, [{ at: V(6, 7, 9), color: '#ffb0e8', k: 14, size: 2.6 }, { at: V(-9, 5, 7), color: '#7ab0ff', k: 12, size: 2.6 }, { at: V(0, 6, -13), color: '#ff4ac0', k: 20, size: 4.5 }, { at: V(2, -4, 8), color: '#7a3aff', k: 9, size: 4 }])
    key.position.set(-6, 18, 9)
    key.color.set('#e0d0ff')
    const front = lamps[0]!, core = lamps[1]!, left = lamps[2]!, right = lamps[3]!

    const haze = always({ shape: 'smoke', n: 46, at: V(0, 2.6, -6), box: [30, 5, 14], speed: [0.1, 0.5], life: [8, 14], size: [2.4, 6], from: '#5a2a90', to: '#2a1450', loop: true, alpha: 0.12 })
    const dust = always({ shape: 'ember', n: 340, at: V(0, 4.5, -2), box: [26, 8, 18], speed: [0.05, 0.4], life: [4, 9], size: [0.012, 0.034], from: '#ffb8f0', to: '#8ac8ff', heat: 2.2, curl: 1.8, loop: true })
    const hitFx = [0, 1, 2].map((i) => ({
      glint: spray({ shape: 'spark', n: 420, at: V(0, 2, 1.3), speed: [3, 19], dir: V(0, 0.5, 1), cone: 0.9, life: [0.25, 0.9], size: [0.016, 0.05], from: '#ffffff', to: NEON[i]!, heat: 11, cool: 3, drag: 3, gravity: 5, stretch: 2.1 }),
      conf: spray({ shape: 'pixel', n: 200, at: V(0, 2.6, 0.5), speed: [4, 13], dir: V(0, 1, 0.3), cone: 0.6, life: [0.9, 2.2], size: [0.05, 0.12], from: NEON[i + 1]!, to: NEON[i]!, heat: 1.6, drag: 1.7, gravity: 5, curl: 2.4 }),
      shock: shock(),
    }))
    const pull = spray({ shape: 'ember', n: 520, at: V(0, 2.4, 0), speed: [4, 11], life: [0.6, 1.5], over: LAST - 0.2, size: [0.02, 0.055], from: '#ff5ad0', to: '#ffffff', heat: 4, cool: 9, swirl: 3, suck: true })
    // Конфетти шести цветов: из сундука фонтаном и с потолка.
    const party = NEON.map((c, i) => spray({ shape: 'pixel', n: 420, at: V(0, 2.2, 0), speed: [6, 27], dir: V((i - 2.5) * 0.24, 1, 0.35), cone: 0.55, box: [1.6, 1.2, 1.6], over: 0.16, life: [1.4, 3.6], size: [0.055, 0.15], from: c, to: c, heat: 1.7, cool: 1.1, drag: 1.4, gravity: 5.2, curl: 3 }))
    const rain = NEON.map((c, i) => spray({ shape: 'pixel', n: 46, at: V(0, 6, -1.5), box: [17, 8, 9], speed: [0.5, 1.4], dir: V(Math.sin(i), -3, 0), cone: 0.3, life: [3.4, 6.4], size: [0.05, 0.125], from: c, to: c, heat: 1.5, curl: 2.4, loop: true }))
    const boom = [
      spray({ shape: 'spark', n: 760, at: V(0, 2.2, 0), box: [1.4, 1.4, 1.4], speed: [12, 48], life: [0.3, 1.2], size: [0.02, 0.06], from: '#ffd0f4', to: '#ff3ab8', heat: 7, cool: 3, drag: 2.6, gravity: 5, stretch: 2.4 }),
      spray({ shape: 'smoke', n: 24, at: V(0, 0.7, 0), speed: [6, 17], flat: 0.08, life: [0.5, 1.3], size: [0.7, 2], from: '#c86ae0', to: '#3a1a70', drag: 2, curl: 1.4, alpha: 0.6 }),
    ]
    const wave = shock(), wave2 = shock()
    const thud = spray({ shape: 'smoke', n: 16, at: V(0, 0.2, 0), speed: [4, 11], flat: 0.06, life: [0.3, 0.8], size: [0.3, 0.8], from: '#ff9ae8', to: '#6a3ab0', drag: 2.4, curl: 0.8, alpha: 0.7 })
    const c1 = new Color(), white = new Color(1, 1, 1), v1 = V(0, 0, 0), v2 = V(0, 0, 0), spot = V(0, 1.52, 0.4)
    let landed = false, power = 0, count = 0

    return {
      intro: 2.75, last: LAST, reveal: REVEAL, name: NAME,
      tones: { base: '#b85aff', hit: ['#ff4ab8', '#4ab8ff', '#ffc84a'], last: '#ff9ae8' },
      sounds: ['emo-bed', 'emo-drop', 'emo-hit-1', 'emo-hit-2', 'emo-hit-3', 'emo-build', 'emo-boom', 'emo-land', 'chord-epic', 'sigh'],
      prize: ['MANIAC_DANCE', 'EMOTE'],
      chest: V(0, 1.4, 0),
      begin: () => ((landed = false), (power = 0.12), (count = 0)),
      hit(i, T) {
        const b = hitFx[i]!
        b.glint.fire(T), b.conf.fire(T)
        b.shock.fire(T, v1.set(0, 1.6, 1.2), 10 + i * 3, 0.6, c1.set(NEON[i]!).lerp(white, 0.35), 0.9)
        if (i === 2) pull.fire(T + 0.1)
      },
      blow(T) {
        for (const s of [...boom, ...party]) s.fire(T)
        wave.fire(T, v1.set(0, 1.8, 0), 32, 0.9, c1.set('#ff8ae0'), 1)
        wave2.fire(T + 0.08, v1, 16, 0.6, c1.set('#8ad8ff'), 0.7)
      },
      rate: (s) => at(s, [[0, 1], [0.24, 1], [0.34, 0.32], [0.56, 0.32], [0.76, 1, E.in2]]),
      speak(say, { T, h, n, xs, since }) {
        say(T >= 0, 'emo-bed', 0.55, { loop: true })
        for (let i = 0; i < 3; i++) say(n > i && h(i) >= 0, 'emo-hit-' + (i + 1), 0.9 + i * 0.03)
        say(xs > 0.1, 'emo-build', 0.9)
        say(since >= 0, 'emo-boom', 1)
        // Начинаем не с первой доли: время во взрыве вязнет, и дальше бочка бьёт ровно под вспышки зала.
        say(since > 0.35, 'emo-drop', 0.8, { loop: true, from: 0.181 })
        say(since > REVEAL, 'emo-land', 0.9)
        say(since > REVEAL - 0.05, 'chord-epic', 0.6)
      },
      draw(now) {
        const { T, dtReal, n, last, x, since, after, pop, tone, still } = now
        const show = ramp(since, REVEAL, REVEAL + 0.25)
        // Гаснет всё на миг перед дропом: тишина и темнота.
        const dark = ramp(x, 0.9, 0.95) * (after ? 0 : 1)
        const want = after ? 1 : [0.12, 0.42, 0.68, 0.95][n]!
        power += (want - power) * (1 - Math.exp(-dtReal * 7))
        const pw = power * (1 - dark)
        // Доля: на заряде частит вдвое, вчетверо.
        const beat = after ? since / DROP : x > 0 ? (count += now.dt / mix(BEAT, 0.11, x * x)) : (count = T / BEAT)
        const ph = beat - Math.floor(beat), kick = Math.exp(-ph * 5.5) * (0.35 + 0.65 * pw)

        sky.u.uT.value = T, sky.u.uK.value = 0.16 + pw * 0.3
        ;(scene.fog as FogExp2).color.set('#0a0418'), ((scene.fog as FogExp2).density = 0.018)
        for (const u of [floor.u, eq.u]) (u.uBeat.value = beat + 40), (u.uPow.value = pw), (u.uT.value = T)
        eq.u.uFlat.value = dark
        floor.u.uR.value = after ? since * 17 : n ? last * 13 : -9
        floor.u.uRk.value = after ? 1.6 * Math.exp(-since * 1.5) : n ? Math.exp(-last * 2.2) : 0
        floor.u.uIn.value = ramp(x, 0.15, 0.6) * (1 - dark)
        const sp = n >= 1 || after ? 1 : 0.12
        speakers.forEach((s) => s.pump(kick * sp + (n ? pop * 0.6 : 0), 0.3 + (sp > 0.5 ? 1.5 : 0.2) * (0.5 + kick) * (1 - dark)))
        const on = after ? 10 : n >= 3 ? 10 : n === 2 ? 6 : 0
        lasers.aim(after ? since * 1.5 + 3 : T * 1.2, on, (after ? 0.75 + 0.5 * kick : 0.5 + kick * 0.5) * (1 - dark) * (n >= 3 && !after ? 1 - 0.6 * x : 1), after ? at(since, [[0, 2.2], [0.8, 1.2, E.out2]]) : mix(1.1, 0.1, ramp(x, 0.1, 0.85)))
        ball.root.rotation.y = T * 0.6

        fill.color.set('#8a5aff'), fill.groundColor.copy(tone).multiplyScalar(0.8), (fill.intensity = (0.3 + 0.3 * pw + show * 0.35) * (1 - dark * 0.8))
        key.intensity = (0.9 + show * 0.9) * (1 - dark * 0.7)
        rim.uRimC.value.set('#ff8ae0').lerp(c1.set('#8ac8ff'), 0.5 + 0.5 * Math.sin(beat * 1.57))
        rim.uRimK.value = 1.5 + pop + kick * 0.5 + show * 0.6
        rim.uRimD.value.set(0, 0.4, -1)
        front.color.set('#fff0f8'), front.position.set(after ? 4.4 : 3, after ? 4.6 : 3.6, after ? 5.8 : 6.4), (front.distance = 34)
        front.intensity = (after ? 55 + 150 * show : 90) * (1 - dark * 0.92)
        core.color.copy(tone), core.position.set(0, 2.2, after ? 1.4 : 0.6), (core.distance = after ? 50 : 16)
        core.intensity = after ? 300 * Math.exp(-since * 3.4) + 14 * kick : pop * 16 + kick * 10 + ramp(x, 0.3, 0.9) * 40 * (1 - dark)
        left.color.set('#ff2aa8'), left.position.set(-6, 3.4, -1.5), (left.distance = 20), (left.intensity = (20 + 70 * pw * (0.4 + kick)) * (1 - dark))
        right.color.set('#2ab8ff'), right.position.set(6, 3.4, -1.5), (right.distance = 20), (right.intensity = (20 + 70 * pw * (0.4 + kick)) * (1 - dark))

        /* Бумбокс качает в такт; на заряде отрывается от пола и крутится. */
        const jolt = last >= 0 ? Math.exp(-last * 5) * Math.sin(last * 30) : 0
        const lift = ramp(x, 0.1, 0.9, E.io), shake = Math.sin(T * mix(24, 50, x)) * ramp(x, 0.2, 1) * (1 - dark)
        const nod = still || T < 2 ? kick * ramp(T, 1.2, 1.8) : kick, sq = (nod * 0.05 + pop * 0.03) * (x > 0 ? 1 - lift : 1)
        coffer.root.visible = !after
        coffer.root.scale.set(SIZE * (1 + sq), SIZE * (1 - sq * 1.3), SIZE * (1 + sq))
        coffer.root.position.set(jolt * 0.1, lift * 1.15, -pop * 0.22)
        const spin = E.in2(ramp(x, 0.05, 0.93, E.lin)) * Math.PI * 4
        coffer.root.rotation.set(-pop * 0.1 + shake * 0.03, -0.3 + jolt * 0.06 + spin, (Math.floor(beat) % 2 ? 1 : -1) * nod * 0.05 * (1 - lift) + jolt * 0.06 + shake * 0.03)
        coffer.pose(nod * 0.16 * (1 - lift) + pop * 0.3 + ramp(x, 0.4, 0.9) * 0.24 * (1 - dark), 0.05 + pop * 0.3 + ramp(x, 0.3, 1) * 0.4, T)
        coffer.mats.forEach((m) => (m.emissiveIntensity = (0.7 + kick * 2.2 + x * 1.5) * (1 - dark * 0.8)))
        coffer.cracks.k = ramp(x, 0.25, 0.9) * 0.75, (coffer.cracks.glow = (1.4 + pop * 4 + x * 5) * (1 - dark * 0.4)), coffer.cracks.tone.set('#ff8ae0')
        inside.mesh.visible = !after
        inside.mesh.position.set(0, 1.9 + lift * 1.15, 0.6)
        inside.u.uT.value = T, inside.u.uC.value.set('#ff5ad0'), (inside.u.uK.value = (pop * 0.4 + ramp(x, 0.3, 0.9) * 0.65) * (1 - dark))
        burst.mesh.visible = after && since < 1
        burst.u.uT.value = T * 2, burst.u.uC.value.set('#ff5ac8'), (burst.u.uK.value = after ? 0.75 * Math.exp(-since * 7) : 0)

        if (since > REVEAL && !landed) (landed = true), thud.fire(T), (rig.trauma = 0.45), rig.kick(0, -2.6, 0.6, 0)
        landHero(star, now, { spot, from: 0.86, reveal: REVEAL, name: NAME, drop: 8, still, spin: false })
        star.u.uThruC.value.set('#ff9ae8')
        for (const s of rain) if (after) s.fire(T - since - 6), (s.alpha = ramp(since, 0.8, 1.8))
        haze.alpha = 0.04 + pw * 0.03, void dust

        /* Камера: проезд вдоль пола под шар к сундуку; дроп — низом и назад; герой по центру танцпола. */
        const p = v1.set(at(T, [[0, -5.5], [1.0, -3], [1.8, 0.9], [2.75, 0.35]]), at(T, [[0, 7.4], [1.0, 3.0], [1.8, 1.5], [2.75, 1.6]]), at(T, [[0, 13], [1.0, 9.6], [1.8, 5.0, E.out3], [2.75, 8.4, E.io]]))
        const l = v2.set(0, at(T, [[0, 4.4], [1.0, 2.2], [1.8, 1.4], [2.75, 2.3]]), at(T, [[0, -4], [1.6, 0]]))
        rig.fov = at(T, [[0, 62], [1.0, 54], [1.8, 40], [2.75, 46]])
        rig.roll = at(T, [[0, 0.16], [1.0, -0.06], [1.8, 0]])
        const idle = Math.max(0, T - 2.75)
        if (!still) (p.x += Math.sin(idle * 0.55) * 0.6), (p.z -= Math.min(1, idle * 0.2))
        if (n >= 3) {
          const f = ramp(x, 0.06, 0.8, E.io)
          p.lerp(new Vector3(-0.5, 1.0, 6.4), f), l.lerp(new Vector3(0, 2.5, 0), f)
          rig.fov = mix(rig.fov, 50, f)
          rig.trauma = Math.max(rig.trauma, ramp(x, 0.2, 1) * 0.4 * (1 - dark))
        }
        if (after) {
          const e = ramp(since, 0.75, 1.4, E.io)
          p.set(-0.5, mix(1.0, 1.5, Math.min(1, since * 2)), mix(6.4, 10.6, E.out3(Math.min(1, since / 0.55)))).lerp(new Vector3(0.35 + (still ? 0 : Math.sin(T * 0.25) * 0.3), 1.5, mix(6.9, 7.6, ramp(since, NAME - 0.4, NAME + 0.6)) - (still ? 0 : ramp(since, 3.6, 9) * 0.5)), e)
          l.set(0, mix(2.5, 4.6, ramp(since, 0, 0.4)), 0).lerp(new Vector3(0.05, 2.1, 0), e)
          rig.fov = mix(at(since, [[0, 50], [0.4, 70]]), 42, e)
          rig.roll = at(since, [[0, 0], [0.4, -0.08], [1.2, 0]])
        }
        rig.pos.copy(p), rig.look.copy(l)

        film.sun.set(0, 9.6, -4), film.rayTone.copy(tone).lerp(white, 0.3)
        look.rays = 0.16 + pw * 0.2 + pop * 0.2
        look.bloom = 0.13 + pop * 0.05 + kick * 0.02 + (after ? 0.06 * Math.exp(-since * 2) : 0)
        look.streak = 0.06 + pop * 0.14 + (after ? 0.18 * Math.exp(-since * 2.4) : 0)
        look.exposure = (after ? at(since, [[0, 0.95], [0.08, 1.05], [REVEAL - 0.1, 0.95], [REVEAL + 0.4, 1.03]]) : at(T, [[0, 0.3], [0.5, 1.1]])) * (1 - dark * 0.25)
        look.ca = pop * 0.014 + (after ? 0.022 * Math.exp(-since * 2.4) : 0)
        look.vig = 0.6, look.con = 0.32, look.sat = 1.12
        film.lift.set('#1a0838').multiplyScalar(0.3)
      },
    }
  })
}
