import { Color, FogExp2, MeshStandardMaterial, Vector3 } from 'three'
import { landHero, perform } from './act'
import { Coffer } from './coffer'
import { DawnSky } from './dawn'
import type { Show } from './end'
import { glade, Tufts } from './glade'
import { crown, giant, oakBark, Sprout } from './grow'
import { Isle } from './isle'
import { at, E, mix, ramp } from './keys'
import { Blaze, rim } from './stage'

/**
 * Входной. Первое утро мира: синие сумерки, поляна, ящик с ростком на крышке. Каждый удар поднимает солнце на ступень и
 * будит траву. Из-под ящика лезут корни, приподнимают его — и из сундука за полсекунды вырастает дуб до неба, блок за
 * блоком; солнце взлетает следом. Из кроны спрыгивает герой, вокруг сыплются листья.
 */
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const SIZE = 2.6 / 16
const LAST = 1.8, REVEAL = 1.6, NAME = 3.2
const SUN = [-0.02, 0.1, 0.17, 0.24]
/** Синие сумерки → золотой день: [тёплый, у горизонта, вверху, яркость неба]. */
const SKY = [['#ff5a34', '#4a3a8a', '#0a1240', 0.6], ['#ff7a3e', '#c05a92', '#1c2a78', 0.85], ['#ff9a50', '#ee7e7e', '#2c4aa4', 0.95], ['#ffb060', '#f8a884', '#3a68cc', 1], ['#f4b870', '#8cc8ff', '#3f8cff', 0.95]] as const

