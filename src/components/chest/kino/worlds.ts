import { BackSide, Color, CylinderGeometry, IcosahedronGeometry, Mesh, PlaneGeometry, Quaternion, ShaderMaterial, Vector3 } from 'three'
import { NOISE } from './glsl'
import type { Kind, Slab } from './isle'
import { mix } from './keys'
import { hash } from './paint'

/** Два мира «Портала»: зимняя поляна с сиянием и пещеры Незера над лавой. */
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const key = (x: number, y: number, z: number) => x + ',' + y + ',' + z
const DOME = 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }'

/** Ночь над снегами: занавеси сияния, луна за елями. */
export class AuroraSky {
  readonly mesh: Mesh
  readonly u = { uT: { value: 0 }, uA: { value: new Color('#28ffb0') }, uB: { value: new Color('#8a4dff') }, uK: { value: 1 }, uGlow: { value: new Color(0, 0, 0) }, uMoon: { value: new Vector3(-0.52, 0.5, -1).normalize() }, uMoonR: { value: 0.049 } }
  constructor() {
    this.mesh = new Mesh(new IcosahedronGeometry(400, 4), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false, uniforms: this.u, vertexShader: DOME,
      fragmentShader: /* glsl */ `
varying vec3 vD; uniform float uT, uK, uMoonR; uniform vec3 uA, uB, uGlow, uMoon; ${NOISE}
float stars(vec3 d, float s, float cut) { vec3 p = d * s, i = floor(p), f = fract(p) - .5; vec3 r = h33(i); float l = length(f - (r - .5) * .6); return step(cut, r.x) * exp(-l * l * 40.) * (.4 + r.z * r.z * 3.) * (.7 + .3 * sin(uT * (1. + r.y * 3.) + r.z * 30.)); }
void main() {
  vec3 d = normalize(vD); float up = max(0., d.y);
  vec3 c = mix(vec3(.018, .045, .11), vec3(.004, .008, .03), smoothstep(0., .6, up)); c += vec3(.03, .07, .13) * exp(-up * 9.);
  // Занавесь: складки бегут вбок, от нижней кромки вверх тянутся лучи.
  for (int i = 0; i < 3; i++) {
    float f = float(i); vec2 q = d.xz / (up + .28 + f * .07); float w = q.y + sin(q.x * (1.1 + f * .3) + uT * .11 + f * 2.) * .5 + vnoise(vec3(q * 1.3, uT * .09 + f * 9.)) * 1.1;
    float band = w + .55 + f * .85; float foot = smoothstep(0., .07, band) * exp(-max(0., band) * 1.7); float comb = .35 + .9 * pow(vnoise(vec3(q.x * 9. + w * 2., uT * .35, f * 5.)), 1.5);
    c += mix(uA, uB, clamp(band * 1.25 + f * .16, 0., 1.)) * foot * comb * uK * (.85 - f * .2) * smoothstep(.02, .22, d.y);
  }
  c += vec3(.85, .92, 1.) * (stars(d, 60., .95) * 1.4 + stars(d, 130., .95) * .8) * smoothstep(.02, .3, d.y);
  float a = acos(clamp(dot(d, uMoon), -1., 1.)); c += vec3(.75, .88, 1.) * ((1. - smoothstep(uMoonR * .95, uMoonR * 1.03, a)) * (1.6 + fbm3(d * 26.) * .9) + exp(-max(0., a - uMoonR) * 9.) * .24);
  c += uGlow * exp(-abs(d.y) * 7.) * (1. - smoothstep(-.6, .6, d.z));
  // Одна не-число точка в отражениях чернит всю сцену.
  if (!(c.r + c.g + c.b < 1e3)) c = vec3(.01, .02, .05);
  gl_FragColor = vec4(c, 1.);
}`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -10
  }
}

/** Пещера: дымка густеет к своду, у горизонта зарево лавы. */
export class HellSky {
  readonly mesh: Mesh
  readonly u = { uT: { value: 0 }, uK: { value: 1 }, uHot: { value: new Color('#ff6a1c') } }
  constructor() {
    this.mesh = new Mesh(new IcosahedronGeometry(400, 4), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false, uniforms: this.u, vertexShader: DOME,
      fragmentShader: /* glsl */ `
varying vec3 vD; uniform float uT, uK; uniform vec3 uHot; ${NOISE}
void main() {
  vec3 d = normalize(vD); vec2 q = d.xz / (abs(d.y) + .25); float n = fbm(vec3(q * 1.6, uT * .05)), m = fbm(vec3(q * 4.2 + n * 2., uT * .1));
  float h = exp(-abs(d.y + .02) * 3.6); vec3 c = mix(vec3(.05, .008, .012), uHot * .62, h) * (.55 + n * .9);
  // Своды: крупные наплывы камня с отсветом снизу.
  float roof = smoothstep(.12, .5, d.y); c = mix(c, vec3(.075, .016, .016) * (.35 + m * 1.7) + uHot * .1 * smoothstep(.62, .85, m) * h * 4., roof);
  gl_FragColor = vec4(c * uK, 1.);
}`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -10
  }
}

const LAVA = /* glsl */ `
vec3 lava(vec2 p, float t, float hot) {
  p = (floor(p * 4.) + .5) / 4.; float n = fbm3(vec3(p * .22, t * .12)); float m = fbm3(vec3(p * .6 + n * 3., t * .25 + 7.)); float v = n * .55 + m * .6 + hot;
  float q = floor(clamp((v - .3) * 1.9, 0., .999) * 6.) / 5.;
  vec3 c = mix(vec3(.16, .018, .004), vec3(.78, .12, .01), smoothstep(0., .4, q)); c = mix(c, vec3(1.7, .5, .05), smoothstep(.35, .75, q)); return mix(c, vec3(3.4, 1.75, .45), smoothstep(.75, 1., q));
}`
/** Море лавы: точки 4 на блок, корка плывёт между жаркими швами. */
export class LavaSea {
  readonly mesh: Mesh
  readonly u = { uT: { value: 0 }, uFog: { value: new Color('#7a1c08') }, uD: { value: 0.012 }, uK: { value: 1 } }
  constructor(y: number) {
    this.mesh = new Mesh(new PlaneGeometry(420, 420), new ShaderMaterial({
      uniforms: this.u,
      vertexShader: 'varying vec3 vW; varying float vZ; void main() { vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 m = viewMatrix * w; vZ = -m.z; gl_Position = projectionMatrix * m; }',
      fragmentShader: `varying vec3 vW; varying float vZ; uniform float uT, uD, uK; uniform vec3 uFog; ${NOISE} ${LAVA} void main() { vec3 c = lava(vW.xz + vec2(uT * .5, uT * .22), uT, .06) * uK; gl_FragColor = vec4(mix(uFog, c, exp(-vZ * vZ * uD * uD)), 1.); }`,
    }))
    this.mesh.rotation.x = -Math.PI / 2
    this.mesh.position.set(0, y, -60)
    this.mesh.frustumCulled = false
  }
}
/** Лавопад: струи рвутся, внизу — брызги и дымка. */
export class LavaFall {
  readonly mesh: Mesh
  readonly u: { uT: { value: number }; uFog: { value: Color }; uD: { value: number }; uK: { value: number } }
  constructor(at: Vector3, wide: number, tall: number, sea: LavaSea) {
    this.u = { uT: sea.u.uT, uFog: sea.u.uFog, uD: sea.u.uD, uK: { value: 1 } }
    this.mesh = new Mesh(new CylinderGeometry(wide / 2, wide / 2, tall, 24, 1, true), new ShaderMaterial({
      uniforms: this.u, side: 2,
      vertexShader: 'varying vec3 vL; varying float vZ; varying vec3 vN; void main() { vL = position; vN = normalize(normalMatrix * normal); vec4 m = modelViewMatrix * vec4(position, 1.); vZ = -m.z; gl_Position = projectionMatrix * m; }',
      fragmentShader: `varying vec3 vL; varying float vZ; varying vec3 vN; uniform float uT, uD, uK; uniform vec3 uFog; ${NOISE} ${LAVA}
void main() { float a = atan(vL.z, vL.x) * ${(wide / 2).toFixed(2)}; float s = vnoise(vec3(floor(a * 2.) * 1.7, 3., 1.)); vec2 p = vec2(a * 3.2, vL.y * .55 + uT * (9. + s * 5.)); float hot = .16 + .22 * smoothstep(.45, .9, vnoise(vec3(floor(a * 2.) * .9, vL.y * .08 + uT * 1.3, 5.)));
 vec3 c = lava(p, uT, hot) * uK * 1.35 * (.75 + .5 * abs(vN.z)); gl_FragColor = vec4(mix(uFog, c, exp(-vZ * vZ * uD * uD * .35)), 1.); }`,
    }))
    this.mesh.position.copy(at)
    this.mesh.scale.z = 0.35
    this.mesh.frustumCulled = false
  }
}

/** Ель: ствол, лапы ярусами, на лапах снег. */
export function spruce(out: Map<string, Kind>, caps: Slab[], x: number, y: number, z: number, h: number, seed: number) {
  for (let i = 0; i < h - 1; i++) out.set(key(x, y + i, z), 'log')
  const none = new Quaternion()
  for (let i = 2; i <= h; i++) {
    const k = 1 - (i - 2) / (h - 1), r = i === h ? 0 : (i % 2 ? 0.55 : 1) * (0.7 + k * 2.6)
    for (let a = -3; a <= 3; a++)
      for (let b = -3; b <= 3; b++) {
        const d = Math.hypot(a, b)
        if (d > r + 0.2 || (d > r - 0.6 && hash(x + a, z + b + i, seed) > 0.72)) continue
        if (a || b || i >= h - 1) out.set(key(x + a, y + i, z + b), 'pine')
        if (hash(x + a, z + b, seed + i) > 0.3) caps.push({ at: V(x + a, y + i + 0.6, z + b), turn: none, size: [1.02, 0.24, 1.02], kind: 'snow' })
      }
  }
}

/** Поляна: снег, сугробы, руины храма и ели стеной. Ближе к порталу ровно. */
export function clearing() {
  const out = new Map<string, Kind>(), caps: Slab[] = []
  const R = 30
  for (let x = -R; x <= R; x++)
    for (let z = -26; z <= 26; z++) {
      const r = Math.hypot(x, z * 1.1)
      if (r > R + hash(x, z, 1) * 2) continue
      const lane = Math.max(0, Math.abs(x) - 5) / 10
      const y = Math.hypot(x, z) < 6 || Math.abs(x) < 4 ? 0 : Math.round(lane * lane * 2.4 + Math.sin(x * 0.4 + z * 0.23) * 0.7 * Math.min(1, lane * 2) + (hash(x >> 1, z >> 1, 3) - 0.5) * 0.8)
      out.set(key(x, y, z), 'snow')
      out.set(key(x, y - 1, z), 'dirt')
      out.set(key(x, y - 2, z), 'dirt')
    }
  const top = (x: number, z: number) => {
    for (let y = 8; y > -4; y--) if (out.get(key(x, y, z)) === 'snow') return y + 1
    return 1
  }
  for (const [x, z, h] of [[-7, 9, 10], [8, 12, 12], [-10, 3, 13], [11, 4, 11], [-13, -5, 15], [14, -6, 14], [-8, -9, 12], [9, -11, 13], [-17, 8, 14], [18, 10, 13], [-5, 18, 11], [6, 21, 12], [-20, -14, 16], [21, -15, 16], [-14, 15, 12], [15, 18, 12], [-3, -17, 13], [4, -20, 14], [-24, 2, 15], [25, 0, 15]] as const) spruce(out, caps, x, top(x, z), z, h, x * 3 + z)
  // Руины: ступени, обломанные колонны, упавшая балка.
  for (let x = -5; x <= 5; x++) for (let z = -2; z <= 3; z++) if (Math.abs(x) + Math.max(0, z) < 7.5) out.set(key(x, 0, z), hash(x, z, 5) > 0.24 ? 'ruin' : 'snow')
  for (const [x, z, h] of [[-6, 2, 5], [6, 2, 3], [-6, -3, 7], [6, -3, 6], [-7, 6, 2], [7, 6, 4]] as const)
    for (let y = 1; y <= h; y++) {
      out.set(key(x, y, z), 'ruin')
      if (y === h) caps.push({ at: V(x, y + 0.6, z), turn: new Quaternion(), size: [1.04, 0.22, 1.04], kind: 'snow' })
    }
  return { blocks: out, caps }
}

/** Незер: берега по бокам, своды с сосульками и светокамнем, базальт, мост крепости, грибы. */
export function caverns(sea: number) {
  const out = new Map<string, Kind>()
  const put = (x: number, y: number, z: number, k: Kind) => out.set(key(Math.round(x), Math.round(y), Math.round(z)), k)
  // Уступы берега: чем дальше от середины, тем выше.
  for (let z = -78; z <= 2; z += 1)
    for (const s of [-1, 1]) {
      const near = 11 + Math.sin(z * 0.17 + s) * 4 + hash(z >> 2, s, 3) * 3
      for (let d = 0; d < 15; d++) {
        const x = s * (near + d), hgt = sea + 1 + Math.pow(d / 14, 1.4) * (18 + Math.sin(z * 0.1 + s * 2) * 7) + (hash(x >> 1, z >> 1, 7) - 0.5) * 3
        const y = Math.round(hgt)
        for (let k = 0; k < (d < 2 ? 3 : 4); k++) put(x, y - k, z, d < 1 && hash(x, z, 9) > 0.5 ? 'magma' : k ? 'rack' : hash(x >> 2, z >> 2, 11) > 0.55 ? 'nylium' : 'rack')
      }
    }
  // Свод: плита с сосульками и гроздьями светокамня.
  for (let x = -26; x <= 26; x++)
    for (let z = -76; z <= -4; z++) {
      const y = 30 + Math.round(Math.sin(x * 0.2) * 2 + Math.cos(z * 0.17) * 2.5)
      const drop = hash(x >> 1, z >> 1, 21) > 0.9 ? Math.floor(hash(x >> 1, z >> 1, 22) * 9) : 0
      for (let k = 0; k <= drop; k++) put(x, y - k, z, k > drop - 2 && drop > 3 && hash(x >> 1, z >> 1, 23) > 0.5 ? 'lamp' : 'rack')
    }
  // Базальтовые столбы из лавы.
  for (const [x, z, h] of [[-9, -34, 11], [10, -40, 15], [-13, -56, 19], [14, -60, 22], [6, -28, 6], [-6, -26, 5]] as const)
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let y = sea - 1; y < sea + h - hash(a, b, x) * 3; y++) put(x + a, y, z + b, y < sea + 1 ? 'magma' : hash(x, y, 4) > 0.8 ? 'black' : 'basalt')
  // Мост крепости поперёк: пролёты и окна.
  for (let x = -26; x <= 26; x++) {
    if (Math.abs(x) < 9) continue
    for (let z = -66; z <= -63; z++) for (let y = 6; y <= 7; y++) put(x, y, z, 'nbrick')
    for (const z of [-66, -63]) put(x, 8, z, 'nbrick'), x % 2 && put(x, 9, z, 'nbrick')
    if (x % 9 === 0) for (let y = sea; y < 6; y++) for (let a = 0; a < 2; a++) for (let b = -65; b <= -64; b++) put(x + a, y, b, 'nbrick')
  }
  // Багровые грибы на уступах.
  for (const [x, z, h] of [[-17, -18, 8], [18, -24, 10], [-19, -42, 11], [20, -48, 9], [-15, -8, 7]] as const) {
    let y = sea
    for (let k = 26; k > sea; k--) if (out.has(key(x, k, z)) && k < 20) { y = k; break }
    for (let k = 1; k <= h; k++) put(x, y + k, z, 'nbrick')
    for (let k = 0; k < 4; k++) { const r = [1, 2.4, 3.2, 3.4][k]!; for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) { const d = Math.hypot(a, b); if (d < r && (k === 0 || d > r - 1.3)) put(x + a, y + h + 1 - k, z + b, hash(a, b + k, x) > 0.9 ? 'lamp' : 'wart') } }
  }
  void mix
  return out
}
