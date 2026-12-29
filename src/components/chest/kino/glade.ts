import { BufferAttribute, CanvasTexture, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import type { Kind, Slab } from './isle'
import { Canvas16, CLEAR, hash, PAL, pick, rgb, type RGBA, type Skin } from './paint'
import { Sculpt } from './sculpt'
import { withRim } from './stage'

/** Ночная поляна для «Питомцев»: дубы, грибы выше роста, трава на ветру — и звери, что вылетают из сундука. */
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const key = (x: number, y: number, z: number) => x + ',' + y + ',' + z

export function glade() {
  const out = new Map<string, Kind>(), slabs: Slab[] = [], tufts: { p: Vector3; k: number }[] = [], lights: Vector3[] = []
  const R = 27
  const rise = (x: number, z: number) => { const r = Math.hypot(x, z * 1.1); return r < 8 || (Math.abs(x) < 4.5 && z > 0) ? 0 : Math.round(Math.pow((r - 8) / 18, 1.4) * 5 + Math.sin(x * 0.5 + z * 0.3) * 0.7) }
  for (let x = -R; x <= R; x++)
    for (let z = -R; z <= 22; z++) {
      if (Math.hypot(x, z * 1.05) > R + hash(x, z, 1) * 2) continue
      const y = rise(x, z)
      out.set(key(x, y, z), 'grass'), out.set(key(x, y - 1, z), 'dirt'), out.set(key(x, y - 2, z), 'dirt')
      // Вокруг ящика и на дороге камеры трава вытоптана: она не должна прятать ни нос, ни героя.
      const near = Math.hypot(x, z) < 4.2 || (Math.abs(x) < 3.4 && z > 0), thin = Math.hypot(x, z) < 8 ? 0.7 : 0.45
      for (let q = 0; q < 2; q++) if (hash(x, z, 31 + q) > (near ? 0.95 : thin)) tufts.push({ p: V(x + hash(x, z, 33 + q) - 0.5, y + 0.5, z + hash(z, x, 35 + q) - 0.5), k: hash(x, z, 37 + q) })
    }
  // Дуб: ствол в четыре блока, корни, крона шарами.
  const oak = (cx: number, cz: number, h: number, seed: number) => {
    const y0 = rise(cx, cz)
    for (let y = y0; y < y0 + h; y++) for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) out.set(key(cx + a, y, cz + b), 'oak')
    for (const [a, b] of [[-1, 0], [2, 1], [0, 2], [1, -1]] as const) out.set(key(cx + a, y0 + 1, cz + b), 'oak')
    for (let i = 0; i < 5; i++) {
      const a = i * 1.35 + seed, r = i ? 2.6 : 0, bx = cx + 0.5 + Math.cos(a) * r, bz = cz + 0.5 + Math.sin(a) * r, by = y0 + h + (i ? hash(i, seed) * 1.6 - 0.6 : 1.6), q = 2.7 + hash(i, seed, 2) * 1.1
      for (let x = -4; x <= 4; x++) for (let y = -3; y <= 3; y++) for (let z = -4; z <= 4; z++)
        if (Math.hypot(x, y * 1.25, z) < q + (hash(x + i, z, y) - 0.5) * 0.9) { const kk = key(Math.round(bx) + x, Math.round(by) + y, Math.round(bz) + z); if (!out.has(kk)) out.set(kk, 'leaf') }
    }
  }
  for (const [x, z, h] of [[-12, -5, 8], [13, -7, 9], [-15, 5, 9], [15, 4, 8], [-17, -15, 10], [18, -17, 10], [-23, -6, 10], [24, -8, 10], [-13, 14, 8], [14, 14, 8], [-21, 10, 9], [23, 10, 9], [-24, -20, 10], [25, -22, 10]] as const) oak(x, z, h, x * 3 + z)
  const shroom = (cx: number, cz: number, h: number, r: number, glow: boolean) => {
    const y0 = rise(cx, cz)
    for (let y = 1; y <= h; y++) out.set(key(cx, y0 + y, cz), 'stalk')
    for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) for (let y = 0; y < 3; y++) {
      const d = Math.hypot(x, z), e = r + 0.4 - y * (y === 2 ? 0.75 : 0.35)
      if (d < e && (y === 2 || d > e - 1.3)) out.set(key(cx + x, y0 + h - 1 + y, cz + z), glow ? 'bulbcap' : 'cap')
    }
    if (glow) lights.push(V(cx, y0 + h, cz + 1))
  }
  shroom(-8, 0, 4, 2, false), shroom(7, -3, 5, 2, true), shroom(-7, -7, 6, 3, true), shroom(9, 4, 3, 1, false), shroom(-10, 7, 4, 2, true), shroom(5, -10, 3, 1, false), shroom(12, 0, 4, 2, false)
  void slabs, void Quaternion
  return { blocks: out, tufts, lights }
}