export function startShow(canvas: HTMLCanvasElement): Show {
  return perform(canvas, 401, ({ S, star, spray, always, shock }) => {
    const { scene, rig, film, key: sunlight, fill, lamps } = S, look = film.look
    const sky = new DawnSky()
    scene.add(sky.mesh)
    const g = glade()
    const land = new Isle(g.blocks)
    // Та же поляна, но при солнце: зелёный, а не сизый.
    land.mat.color.setRGB(1.9, 1.95, 0.85)
    scene.add(land.mesh)
    const grass = new Tufts(g.tufts)
    const blades = grass.mesh.material as MeshStandardMaterial
    blades.color.setRGB(1.9, 1.95, 0.85)
    scene.add(grass.mesh)
    const tree = giant(0, -3), trunk = new Sprout(tree.logs, oakBark, 0), leaves = new Sprout(tree.leaves, crown, 0.05)
    scene.add(trunk.mesh, leaves.mesh)
    const coffer = new Coffer('starter')
    coffer.root.scale.setScalar(SIZE)
    scene.add(coffer.root)
    const burst = new Blaze(13), inside = new Blaze(3.4)
    burst.mesh.position.set(0, 2.4, 0)
    scene.add(burst.mesh, inside.mesh)
    S.reflect(sky.mesh, [{ at: V(6, 7, 9), color: '#ffe8b8', k: 16, size: 2.8 }, { at: V(-9, 5, 7), color: '#bfe0ff', k: 9, size: 2.6 }, { at: V(-4, 6, -13), color: '#ffd08a', k: 20, size: 4.5 }, { at: V(2, -4, 8), color: '#4a8a3a', k: 6, size: 4 }])
    const sc = sunlight.shadow.camera
    sc.left = sc.bottom = -20
    sc.right = sc.top = 20
    sc.updateProjectionMatrix()
    const front = lamps[0]!, core = lamps[1]!, warm = lamps[2]!, cool = lamps[3]!

    const pollen = always({ shape: 'ember', n: 420, at: V(0, 3, -2), box: [30, 7, 26], speed: [0.08, 0.5], life: [4, 9], size: [0.014, 0.045], from: '#fff0b0', to: '#ffd060', heat: 2.6, cool: 1.4, curl: 2.4, loop: true })
    const mist = always({ shape: 'smoke', n: 44, at: V(0, 0.9, -5), box: [40, 1.4, 28], speed: [0.1, 0.45], flat: 0, life: [9, 16], size: [2.6, 6.4], from: '#c0b8e0', to: '#7a86c0', loop: true, alpha: 0.2 })
    const hitFx = [0, 1, 2].map(() => ({
      chips: spray({ shape: 'pixel', n: 260, at: V(0, 1.9, 1.2), speed: [2, 11], dir: V(0, 0.6, 1), cone: 0.9, life: [0.5, 1.5], size: [0.03, 0.1], from: '#e0b070', to: '#6a4322', heat: 1.1, drag: 1.4, gravity: 10 }),
      glint: spray({ shape: 'spark', n: 320, at: V(0, 2, 1.3), speed: [3, 17], dir: V(0, 0.5, 1), cone: 0.9, life: [0.25, 0.9], size: [0.016, 0.045], from: '#fffbe0', to: '#8aff5a', heat: 9, cool: 2, drag: 3, gravity: 6, stretch: 2.1 }),
      leaf: spray({ shape: 'pixel', n: 260, at: V(0, 0.8, 0), box: [4, 0.3, 4], speed: [2, 9], flat: 0.6, life: [0.9, 2.4], size: [0.05, 0.13], from: '#a8e870', to: '#3a7a2c', heat: 1.1, drag: 1.8, gravity: 2.2, curl: 2.8 }),
      shock: shock(),
    }))
    const dirt = spray({ shape: 'pixel', n: 420, at: V(0, 0.7, 0), box: [5, 0.3, 5], speed: [1, 6], dir: V(0, 1, 0), cone: 0.5, over: LAST, life: [0.4, 1.1], size: [0.05, 0.14], from: '#9a7048', to: '#4a3424', heat: 1, drag: 1.2, gravity: 11 })
    const pull = spray({ shape: 'ember', n: 420, at: V(0, 2.2, 0), speed: [3, 8], life: [0.7, 1.7], over: LAST, size: [0.02, 0.05], from: '#c8ff7a', to: '#ffffd0', heat: 3, cool: 7, swirl: 2.4, suck: true })
    const boom = [
      spray({ shape: 'spark', n: 1100, at: V(0, 2.2, 0), speed: [8, 42], life: [0.3, 1.2], size: [0.02, 0.06], from: '#fffbe0', to: '#8aff4a', heat: 10, cool: 2, drag: 2.6, gravity: 6, stretch: 2.3 }),
      spray({ shape: 'pixel', n: 560, at: V(0, 1.8, 0), box: [2, 2, 2], speed: [4, 20], dir: V(0, 0.8, 0.3), cone: 0.9, life: [0.8, 2.2], size: [0.05, 0.18], from: '#d8a868', to: '#5a3c26', heat: 1.1, drag: 0.9, gravity: 11 }),
      spray({ shape: 'pixel', n: 1500, at: V(0, 9, -2), box: [12, 7, 10], speed: [3, 15], life: [1.4, 3.6], over: 0.5, size: [0.06, 0.17], from: '#b8f07a', to: '#3a7a2c', heat: 1.1, drag: 1.5, gravity: 2.4, curl: 3.2 }),
      spray({ shape: 'smoke', n: 28, at: V(0, 0.8, 0), speed: [6, 17], flat: 0.08, life: [0.5, 1.4], size: [0.7, 2.1], from: '#fff0c8', to: '#c8b088', drag: 2, curl: 1.4 }),
    ]
    const wave = shock(), wave2 = shock()
    const thud = spray({ shape: 'smoke', n: 18, at: V(0, 0.6, 0), speed: [4, 10], flat: 0.06, life: [0.35, 0.9], size: [0.35, 0.9], from: '#f4ecc8', to: '#a8b080', drag: 2.4, curl: 0.8 })
    // Листопад до самого конца: петля развязки живёт им.
    const fall = spray({ shape: 'pixel', n: 170, at: V(0, 7, -1.5), box: [16, 6, 10], speed: [0.3, 1.1], dir: V(0.3, -1, 0.1), cone: 0.4, life: [4, 7], size: [0.05, 0.13], from: '#a8e870', to: '#4a9a34', heat: 1.2, curl: 2.6, loop: true })
    const c1 = new Color(), white = new Color(1, 1, 1), v1 = V(0, 0, 0), v2 = V(0, 0, 0), dir = V(0, 0, 0)
    const spot = V(0, 2.02, 0.5)
    let landed = false, day = 0

    return {
      intro: 2.7, last: LAST, reveal: REVEAL, name: NAME,
      tones: { base: '#ffb46a', hit: ['#ffc070', '#ffd884', '#d8ff7a'], last: '#fff0b8' },
      sounds: ['str-bed', 'str-day', 'str-hit-1', 'str-hit-2', 'str-hit-3', 'str-roots', 'str-boom', 'str-land', 'chord-rare', 'sigh'],
      prize: ['MILLIDA_LEAF_CROWN', 'HAT'],
      chest: V(0, 1.6, 0),
      begin: () => ((landed = false), (day = 0)),
      hit(i, T) {
        const b = hitFx[i]!
        for (const s of [b.chips, b.glint, b.leaf]) s.fire(T)
        b.shock.fire(T, v1.set(0, 2, 1.2), 9 + i * 2, 0.6, c1.set('#ffe0a0').lerp(white, 0.3), 0.8)
        if (i === 2) dirt.fire(T + 0.1), pull.fire(T + 0.05)
      },
      blow(T) {
        boom.forEach((s) => s.fire(T))
        wave.fire(T, v1.set(0, 2, 0), 30, 0.9, c1.set('#fff0b0'), 1)
        wave2.fire(T + 0.07, v1, 15, 0.6, c1.set('#c8ff8a'), 0.6)
      },
      // Дуб выстрелил — и время вязнет: видно, как встают последние блоки кроны.
      rate: (s) => at(s, [[0, 1], [0.34, 1], [0.46, 0.35], [0.7, 0.35], [0.9, 1, E.in2]]),
      speak(say, { T, h, n, xs, since }) {
        say(T >= 0, 'str-bed', 0.6, { loop: true })
        for (let i = 0; i < 3; i++) say(n > i && h(i) >= 0, 'str-hit-' + (i + 1), 0.9 + i * 0.03)
        say(xs > 0.12, 'str-roots', 0.9)
        say(since >= 0, 'str-boom', 1)
        say(since > REVEAL, 'str-land', 0.95)
        say(since > REVEAL - 0.05, 'chord-rare', 0.9)
        say(since > REVEAL + 0.5, 'sigh', 0.4)
        say(since > 1.3, 'str-day', 0.5, { loop: true })
      },
      draw(now) {
        const { T, n, last, x, xs, since, after, pop, tone, still } = now
        const show = ramp(since, REVEAL, REVEAL + 0.25)
        // Солнце: ступенями на ударах, рывком после взрыва.
        const goal = after ? 4 : n
        day = after ? 3 + ramp(since, 0.05, 1.1, E.out2) : goal ? goal - 1 + ramp(last, 0.02, 0.7, E.out2) : 0
        const a = Math.min(3, Math.floor(day)), k = day - a, elev = day < 3 ? mix(SUN[a]!, SUN[Math.min(3, a + 1)]!, k) : mix(SUN[3]!, 0.36, day - 3)
        dir.set(-0.3 + (day > 3 ? (day - 3) * 0.12 : 0), elev, -1).normalize()
        const [w0, p0, d0, k0] = SKY[a]!, [w1, p1, d1, k1] = SKY[a + 1]!
        sky.u.uT.value = T
        sky.u.uSun.value.copy(dir)
        sky.u.uWarm.value.set(w0).lerp(c1.set(w1), k)
        sky.u.uPink.value.set(p0).lerp(c1.set(p1), k)
        sky.u.uDeep.value.set(d0).lerp(c1.set(d1), k).multiplyScalar(1 + Math.max(0, day - 3) * 1.1)
        sky.u.uK.value = mix(k0, k1, k)
        sky.u.uSize.value = mix(0.085, 0.055, day / 4)
        sky.u.uStar.value = Math.max(0, 1 - day)
        const light = day / 4, fog = scene.fog as FogExp2
        fog.color.copy(sky.u.uPink.value).multiplyScalar(0.16 + light * 0.36).lerp(sky.u.uWarm.value, 0.08 + light * 0.06)
        fog.density = mix(0.017, 0.009, light)
        sunlight.position.copy(dir).multiplyScalar(34).setY(Math.max(4.5, dir.y * 34 + 5))
        sunlight.color.copy(sky.u.uWarm.value).lerp(white, light * 0.55)
        sunlight.intensity = mix(0.7, 3.1, light)
        fill.color.set('#8a9ae8').lerp(c1.set('#cfe6ff'), light)
        fill.groundColor.set('#2a3050').lerp(c1.set('#6a8a48'), light)
        fill.intensity = mix(0.42, 1.05, light)
        rim.uRimC.value.copy(sky.u.uWarm.value).lerp(white, 0.25)
        rim.uRimK.value = 0.9 + pop * 0.8 + (after ? show * 0.7 : 0)
        rim.uRimD.value.set(-0.35, 0.45, -1)
        land.mat.emissiveIntensity = 0.4
        land.u.uWaveR.value = after ? since * 18 : n ? last * 12 : 0
        land.u.uWaveK.value = after ? 0.8 * Math.exp(-since * 2.4) : n ? 0.12 * Math.exp(-last * 3) : 0
        grass.u.uT.value = T
        blades.emissiveIntensity = mix(1.4, 0.5, light)
        grass.u.uR.value = after ? since * 16 : n ? last * 11 : -1
        grass.u.uK.value = after ? 1.2 * Math.exp(-since * 1.4) : n ? 0.8 * Math.exp(-last * 2.2) : 0
        front.color.set('#ffe6c4')
        front.position.set(after ? 4.6 : 3, after ? 4.8 : 3.6, after ? 5.8 : 6.4)
        front.distance = 34
        front.intensity = after ? 50 + 150 * show : 95 + light * 40
        core.color.copy(tone)
        core.position.set(0, after ? 3 : 2.2, after ? 1.4 : 0.4)
        core.distance = after ? 50 : 16
        core.intensity = after ? 460 * Math.exp(-since * 3) : pop * 12 + ramp(x, 0.3, 1) * 34
        warm.color.set('#ffb060'), warm.position.set(-6, 3, -7), (warm.distance = 22), (warm.intensity = 30 + 60 * light)
        cool.color.set('#7ac0ff'), cool.position.set(7, 5, 4), (cool.distance = 22), (cool.intensity = 26)

        /* Дерево и корни. */
        const g_ = after ? 0.1 + 1.12 * E.out2(Math.min(1, since / 0.72)) : ramp(x, 0.08, 0.95) * 0.115
        for (const s of [trunk, leaves]) (s.u.uG.value = g_), (s.u.uT.value = T), (s.mesh.visible = g_ > 0.01)
        leaves.u.uSway.value = 0.04 + (after ? 0.16 * Math.exp(-since * 1.2) : 0)

        /* Ящик. */
        const jolt = last >= 0 ? Math.exp(-last * 5) * Math.sin(last * 30) : 0
        const lift = ramp(xs, 0.15, LAST * 0.95, E.io), quake = Math.sin(T * mix(20, 46, x)) * ramp(x, 0.2, 1)
        const peep = at(T, [[1.6, 0], [1.68, 0.09], [1.8, 0.01], [2.02, 0.01], [2.1, 0.14], [2.26, 0]]) + pop * 0.24
        coffer.root.visible = inside.mesh.visible = !after
        coffer.root.scale.set(SIZE * (1 + quake * 0.025), SIZE * (1 - quake * 0.03), SIZE * (1 + quake * 0.025))
        coffer.root.position.set(jolt * 0.1, 0.5 + lift * 0.75, -pop * 0.22)
        coffer.root.rotation.set(-pop * 0.1, -0.32 + (still ? 0 : Math.sin(T * 0.7) * 0.02) + jolt * 0.06, jolt * 0.06 + quake * 0.045)
        coffer.pose(peep + ramp(x, 0.3, 1) * (0.3 + quake * 0.1), 0.06 + pop * 0.3 + ramp(x, 0.3, 1) * 0.6, T)
        coffer.cracks.k = ramp(x, 0.25, 1) * 0.75
        coffer.cracks.glow = 1.4 + pop * 4 + x * 5
        coffer.cracks.tone.set('#a8ff5a')
        inside.mesh.position.set(0, 2.4 + lift * 0.75, 0.6)
        inside.u.uT.value = T, inside.u.uC.value.set('#a8ff5a'), (inside.u.uK.value = pop * 0.35 + ramp(x, 0.3, 1) * 0.6)
        burst.mesh.visible = after && since < 1
        burst.u.uT.value = T * 2, burst.u.uC.value.set('#c8ff6a'), (burst.u.uK.value = after ? 0.6 * Math.exp(-since * 5) : 0)

        if (since > REVEAL && !landed) (landed = true), thud.fire(T), (rig.trauma = 0.45), rig.kick(0, -2.6, 0.6, 0)
        landHero(star, now, { spot, from: 0.95, reveal: REVEAL, name: NAME, drop: 8, still })
        star.u.uThruC.value.set('#e8ffb0')
        if (after) fall.fire(T - since - 6)
        fall.alpha = ramp(since, 1, 2)
        mist.alpha = 0.1 * (1 - light * 0.8), pollen.alpha = 0.5 + light * 0.5

        /* Камера: низом сквозь траву к ящику; взрыв — запрокинулись за дубом — и вниз, к герою. */
        const p = v1.set(at(T, [[0, 3.6], [1.0, 2.2], [1.75, -0.7], [2.7, 0.35]]), at(T, [[0, 1.1], [1.0, 1.2], [1.75, 2.0], [2.7, 1.9]]), at(T, [[0, 17], [1.0, 10], [1.75, 5.2, E.out3], [2.7, 8.4, E.io]]))
        const l = v2.set(at(T, [[0, 1.2], [1.7, 0]]), at(T, [[0, 2.4], [1.0, 2.1], [1.75, 1.9], [2.7, 2.75]]), 0)
        rig.fov = at(T, [[0, 58], [1.0, 54], [1.75, 40], [2.7, 45]])
        rig.roll = at(T, [[0, -0.1], [1.0, 0.05], [1.75, 0]])
        const idle = Math.max(0, T - 2.7)
        if (!still) (p.x += Math.sin(idle * 0.55) * 0.6), (p.z -= Math.min(1, idle * 0.2))
        if (n >= 3) {
          const f = ramp(x, 0.1, 0.8, E.io)
          p.lerp(new Vector3(0.7, 1.15, 6.6), f), l.lerp(new Vector3(0, 2.5, 0), f)
          rig.fov = mix(rig.fov, 50, f)
          rig.trauma = Math.max(rig.trauma, ramp(x, 0.2, 1) * 0.42)
        }
        if (after) {
          const up = ramp(since, 0.02, 0.42, E.out2) * (1 - ramp(since, 0.95, 1.55, E.io)), e = ramp(since, 0.95, 1.55, E.io)
          p.set(0.7, 1.15, mix(6.6, 11.5, E.out3(Math.min(1, since / 0.5)))).lerp(new Vector3(0.35 + (still ? 0 : Math.sin(T * 0.25) * 0.3), 2.0, mix(6.9, 7.5, ramp(since, NAME - 0.4, NAME + 0.6)) - (still ? 0 : ramp(since, 3.6, 9) * 0.5)), e)
          l.set(0, mix(2.5, 9.5, up), 0).lerp(new Vector3(0.05, 2.6, 0), e)
          rig.fov = mix(at(since, [[0, 50], [0.4, 74]]), 42, e)
          rig.roll = at(since, [[0, 0], [0.4, 0.06], [1.3, 0]])
        }
        rig.pos.copy(p), rig.look.copy(l)

        film.sun.copy(v1.copy(rig.pos).addScaledVector(dir, 200))
        film.rayTone.copy(sky.u.uWarm.value).lerp(white, 0.3)
        look.rays = mix(0.4, 0.34, light) + pop * 0.15
        look.raysLong = 0.85
        look.bloom = 0.09 + pop * 0.05 + (after ? 0.06 * Math.exp(-since * 2) : 0)
        look.streak = 0.04 + pop * 0.12 + (after ? 0.16 * Math.exp(-since * 2.4) : 0)
        look.exposure = after ? at(since, [[0, 0.9], [0.08, 1.05], [REVEAL - 0.1, 0.92], [REVEAL + 0.4, 0.98]]) : at(T, [[0, 0.3], [0.5, 1.1]])
        look.ca = pop * 0.012 + (after ? 0.018 * Math.exp(-since * 2.4) : 0)
        look.vig = 0.5
        look.con = 0.3
        look.sat = 1.12
        film.lift.set('#0a1430').multiplyScalar(0.35 * (1 - light))
      },
    }
  })
}
