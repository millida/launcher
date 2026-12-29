import { BufferAttribute, BufferGeometry, Color, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import { type Kind } from './isle'
import { hash } from './paint'

const key = (x: number, y: number, z: number) => x + ',' + y + ',' + z
/** Полость: середина и полуоси. */
export const HOLLOW = new Vector3(0, 6, 0)
const AX = 13, AY = 10.5
export const wall = (dir: Vector3, k = 1) => new Vector3(dir.x * AX * k, dir.y * AY * k, dir.z * AX * k).add(HOLLOW)

/** Каменная скорлупа отдельно от чаши: взрыв уносит купол, чаша остаётся под ногами. */
export function geode(): { bowl: Map<string, Kind>; dome: Map<string, Kind> } {
  const bowl = new Map<string, Kind>(), dome = new Map<string, Kind>()
  for (let x = -15; x <= 15; x++)
    for (let z = -15; z <= 15; z++) {
      if (Math.hypot(x, z) < 11.6) bowl.set(key(x, 0, z), hash(x, z, 4) > 0.8 ? 'geodeep' : 'geode')
      for (let y = 1; y <= 18; y++) {
        const d = Math.hypot(x / AX, (y - HOLLOW.y) / AY, z / AX)
        if (d < 1 || d > 1.13) continue
        const kind: Kind = d > 1.07 ? 'geodeep' : 'geode'
        if (y <= 2 + hash(x >> 1, z >> 1, 6) * 2) bowl.set(key(x, y, z), kind)
        else dome.set(key(x, y, z), kind)
      }
    }
  return { bowl, dome }
}

/** Кристалл: четырёхгранный столб с остриём, грани плоские. Рост 1 вдоль Y, ширина 1. */
function prism(): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], h: number[] = []
  const tri = (a: Vector3, b: Vector3, c: Vector3) => {
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize()
    for (const p of [a, b, c]) pos.push(p.x, p.y, p.z), nor.push(n.x, n.y, n.z), h.push(p.y)
  }
  const N = 6
  const ring = (y: number, r: number) => Array.from({ length: N }, (_, i) => new Vector3(Math.cos((i / N) * Math.PI * 2) * r, y, Math.sin((i / N) * Math.PI * 2) * r))
  const a = ring(0, 0.42), b = ring(0.72, 0.5), top = new Vector3(0.06, 1, 0.03)
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N
    tri(a[i]!, b[i]!, a[j]!), tri(a[j]!, b[i]!, b[j]!), tri(b[i]!, top, b[j]!)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  g.setAttribute('aH', new BufferAttribute(new Float32Array(h), 1))
  return g
}
export interface Spike {
  at: Vector3
  dir: Vector3
  long: number
  wide: number
}
const UP = new Vector3(0, 1, 0)

/** Лес кристаллов: спят тёмные, волна звука зажигает их по кругу, часть остаётся гореть. */
export class Spikes {
  readonly mesh: InstancedMesh
  readonly u = {
    uT: { value: 0 }, uHum: { value: 0 }, uLit: { value: 0 }, uBase: { value: 0.05 }, uWaveR: { value: -9 }, uWaveK: { value: 0 }, uWaveC: { value: new Color('#7ffff0') }, uFrom: { value: new Vector3() },
    uA: { value: new Color('#8a4dff') }, uB: { value: new Color('#3de0c8') }, uBreak: { value: -1 }, uKeep: { value: -99 }, uGain: { value: 1 },
  }
  constructor(list: Spike[], seed = 1) {
    const g = prism(), r = new Float32Array(list.length * 4), size = new Float32Array(list.length * 2)
    list.forEach((s, i) => {
      for (let k = 0; k < 4; k++) r[i * 4 + k] = hash(i, k, seed)
      size.set([s.long, s.wide], i * 2)
    })
    g.setAttribute('iR', new InstancedBufferAttribute(r, 4))
    g.setAttribute('iS', new InstancedBufferAttribute(size, 2))
    const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.13, metalness: 0.08, envMapIntensity: 1.5 })
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u)
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
attribute float aH; attribute vec4 iR; attribute vec2 iS; varying float vH, vFar; varying vec4 vR; varying vec3 vL; varying vec2 vS; uniform float uT, uHum, uBreak, uKeep; uniform vec3 uFrom;`)
        .replace('#include <begin_vertex>', `vec3 home = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz; vFar = length(home - uFrom); vH = aH; vR = iR; vS = iS; vL = position;