/** Трава и цветы: лист с вырезом крест-накрест, гнётся от ветра и от волны удара. */
export class Tufts {
  readonly mesh: Mesh
  readonly u = { uT: { value: 0 }, uR: { value: -1 }, uK: { value: 0 } }
  constructor(list: { p: Vector3; k: number }[]) {
    const N = 6, map = new Canvas16(16 * N, 16), glow = new Canvas16(16 * N, 16)
    for (let v = 0; v < N; v++)
      for (let y = 0; y < 16; y++)
        for (let x = 0; x < 16; x++) {
          const blade = Math.floor(x / 2), tall = 5 + hash(blade, v, 41) * (v < 3 ? 10 : 7), lean = Math.round((15 - y) * (hash(blade, v, 43) - 0.5) * 0.35)
          let c: RGBA = 15 - y < tall && (x + lean) % 2 === 0 ? pick(PAL.grass, 0.3 + ((15 - y) / 15) * 0.65 + (hash(blade, v) - 0.5) * 0.2) : CLEAR
          let g: RGBA = [0, 0, 0, 255]
          if (v >= 3) {
            const cx = 7.5, cy = v === 3 ? 4 : 5, d = Math.hypot(x - cx, y - cy)
            const hue = [['#ff9ad0', '#fff0a0'], ['#fff2c0', '#ffb02a'], ['#9adcff', '#ffffff']][v - 3]!
            if (d < 3.2 && (Math.abs(x - cx) < 1.2 || Math.abs(y - cy) < 1.2 || d < 2.2)) (c = d < 1.2 ? rgb(hue[1]!) : rgb(hue[0]!)), (g = d < 1.2 ? [90, 70, 40, 255] : [26, 20, 30, 255])
            else if (Math.abs(x - 7.5) < 1 && y > cy) c = pick(PAL.grass, 0.55)
          }
          map.set(v * 16 + x, y, c), glow.set(v * 16 + x, y, g)
        }
    const g = new InstancedBufferGeometry(), pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = []
    for (const a of [Math.PI / 4, -Math.PI / 4]) {
      const c = Math.cos(a) * 0.5, s = Math.sin(a) * 0.5, b = pos.length / 3
      pos.push(-c, 0, -s, c, 0, s, c, 1, s, -c, 1, -s), uv.push(0, 0, 1, 0, 1, 1, 0, 1), idx.push(b, b + 1, b + 2, b, b + 2, b + 3)
      for (let i = 0; i < 4; i++) nor.push(0, 1, 0)
    }
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)), g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2)), g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
    g.setIndex(idx)
    g.setAttribute('aP', new InstancedBufferAttribute(new Float32Array(list.flatMap((t) => [t.p.x, t.p.y, t.p.z, t.k])), 4))
    g.instanceCount = list.length
    const tm = map.texture() as CanvasTexture, tg = glow.texture() as CanvasTexture
    const m = new MeshStandardMaterial({ map: tm, emissiveMap: tg, emissive: 0xffffff, emissiveIntensity: 2.2, alphaTest: 0.5, side: DoubleSide, roughness: 0.9 })
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u)
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aP; uniform float uT, uR, uK;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>
float sort_ = aP.w < .82 ? floor(aP.w / .82 * 3.) : 3. + floor((aP.w - .82) / .18 * 3.); vMapUv.x = (vMapUv.x * .98 + .01 + sort_) / ${N}.; vEmissiveMapUv = vMapUv;`)
        .replace('#include <begin_vertex>', `float hgt = .42 + fract(aP.w * 17.) * .36; vec3 transformed = position * vec3(1., hgt, 1.);
