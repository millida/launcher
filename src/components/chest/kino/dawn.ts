import { BackSide, Color, CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshStandardMaterial, PlaneGeometry, ShaderMaterial, Vector3 } from 'three'
import { NOISE } from './glsl'
import type { Kind } from './isle'
import { hash, PAL, pick, rgb, type RGBA, type Skin } from './paint'
import { Sculpt } from './sculpt'
import { withRim } from './stage'

/** Рассвет над облаками для «Крыльев»: небо, море, облака из блоков, фантомы. */
const key = (x: number, y: number, z: number) => x + ',' + y + ',' + z

export class DawnSky {
  readonly mesh: Mesh
  readonly u = { uT: { value: 0 }, uSun: { value: new Vector3(0, 0.05, -1).normalize() }, uWarm: { value: new Color('#ff8a4a') }, uPink: { value: new Color('#e0589a') }, uDeep: { value: new Color('#1c2a78') }, uK: { value: 1 }, uSize: { value: 0.05 }, uStar: { value: 1 } }
  constructor() {
    this.mesh = new Mesh(new IcosahedronGeometry(400, 4), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false, uniforms: this.u,
      vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
      fragmentShader: /* glsl */ `
varying vec3 vD; uniform float uT, uK, uSize, uStar; uniform vec3 uSun, uWarm, uPink, uDeep; ${NOISE}
void main() {
  vec3 d = normalize(vD); float up = d.y; float ang = acos(clamp(dot(d, uSun), -1., 1.)); float side = exp(-ang * 1.15);
  vec3 c = mix(mix(uPink * .5, uWarm * 1.05, side), mix(uPink * .42, uPink * .7, side), smoothstep(-.02, .2, up)); c = mix(c, uDeep * .62, smoothstep(.1, .62, up)); c = mix(c, uDeep * .2, smoothstep(.5, 1., up));
  c = mix(c, uPink * .22 + uDeep * .2, smoothstep(0., -.35, up));
  // Перистые облака: тянутся вбок, снизу подсвечены солнцем.
  float t = max(up, 0.) + .16; vec2 q = d.xz / t; float n = fbm(vec3(q.x * .55 + uT * .01, q.y * 1.7, 2.)); float m = fbm3(vec3(q.x * 1.6, q.y * 5., 5. + uT * .02)); float ci = smoothstep(.5, .82, n * .7 + m * .45) * smoothstep(.03, .2, up);
  c += (uWarm * (.35 + side * 1.1) + uPink * .35) * ci * .7;
  // Солнце: диск точками, жаркий ореол.
  float disk = 1. - smoothstep(uSize * .94, uSize, ang); c += vec3(1.6, 1.05, .5) * disk * 5. + mix(uWarm, vec3(1., .8, .5), .4) * (exp(-ang * 7.) * 1.7 + exp(-ang * 26.) * 2.4);
  c += vec3(.8, .85, 1.) * step(.985, h13(floor(d * 150.))) * smoothstep(.45, .9, up) * .7 * uStar;
  if (!(c.r + c.g + c.b < 1e3)) c = uDeep;
  gl_FragColor = vec4(c * uK, 1.);
}`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -10
  }
}

/** Море далеко внизу: крупная рябь точками и солнечная дорожка. */
export class DawnSea {
  readonly mesh: Mesh
  readonly u = { uT: { value: 0 }, uSun: { value: new Vector3() }, uFog: { value: new Color('#c8708a') }, uD: { value: 0.006 }, uRing: { value: -1 } }
  constructor() {
    this.mesh = new Mesh(new PlaneGeometry(700, 700), new ShaderMaterial({
      uniforms: this.u,
      vertexShader: 'varying vec3 vW; varying float vZ; void main() { vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 m = viewMatrix * w; vZ = -m.z; gl_Position = projectionMatrix * m; }',
      fragmentShader: `varying vec3 vW; varying float vZ; uniform float uT, uD, uRing; uniform vec3 uSun, uFog; ${NOISE}
float wave(vec2 p) { return vnoise(vec3(p * .35, uT * .5)) * .6 + vnoise(vec3(p * vec2(.9, 1.4), uT * .9)) * .3 + vnoise(vec3(p * 2.6, uT * 1.4)) * .12; }
void main() { vec2 p = (floor(vW.xz * 3.) + .5) / 3.; float r = length(p); float ring = uRing > 0. ? exp(-pow((r - uRing * 26.) * .5, 2.)) * exp(-uRing * 1.1) : 0.; float e = .34; float h = wave(p) + ring * 1.6; vec3 n = normalize(vec3(h - wave(p + vec2(e, 0.)), .5, h - wave(p + vec2(0., e))));
 vec3 V = normalize(cameraPosition - vW); float f = pow(1. - max(dot(n, V), 0.), 4.); vec3 R = reflect(-V, n); float s = max(dot(R, normalize(uSun)), 0.);
 vec3 c = mix(vec3(.012, .05, .13), vec3(.04, .16, .26), h) + mix(vec3(.55, .2, .3), vec3(1.2, .55, .28), pow(s, 3.)) * (.12 + f * .75); c += vec3(3.4, 1.9, .8) * (pow(s, 90.) + pow(s, 16.) * .16); c += vec3(.9, .95, 1.) * smoothstep(.86, 1., h) * .5 + vec3(1.3, 1.15, 1.) * ring;
 gl_FragColor = vec4(mix(uFog, c, exp(-vZ * vZ * uD * uD)), 1.); }`,
    }))
    this.mesh.rotation.x = -Math.PI / 2
    this.mesh.frustumCulled = false
  }
}

/** Облака, как в игре: плоские и широкие плиты с прямыми краями, слоями; посередине колодец, в который падает сундук. Блок — 2,4 единицы. */
export const PUFF = 2.4
export function cumulus() {
  const out = new Map<string, Kind>()
  /** Плита из нескольких прямоугольников; у крупных сверху ещё один слой, уже. */
  const slab = (cx: number, y: number, cz: number, w: number, d: number, seed: number, high = 1) => {
    const parts = 3 + Math.floor(hash(seed, 1) * 3)
    for (let p = 0; p < parts; p++) {
      const pw = Math.max(2, Math.round(w * (0.45 + hash(seed, p, 2) * 0.55))), pd = Math.max(2, Math.round(d * (0.4 + hash(seed, p, 3) * 0.6)))
      const ox = Math.round(cx + (hash(seed, p, 4) - 0.5) * w * 0.9), oz = Math.round(cz + (hash(seed, p, 5) - 0.5) * d * 0.9)
      for (let l = 0; l < high; l++)
        for (let x = -(pw >> 1) + l * 2; x <= (pw >> 1) - l * 2; x++) for (let z = -(pd >> 1) + l; z <= (pd >> 1) - l; z++) if (Math.hypot(ox + x, oz + z) > 3.6) out.set(key(ox + x, y + l, oz + z), 'cloud')
    }
  }
  // У начала сцены: широкие плиты на разной высоте, дальние — длиннее.
  for (const [x, y, z, w, d, h] of [[-17, 23, -13, 13, 7, 2], [19, 24, -16, 14, 8, 2], [-13, 28, -28, 18, 7, 1], [25, 29, -32, 20, 8, 2], [-32, 25, -24, 16, 9, 2], [4, 22, -36, 22, 8, 1], [14, 21, 5, 9, 6, 1], [-15, 20, 7, 10, 6, 1], [33, 22, -6, 12, 10, 1], [-33, 21, -2, 12, 9, 1], [-2, 32, -44, 26, 9, 1]] as const) slab(x, y, z, w, d, x * 3 + z, h)
  // Настил тремя этажами вокруг колодца.
  for (let i = 0; i < 20; i++) {
    const a = i * 2.4, r = 8 + (i % 9) * 2.6 + hash(i, 1) * 2
    slab(Math.cos(a) * r, 17 - (i % 3) * 4, Math.sin(a) * r, 7 + hash(i, 2) * 6, 4 + hash(i, 3) * 4, i + 50, 1)
  }
  return out
}

/** Фантом: костлявое тело, перепонки, зелёные глаза; в лапах — поводок. */
export class Phantom {
  readonly root = new Group()
  private readonly kit: ReturnType<Sculpt['build']>
  constructor(scale: number) {
    const s = new Sculpt()
    const hide = (seed: number): Skin => (x, y, w, h) => pick(['#1a2140', '#27315c', '#36447a', '#4a5c9a', '#6a80c0', '#93a9e0'], 0.46 + (hash(x >> 1, y >> 1, seed) - 0.5) * 0.36 + (y === 0 ? 0.26 : 0) - (y === h - 1 ? 0.2 : 0) + (w > 0 && x === 0 ? 0.08 : 0))
    const film = (seed: number): Skin => (x, y, _w, h) => {
      const rib = x % 7 === 0 || y === 0
      if (y > h - 3 && hash(x >> 1, y, seed) > 0.5) return [0, 0, 0, 0]
      return pick(['#141a36', '#202a52', '#2f3c70', '#44549a', '#7f96dc'], rib ? 0.86 : 0.3 + (hash(x >> 1, y >> 1, seed) - 0.5) * 0.3 + (1 - y / h) * 0.2)
    }
    const eye: Skin = (x, y, _w, _h, f) => (f === 4 && y === 2 && (x === 1 || x === 2 || x === 7 || x === 8) ? rgb('#7dff7a') : ([0, 0, 0, 255] as RGBA))
    const face: Skin = (x, y, w, h, f) => (f === 4 && y === 2 && (x === 1 || x === 2 || x === 7 || x === 8) ? rgb('#d8ffd0') : f === 4 && y === 5 && x > 1 && x < 8 ? pick(PAL.bone, 0.9) : hide(3)(x, y, w, h, f))
    s.bone('body', null).bone('head', 'body', [0, 1, 10]).bone('tail', 'body', [0, 2, -10]).bone('tail2', 'tail', [0, 0, -10])
    s.box('body', [-4, -1, -10], [8, 5, 20], hide(1)).box('head', [-5, -2, 0], [10, 7, 9], face, { glow: eye })
    s.box('tail', [-2, -1, -10], [4, 3, 10], hide(5)).box('tail2', [-1, -0.5, -11], [2, 2, 11], hide(6))
    for (const k of [-1, 1]) {
      const n = k < 0 ? 'L' : 'R'
      s.bone('w' + n, 'body', [k * 4, 3, 0]).bone('x' + n, 'w' + n, [k * 18, 0, 0]).bone('f' + n, 'body', [k * 2.5, -1, 3])
      s.box('w' + n, [k < 0 ? -18 : 0, -1, 5], [18, 2, 3], hide(7)).sheet('w' + n, [k < 0 ? -18 : 0, 0, -11], 18, 17, 'xz', film(8))
      s.box('x' + n, [k < 0 ? -20 : 0, -1, 4], [20, 2, 2], hide(9)).sheet('x' + n, [k < 0 ? -20 : 0, 0, -9], 20, 14, 'xz', film(10))
      s.box('f' + n, [-1, -6, -1], [2, 6, 2], (x, y) => pick(PAL.bone, 0.5 + (y & 1) * 0.2 + x * 0.1))
    }
    this.kit = s.build(scale, { roughness: 0.6, metalness: 0, envMapIntensity: 0.9 })
    withRim(this.kit.mat, 1.4)
    this.root.add(this.kit.root)
  }
  fly(t: number, power: number) {
    const b = this.kit.bones, f = Math.sin(t * (5 + power * 4))
    for (const [n, k] of [['L', -1], ['R', 1]] as const) (b['w' + n]!.rotation.z = k * (0.1 + f * (0.42 + power * 0.2))), (b['x' + n]!.rotation.z = k * (0.05 + Math.sin(t * (5 + power * 4) - 0.9) * 0.5))
    b.body!.position.y = -f * 1.6
    b.tail!.rotation.x = 0.1 + Math.sin(t * 2.6) * 0.12
    b.tail2!.rotation.x = 0.1 + Math.sin(t * 2.6 - 0.8) * 0.18
    b.head!.rotation.x = 0.2 + Math.sin(t * 1.9) * 0.08 - power * 0.3
    this.kit.mat.emissiveIntensity = 3.4 + power * 3
  }
}

/** Поводок: витая верёвка от лап к кольцу сундука; порвалась — конец болтается. */
export class Lead {
  readonly mesh: Mesh
  constructor() {
    const g = new CylinderGeometry(0.07, 0.07, 1, 6, 1)
    g.translate(0, 0.5, 0)
    const m = new MeshStandardMaterial({ color: '#a8794a', roughness: 0.9 })
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = (modelMatrix * vec4(position, 1.)).xyz;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= .6 + .7 * step(.5, fract(vO.y * 4. + vO.x * 3.));')
    }
    withRim(m, 1)
    this.mesh = new Mesh(g, m)
    this.mesh.frustumCulled = false
  }
  private readonly d = new Vector3()
  span(a: Vector3, b: Vector3) {
    this.d.copy(b).sub(a)
    const l = Math.max(0.001, this.d.length())
    this.mesh.position.copy(a)
    this.mesh.scale.set(1, l, 1)
    this.mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), this.d.divideScalar(l))
  }
}