vec3 transformed = position; transformed.xz += vec2(sin(uT * 83. + iR.x * 40.), cos(uT * 71. + iR.y * 40.)) * uHum * .05 * aH; transformed *= home.y < uKeep ? 1. : 1. - step(vFar * .005, uBreak);`)
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
varying float vH, vFar; varying vec4 vR; varying vec3 vL; varying vec2 vS; uniform float uT, uLit, uBase, uWaveR, uWaveK, uGain; uniform vec3 uA, uB, uWaveC;
float ch(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`)
        .replace('#include <color_fragment>', `float h_ = clamp(vH, 0., 1.); float ang = floor((atan(vL.z, vL.x) / 6.28318 + 1.) * 6.); float px = floor(h_ * vS.x * 7.); float vein = ch(vec2(px, ang + floor(vR.x * 90.)));
vec3 own = mix(uA, uB, smoothstep(.62, .8, vR.y)); vec3 deep = own * own * .3 + own * .07; diffuseColor.rgb = mix(deep, own * .6 + .1, pow(h_, 1.3)) * (.8 + vein * .32);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ float on = smoothstep(vR.z * 3., vR.z * 3. + .35, uLit); float w = exp(-pow((vFar - uWaveR) * .55, 2.)) * uWaveK; float core = pow(clamp(vH, 0., 1.), 1.7) * (.66 + vein * .4); float beat = .8 + .2 * sin(uT * 2.856 + vR.w * 6.28);
totalEmissiveRadiance += own * core * (uBase + on * .85 * beat) * uGain + mix(own, uWaveC, .7) * (core * 3.2 + .12) * w; }`)
        .replace('#include <opaque_fragment>', `{ vec3 V = normalize(vViewPosition); float f = pow(1. - clamp(dot(normal, V), 0., 1.), 2.6); float on = smoothstep(vR.z * 3., vR.z * 3. + .35, uLit); outgoingLight += own * f * (.22 + on * .7) * uGain + uWaveC * f * exp(-pow((vFar - uWaveR) * .55, 2.)) * uWaveK * 1.4; }
#include <opaque_fragment>`)
    }
    this.mesh = new InstancedMesh(g, mat, list.length)
    const m = new Matrix4(), q = new Quaternion(), t = new Quaternion(), sc = new Vector3()
    list.forEach((s, i) => {
      q.setFromUnitVectors(UP, s.dir).multiply(t.setFromAxisAngle(UP, hash(i, 9, seed) * 6.28))
      this.mesh.setMatrixAt(i, m.compose(s.at, q, sc.set(s.wide, s.long, s.wide)))
    })
    this.mesh.frustumCulled = false
    this.mesh.castShadow = this.mesh.receiveShadow = true
  }
}
/** Стены жеоды: кристаллы растут к середине, гнёздами — большой и мелочь вокруг. Перед камерой пусто. */
export function lining(count: number, seed: number, clear: (p: Vector3) => boolean): Spike[] {
  const out: Spike[] = [], d = new Vector3(), j = new Vector3()
  for (let i = 0; i < count; i++) {
    const nest = Math.floor(i / 5), k = i % 5
    const y = 1 - ((nest + 0.5) / (count / 5)) * 1.62, a = nest * 2.39996 + hash(nest, 1, seed) * 0.5
    d.set(Math.cos(a) * Math.sqrt(1 - Math.min(1, y * y)), y, Math.sin(a) * Math.sqrt(1 - Math.min(1, y * y)))
    j.set(hash(i, 2, seed) - 0.5, hash(i, 3, seed) - 0.5, hash(i, 4, seed) - 0.5)
    d.addScaledVector(j, k ? 0.34 : 0.05).normalize()
    const at = wall(d, 1.05)
    if (at.y < 0.5) at.y = 0.4
    const dir = HOLLOW.clone().sub(at).normalize().addScaledVector(j, k ? 2 : 1.2).normalize()
    if (at.y < 1) dir.y = Math.abs(dir.y) + 0.7, dir.normalize()
    const long = k ? 1.9 + hash(i, 5, seed) * 1.9 : 3.6 + hash(i, 5, seed) * 2.8
    if (clear(at.clone().addScaledVector(dir, long * 0.6))) continue
    out.push({ at, dir, long, wide: (k ? 0.75 : 1.3) + hash(i, 6, seed) * (k ? 0.6 : 0.8) })
  }
  return out
}