float sw = sin(uT * 1.7 + aP.x * .7 + aP.z * .5) * .12 + sin(uT * 3.3 + aP.x * 1.9) * .05; vec2 away_ = normalize(aP.xz + 1e-3); float rr = length(aP.xz); float push = uK * exp(-pow((rr - uR) * .55, 2.));
transformed.xz += (vec2(sw, sw * .4) + away_ * push * 1.1) * position.y; transformed.y -= push * .4 * position.y; transformed += aP.xyz;`)
    }
    withRim(m, 0.5)
    this.mesh = new Mesh(g, m)
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
  }
}

/** Порода: размеры в точках и палитры. Лапы, хвост и уши у каждой свои — по силуэту узнаётся сразу. */
interface Breed {
  coat: string[]
  belly: string[]
  dark: string[]
  body: [number, number, number]
  head: [number, number, number]
  leg: number
  ear: 'tip' | 'long' | 'flop' | 'none'
  tail: [number, number]
  eye: string
  hop?: boolean
}
export const BREEDS: Record<string, Breed> = {
  fox: { coat: ['#7a2f0a', '#a8480f', '#d36a1c', '#ee8a34', '#ffb062'], belly: ['#c8b8a8', '#e8ddd0', '#ffffff'], dark: ['#1a0f0c', '#33201a', '#4a2f26'], body: [7, 6, 12], head: [8, 7, 7], leg: 5, ear: 'tip', tail: [5, 11], eye: '#ffd36a' },
  wolf: { coat: ['#4a4a52', '#6a6a74', '#8c8c96', '#b0b0ba', '#d6d6dc'], belly: ['#c8c8ce', '#e6e6ea', '#ffffff'], dark: ['#1c1c22', '#2e2e36', '#44444e'], body: [8, 7, 13], head: [8, 7, 7], leg: 7, ear: 'tip', tail: [3, 9], eye: '#8fe9ff' },
  cat: { coat: ['#15151c', '#22222c', '#32323e', '#474756', '#646478'], belly: ['#a8a8b4', '#d0d0da', '#f2f2f8'], dark: ['#0c0c12', '#15151c', '#22222c'], body: [5, 5, 12], head: [7, 6, 6], leg: 5, ear: 'tip', tail: [2, 12], eye: '#a8ff5a' },
  rabbit: { coat: ['#b8a894', '#d0c2ae', '#e6dac8', '#f6eee0', '#ffffff'], belly: ['#e0d6c8', '#f4eee6', '#ffffff'], dark: ['#e89aa8', '#f4b8c2', '#ffd0d8'], body: [6, 6, 8], head: [6, 6, 6], leg: 3, ear: 'long', tail: [4, 3], eye: '#ff6a7a', hop: true },
  pup: { coat: ['#6a4322', '#8c5c30', '#b07a44', '#cf9c62', '#ecc490'], belly: ['#d8c8b0', '#f0e6d4', '#ffffff'], dark: ['#2a1a0e', '#40291a', '#5a3c26'], body: [7, 6, 10], head: [8, 7, 7], leg: 4, ear: 'flop', tail: [2, 7], eye: '#ffe0a0' },
  chick: { coat: ['#c88a12', '#e8ac20', '#ffcc3a', '#ffe070', '#fff2b0'], belly: ['#ffe070', '#fff2b0', '#ffffff'], dark: ['#c8541a', '#e87a2a', '#ff9a4a'], body: [6, 6, 7], head: [5, 5, 5], leg: 3, ear: 'none', tail: [4, 2], eye: '#2a1a10', hop: true },
}
export class Critter {
  readonly root = new Group()
  private readonly kit: ReturnType<Sculpt['build']>
  constructor(readonly breed: Breed, scale: number, seed = 1) {
    const b = breed, s = new Sculpt()
    const [bw, bh, bl] = b.body, [hw, hh, hl] = b.head
    const fur = (pal: string[], q = 0.5): Skin => (x, y, w, h) => pick(pal, q + (hash(x >> 1, y >> 1, seed) - 0.5) * 0.34 + (y === 0 ? 0.24 : 0) - (y / h) * 0.18 - (x === w - 1 ? 0.06 : 0))
    const coat: Skin = (x, y, w, h, f) => (f === 3 || y >= h - 2 ? fur(b.belly, 0.6) : fur(b.coat))(x, y, w, h, f)
    const face: Skin = (x, y, w, h, f) => {
      if (f === 4) {
        if (y === 2 || y === 3) if (x === 1 || x === 2 || x === w - 2 || x === w - 3) return y === 2 && (x === 1 || x === w - 2) ? rgb('#ffffff') : rgb('#14101a')
        if (y >= h - 3) return fur(b.belly, 0.7)(x, y, w, h, f)
      }
      return fur(b.coat, 0.56)(x, y, w, h, f)
    }
    const shine: Skin = (x, y, w, _h, f) => (f === 4 && (y === 2 || y === 3) && (x === 1 || x === 2 || x === w - 2 || x === w - 3) ? rgb(b.eye) : ([0, 0, 0, 255] as RGBA))
    s.bone('body', null, [0, b.leg, 0]).bone('head', 'body', [0, bh - 1, bl / 2 - 1]).bone('tail', 'body', [0, bh - 2, -bl / 2])
    s.box('body', [-bw / 2, 0, -bl / 2], [bw, bh, bl], coat)
    s.box('head', [-hw / 2, 0, -1], [hw, hh, hl], face, { glow: shine })
    if (b.ear !== 'none' || b.leg > 3) s.box('head', [-1.5, 0.5, hl - 1], [3, 2, 3], fur(b.belly, 0.7)).box('head', [-1, 1.8, hl + 1.2], [2, 1, 1], () => rgb('#1a1218'))
    else s.box('head', [-1, 1.5, hl - 1], [2, 1.5, 2.5], fur(b.dark, 0.7))
    for (const k of [-1, 1]) {
      if (b.ear === 'tip') s.box('head', [k * (hw / 2 - 1.5) - 1.5, hh - 0.2, 1], [3, 3.4, 1.4], fur(b.coat, 0.4), { taper: 0.35 }).box('head', [k * (hw / 2 - 1.5) - 0.8, hh, 2.2], [1.6, 2, 0.5], fur(b.dark, 0.5), { taper: 0.4 })
      if (b.ear === 'long') s.box('head', [k * 1.6 - 1, hh - 0.4, 1], [2, 7, 1.4], fur(b.coat, 0.6)).box('head', [k * 1.6 - 0.5, hh + 0.6, 2.1], [1, 5, 0.5], fur(b.dark, 0.6))
      if (b.ear === 'flop') s.box('head', [k * (hw / 2 + 0.4) - 0.8, hh - 5, 1], [1.6, 5, 3], fur(b.dark, 0.6))
      for (const z of b.leg === 3 && b.ear === 'none' ? [0] : [-1, 1]) {
        const id = 'l' + k + z
        s.bone(id, 'body', [k * (bw / 2 - 1.5), 0.4, z * (bl / 2 - 2)]).box(id, [-1.25, -b.leg - 0.4, -1.25], [2.5, b.leg + 0.4, 2.5], (x, y, w, h, f) => (y > h - 3 ? fur(b.dark, 0.5) : fur(b.coat, 0.5))(x, y, w, h, f))
      }
    }
    const [tw, tl] = b.tail
    s.box('tail', [-tw / 2, -tw / 2, -tl], [tw, tw, tl], (x, y, w, h, f) => (((f === 0 || f === 1) && (f === 0 ? x > w * 0.7 : x < w * 0.3)) || f === 5 ? fur(b.belly, 0.7) : fur(b.coat))(x, y, w, h, f), { turn: [0.2, 0, 0] })
    this.kit = s.build(scale, { roughness: 0.85, metalness: 0, envMapIntensity: 0.7 })
    withRim(this.kit.mat, 1.3)
    this.root.add(this.kit.root)
  }
  /** `run` 0…1 — бежит, `sit` 0…1 — сидит и смотрит вверх. `t` — фаза шага. */
  pose(t: number, run: number, sit: number, wag = 0) {
    const b = this.kit.bones, a = Math.sin(t) * 0.95 * run, hop = this.breed.hop
    for (const k of [-1, 1]) for (const z of [-1, 0, 1]) {
      const l = b['l' + k + z]
      if (l) l.rotation.x = (hop ? a * (z || 0.6) : a * (z >= 0 ? 1 : -1) + Math.sin(t + k * 0.5) * 0.3 * run) - (z < 0 ? sit * 1.35 : -sit * 0.1)
    }
    const up = Math.abs(Math.sin(t * (hop ? 0.5 : 1))) * (hop ? 5 : 2.2) * run
    b.body!.position.y = this.breed.leg + up - sit * 1.6
    b.body!.rotation.x = Math.sin(t + 0.8) * 0.16 * run - sit * 0.42
    b.head!.rotation.x = -Math.sin(t + 0.8) * 0.12 * run + sit * 0.24 + Math.sin(t * 0.21) * 0.06 * sit
    b.tail!.rotation.set(-0.2 - run * 0.4 + sit * 0.7, Math.sin(t * 1.9 + 1) * (0.2 + wag * 0.7), 0)
    this.kit.mat.emissiveIntensity = 0.35 + run * 0.6
  }
}

/** Кто-то внутри: нос, две лапы, ряд глаз. Детали лежат в сундуке и вылезают по очереди. */
export class Peek {
  readonly root = new Group()
  readonly bones: Record<string, Group>
  private readonly kit: ReturnType<Sculpt['build']>
  constructor(scale: number) {
    const s = new Sculpt(), b = BREEDS.fox!
    const fur = (pal: string[], q: number): Skin => (x, y, w, h) => pick(pal, q + (hash(x >> 1, y >> 1, 3) - 0.5) * 0.3 + (y === 0 ? 0.2 : 0) - (y / h) * 0.14 + w * 0)
    s.bone('nose', null).bone('pawL', null).bone('pawR', null).bone('eyes', null)
    s.box('nose', [-2.5, -1.5, -4], [5, 3.6, 7], fur(b.coat, 0.55)).box('nose', [-2.2, -2, -1], [4.4, 2, 4.3], fur(b.belly, 0.75)).box('nose', [-1.2, 0.9, 2.4], [2.4, 1.5, 1.4], () => rgb('#1a1218'))
    for (const n of ['pawL', 'pawR']) s.box(n, [-1.6, -1.2, -3], [3.2, 2.4, 5], (x, y, w, h, f) => (f === 4 || y > 0 ? fur(b.dark, 0.6) : fur(b.coat, 0.5))(x, y, w, h, f))
    const hues = ['#ffd36a', '#8fe9ff', '#a8ff5a', '#ff8a9a', '#ffe9b0', '#c8a0ff']
    const lamp = (hue: string): Skin => () => rgb(hue)
    ;[[-3.6, 0.2], [-0.9, 0.9], [1.9, 0], [4.1, 0.8], [-2.2, 2.4], [2.9, 2.5]].forEach(([x, y], i) => { for (const k of [-0.75, 0.75]) s.box('eyes', [x! + k - 0.5, y!, 0], [1, 1.2, 0.4], lamp(hues[i]!), { glow: lamp(hues[i]!) }).box('eyes', [x! + k - 0.22, y! + 0.12, 0.3], [0.44, 0.7, 0.24], () => rgb('#0a0810')) })
    this.kit = s.build(scale, { roughness: 0.8, metalness: 0 })
    withRim(this.kit.mat, 1)
    this.bones = this.kit.bones
    this.root.add(this.kit.root)
  }
  set glow(k: number) {
    this.kit.mat.emissiveIntensity = k
  }
  /** Подсветка меха: под крышкой темно, а нос должен читаться. */
  set warm(k: number) {
    this.kit.mat.color.setScalar(1 + k * 2)
  }
}
