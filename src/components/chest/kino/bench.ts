// Только dev: предмет в кадре на половину высоты, без эффектов. Видно материал — годится; видно куб с шумом — переделать.
import { CatmullRomCurve3, Color, Vector3 } from 'three'
import { THEMES } from '../../daily/chestThemes'
import { Coffer } from './coffer'
import { Crystal, Ray } from './crystal'
import { Dragon } from './dragon'
import { frame } from './gate'
import { AuroraSky, clearing } from './worlds'
import { Ghast } from './ghast'
import { altar, endIsle, Isle, Rubble, tower, type Kind } from './isle'
import { PAL } from './paint'
import { EndSky } from './sky'
import { Sparks } from './sparks'
import { Stage } from './stage'
import { Star } from './wearer'
import { Witherling } from './witherling'

export function bench(canvas: HTMLCanvasElement, see: string) {
  const s = new Stage(canvas)
  const sky = new EndSky()
  s.scene.add(sky.mesh)
  s.reflect(sky.mesh, [{ at: new Vector3(6, 9, 8), color: '#fff0ff', k: 14, size: 2.4 }, { at: new Vector3(-9, 4, 5), color: '#ff7ae0', k: 8, size: 2 }, { at: new Vector3(0, 10, -12), color: '#a060ff', k: 20, size: 4 }])
  s.key.position.set(9, 16, 12)
  s.key.color.set('#ffe8ff')
  s.key.intensity = 3
  s.fill.intensity = 0.7
  let tick: (t: number, dt: number) => void = () => {}
  const look = (p: [number, number, number], l: [number, number, number], fov = 40) => (s.rig.pos.set(...p), s.rig.look.set(...l), (s.rig.fov = fov))
  if (see === 'dragon' || see === 'dragonface') {
    const d = new Dragon(0.05)
    s.scene.add(d.root)
    const path = new CatmullRomCurve3([new Vector3(-26, 2, -6), new Vector3(-14, 3.4, -3), new Vector3(0, 3, 0), new Vector3(10, 3, 1)])
    tick = (t) => d.fly(path, 26 + Math.sin(t) * 0.2, t * 5, 1, 0.5 + Math.sin(t * 2) * 0.5)
    if (see === 'dragon') look([5, 7, 13], [-3.5, 2.2, -2], 46)
    else look([4.4, 3.4, 3.4], [0, 3, 0], 34)
  }
  if (see === 'isle') {
    const b = new Map<string, Kind>()
    endIsle(15, 3, b)
    tower(b, -9, -7, 9, 1.8, 4)
    tower(b, 9, -8, 11, 2, 7)
    altar(b)
    const i = new Isle(b)
    s.scene.add(i.mesh)
    look([4, 7, 19], [0, 1, 0], 46)
    tick = (t) => ((i.u.uWaveR.value = (t * 6) % 18), (i.u.uWaveK.value = 0.0))
  }
  if (see === 'altar') {
    const b = new Map<string, Kind>()
    endIsle(9, 3, b)
    altar(b)
    s.scene.add(new Isle(b).mesh)
    const c = new Coffer('mythic')
    c.root.position.set(0, 1.5, 0)
    c.root.rotation.y = -0.45
    s.scene.add(c.root)
    look([1.6, 3.7, 7.2], [0, 1.9, 0], 36)
    tick = (t) => c.pose(0, 0, t)
  }
  if (see === 'chest') {
    const c = new Coffer('mythic')
    c.root.rotation.y = -0.45
    s.scene.add(c.root)
    look([0.4, 1.4, 3.2], [0, 0.65, 0], 34)
    tick = (t) => c.pose(0, 0, t)
  }
  if (see === 'crystal') {
    const c = new Crystal(new Vector3(0, 0, 0))
    s.scene.add(c.root)
    const r = new Ray()
    r.span(new Vector3(0, 0, 0), new Vector3(-6, -2, 3))
    s.scene.add(r.mesh)
    look([0.4, 0.4, 3], [0, 0, 0], 36)
    tick = (t) => (c.update(t, 0.7), (r.u.uT.value = t))
  }
  if (see === 'rubble') {
    const a = new Rubble(PAL.end, 60, { size: 8, speed: 0.01, gravity: 0, drag: 1, rough: 0.9, metal: 0, box: 5 }, 3)
    const b = new Rubble(PAL.obsidian, 40, { size: 8, speed: 0.01, gravity: 0, drag: 1, rough: 0.2, metal: 0.3, box: 5 }, 5)
    const g = new Rubble(['#6b3d0d', '#a8691a', '#d99a2c', '#f6c853', '#ffe9a0', '#fff8dc'], 40, { size: 8, speed: 0.01, gravity: 0, drag: 1, rough: 0.22, metal: 1, box: 5 }, 9)
    for (const x of [a, b, g]) s.scene.add(x.root), x.fire(0, new Vector3())
    look([0, 0, 5.4], [0, 0, 0], 36)
    tick = (t) => [a, b, g].forEach((x) => x.update(t))
  }
  if (see === 'smoke') {
    const list = [
      new Sparks({ shape: 'smoke', n: 60, at: new Vector3(-1.4, 0, 0), speed: [0.4, 2.2], life: [1.6, 3], over: 0.2, size: [0.3, 0.8], from: '#7a3fb0', to: '#140a22', drag: 2, curl: 0.8 }),
      new Sparks({ shape: 'spark', n: 260, at: new Vector3(-1.4, 0, 0), speed: [2, 12], life: [0.4, 1.4], size: [0.012, 0.035], from: '#fff0ff', to: '#ff3fc8', heat: 9, cool: 2, drag: 2.4, gravity: 3, stretch: 2 }, 3),
      new Sparks({ shape: 'ember', n: 200, at: new Vector3(1.6, 0, 0), speed: [0.6, 3], life: [1, 3], size: [0.02, 0.06], from: '#ffd0ff', to: '#a030ff', heat: 7, cool: 2, drag: 1.4, curl: 1.4 }, 4),
      new Sparks({ shape: 'rune', n: 60, at: new Vector3(1.6, 0, 0), speed: [0.6, 2.4], life: [1.4, 3], size: [0.05, 0.12], from: '#ff9fff', to: '#7030ff', heat: 4, cool: 1, drag: 1.4 }, 5),
    ]
    for (const x of list) s.scene.add(x.mesh), x.fire(0)
    list[0]!.lit(new Color('#ff5fd8'), 2)
    look([0, 0, 6], [0, 0, 0], 36)
    tick = (t) => list.forEach((x) => x.update((t % 3) + 0.05))
  }
  if (see === 'ghast' || see === 'ghastopen') {
    const g = new Ghast(0.14)
    s.scene.add(g.root)
    look([1.6, 0.6, 5.6], [0, 0.3, 0], 40)
    tick = (t) => g.update(t, see === 'ghast' ? 0 : 1, see === 'ghast' ? 0 : 0.6)
  }
  if (see.startsWith('frost')) {
    const a = new AuroraSky()
    s.scene.remove(sky.mesh)
    s.scene.add(a.mesh)
    if (see === 'frostenv') s.reflect(a.mesh, [{ at: new Vector3(5, 7, 10), color: '#cfe2ff', k: 12, size: 3 }])
    const f = clearing()
    s.scene.add(new Isle(f.blocks, f.caps).mesh, new Isle(frame()).mesh)
    look([0.3, 2.6, 13], [0, 4, 0], 52)
    tick = (t) => (a.u.uT.value = t)
  }
  if (see.startsWith('star:')) {
    const st = new Star(2.6)
    s.scene.add(st.root)
    void st.load(see.slice(5), 'WINGS').then(() => st.worn && (st.worn.item.cells.lit.value = 1))
    look([0, 0.4, 6.4], [0, 0, 0], 40)
    tick = (t, dt) => ((st.root.rotation.y = t * 1.5), st.update(dt))
  }
  if (see === 'coffers') {
    const all = THEMES.map((t, i) => {
      const c = new Coffer(t)
      c.root.position.set(((i % 5) - 2) * 1.75, 1.7 - Math.floor(i / 5) * 1.75, 0)
      c.root.rotation.y = -0.42
      s.scene.add(c.root)
      return c
    })
    s.scene.remove(sky.mesh)
    look([0, 0.75, 9.5], [0, 0.42, 0], 34)
    tick = (t) => all.forEach((c) => c.pose(0, 0, t))
  }
  if (see === 'wither') {
    const w = new Witherling(0.105)
    s.scene.add(w.root)
    const c = new Coffer('mythic')
    c.root.scale.setScalar(1.22 / 16)
    c.root.position.y = -0.55
    s.scene.add(c.root)
    look([1.6, 0.6, 5.6], [0, 0.55, 0], 40)
    tick = (t) => (c.pose(0, 0, t), (w.bones.midj!.rotation.x = -0.4))
  }
  if (see === 'sky') {
    look([0, 0, 5], [0, 1.8, 0], 60)
    tick = () => (sky.u.uOpen.value = 0.5)
  }
  let last = 0, T = 0
  const step = (dt: number) => ((T += dt), sky.update(T, dt), tick(T, dt), s.draw(T, dt))
  const size = () => s.resize(innerWidth, innerHeight, Math.min(devicePixelRatio, 1.5))
  size()
  addEventListener('resize', size)
  const loop = (now: number) => (step(Math.min(0.05, last ? (now - last) / 1000 : 0.016)), (last = now), requestAnimationFrame(loop))
  requestAnimationFrame(loop)
}