/** Осколки: взлетают, замирают вместе со временем, собираются в фигуру героя. Полёт считает видеокарта. */
export class Chips {
  readonly mesh: InstancedMesh
  readonly u = { uT: { value: -1 }, uAt: { value: new Vector3() }, uSpeed: { value: 14 }, uDrag: { value: 1.6 }, uG: { value: 0 }, uGather: { value: 0 }, uGone: { value: 0 }, uGlow: { value: 0.6 }, uA: { value: new Color('#8a4dff') }, uB: { value: new Color('#3de0c8') }, uTurn: { value: 0 }, uClear: { value: 0 }, uMid: { value: new Vector3() } }
  private t0 = Infinity
  constructor(n: number, opts: { size: [number, number]; speed: number; drag: number; gravity: number; box: number; seed: number; figure?: Vector3[]; share?: number }) {
    const g = new BufferGeometry(), pos: number[] = [], nor: number[] = []
    // Скол: перекошенный восьмигранник, вытянутый.
    const v = [new Vector3(0, 0.62, 0), new Vector3(0.3, 0.02, 0.06), new Vector3(0.02, -0.04, 0.26), new Vector3(-0.27, 0.05, 0.03), new Vector3(0.03, 0.08, -0.24), new Vector3(0.08, -0.5, 0.02)]
    for (const [a, b, c] of [[0, 2, 1], [0, 3, 2], [0, 4, 3], [0, 1, 4], [5, 1, 2], [5, 2, 3], [5, 3, 4], [5, 4, 1]] as const) {
      const m = v[b]!.clone().sub(v[a]!).cross(v[c]!.clone().sub(v[a]!)).normalize()
      for (const p of [v[a]!, v[b]!, v[c]!]) pos.push(p.x, p.y, p.z), nor.push(m.x, m.y, m.z)
    }
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
    g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
    const a = new Float32Array(n * 4), b = new Float32Array(n * 4), to = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 4; k++) (a[i * 4 + k] = hash(i, k, opts.seed)), (b[i * 4 + k] = hash(i, k + 5, opts.seed))
      const mine = opts.figure && hash(i, 11, opts.seed) < (opts.share ?? 0)
      const p = mine ? opts.figure![Math.floor(hash(i, 12, opts.seed) * opts.figure!.length)]! : null
      to.set(p ? [p.x, p.y, p.z, 1] : [0, 0, 0, 0], i * 4)
    }
    g.setAttribute('iA', new InstancedBufferAttribute(a, 4))
    g.setAttribute('iB', new InstancedBufferAttribute(b, 4))
    g.setAttribute('iTo', new InstancedBufferAttribute(to, 4))
    this.u.uSpeed.value = opts.speed, this.u.uDrag.value = opts.drag, this.u.uG.value = opts.gravity
    const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.08, metalness: 0.12, envMapIntensity: 1.9, side: 2 })
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u)
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec4 iA, iB, iTo; varying vec3 vOwn; varying float vHot; uniform float uT, uSpeed, uDrag, uG, uGather, uGone, uTurn, uClear; uniform vec3 uAt, uMid, uA, uB;
mat3 sp(vec3 a, float r) { a = normalize(a); float c = cos(r), s = sin(r), k = 1. - c; return mat3(c + a.x * a.x * k, a.x * a.y * k + a.z * s, a.x * a.z * k - a.y * s, a.x * a.y * k - a.z * s, c + a.y * a.y * k, a.y * a.z * k + a.x * s, a.x * a.z * k + a.y * s, a.y * a.z * k - a.x * s, c + a.z * a.z * k); }`)
        .replace('#include <beginnormal_vertex>', `float ht_ = clamp((iTo.y + 1.6) / 3.2, 0., 1.); float g_ = iTo.w * clamp((uGather * 1.9 - ht_ * .55 - iB.w * .35), 0., 1.); g_ = g_ * g_ * (3. - 2. * g_);
mat3 im_ = sp(iB.xyz - .5, iB.w * 6.28 + uT * (iA.w - .5) * 9. * exp(-uT * .25) + g_ * 7. * (iA.x - .5)); vec3 objectNormal = im_ * vec3(normal);`)
        .replace('#include <begin_vertex>', `float z_ = iA.x * 2. - 1., a_ = iA.y * 6.28318; vec3 d_ = vec3(sqrt(1. - z_ * z_) * cos(a_), z_ * .8 + .18, sqrt(1. - z_ * z_) * sin(a_));
float e_ = (1. - exp(-uDrag * uT)) / uDrag; float sz_ = mix(${opts.size[0].toFixed(3)}, ${opts.size[1].toFixed(3)}, iB.w * iB.w * iB.w) * step(0., uT);
vec3 p_ = uAt + (iB.xyz - .5) * ${opts.box.toFixed(2)} + d_ * uSpeed * (.18 + iA.z * .82) * e_ - vec3(0., uG * (uT - e_) / uDrag, 0.);
p_.y += sin(uTurn * 2.094 + iA.w * 6.28) * .12 * iB.x;
// К герою — по спирали, снизу вверх.
vec3 to_ = uMid + iTo.xyz; vec3 r_ = p_ - uMid; float w_ = g_ * (2.6 + iA.y * 1.6); r_ = vec3(r_.x * cos(w_) - r_.z * sin(w_), r_.y, r_.x * sin(w_) + r_.z * cos(w_)); p_ = mix(uMid + r_, to_, g_); sz_ *= mix(smoothstep(1.6, 4., length(p_ - cameraPosition)), 1., g_);
sz_ *= mix(1., .55, g_) * (1. - uGone * iTo.w) * (1. - uClear * (1. - iTo.w) * smoothstep(-2.6, -1.4, p_.z)); vOwn = mix(uA, uB, step(.6, iB.x)) * (.7 + iB.y * .6); vHot = g_;
vec3 transformed = im_ * position * sz_ + p_;`)
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vOwn; varying float vHot; uniform float uGlow;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vOwn * .7 + .1;')
        .replace('#include <opaque_fragment>', `{ vec3 V = normalize(vViewPosition); float f = pow(1. - clamp(abs(dot(normal, V)), 0., 1.), 2.); outgoingLight += vOwn * (uGlow * (.35 + f * 1.4) + vHot * 1.15) + f * .25; }
#include <opaque_fragment>`)
    }
    this.mesh = new InstancedMesh(g, mat, n)
    const id = new Matrix4()
    for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, id)
    this.mesh.frustumCulled = false
    this.mesh.visible = false
  }
  fire(t: number, at: Vector3) {
    this.t0 = t
    this.u.uAt.value.copy(at)
  }
  stop() {
    this.t0 = Infinity
  }
  update(t: number) {
    this.u.uT.value = t - this.t0
    this.mesh.visible = t >= this.t0
  }
}
/** Точки на поверхности героя ростом `tall`: куда садятся осколки. Середина — в нуле. */
export function figure(tall: number, n: number): Vector3[] {
  const px = tall / 32, out: Vector3[] = []
  const box = [[0, 12, 0, 8, 8, 8], [0, 2, 0, 8, 12, 4], [-6, 2, 0, 4, 12, 4], [6, 2, 0, 4, 12, 4], [-2, -10, 0, 4, 12, 4], [2, -10, 0, 4, 12, 4]] as const
  for (let i = 0; i < n; i++) {
    const [x, y, z, w, h, d] = box[i % 6]!, f = hash(i, 1, 3), a = hash(i, 2, 3) - 0.5, b = hash(i, 3, 3) - 0.5
    const p = f < 0.62 ? [a * w, b * h, d / 2] : f < 0.8 ? [w / 2 * Math.sign(a), b * h, (hash(i, 4, 3) - 0.5) * d] : [a * w, h / 2 * Math.sign(b), (hash(i, 4, 3) - 0.5) * d]
    out.push(new Vector3((x + p[0]!) * px, (y + p[1]!) * px, (z + p[2]!) * px))
  }
  return out
}
