import { AdditiveBlending, BoxGeometry, Color, CylinderGeometry, Group, InstancedBufferAttribute, InstancedMesh, Mesh, MeshStandardMaterial, Object3D, PlaneGeometry, ShaderMaterial, Vector3 } from 'three'
import { NOISE } from './glsl'
import { hash, pick, type Skin } from './paint'
import { Sculpt } from './sculpt'
import { withRim } from './stage'

/** Ночной клуб для «Эмоций»: светящийся пол, стена эквалайзера вокруг, колонки, лазеры и зеркальный шар. */
const HUES = `vec3 hue(float k) { k = fract(k) * 4.; vec3 a = vec3(1., .16, .72), b = vec3(.5, .2, 1.), c = vec3(.1, .8, 1.), d = vec3(1., .78, .18); return k < 1. ? mix(a, b, k) : k < 2. ? mix(b, c, k - 1.) : k < 3. ? mix(c, d, k - 2.) : mix(d, a, k - 3.); }`

export class DanceFloor {
  readonly mesh: Mesh
  /** uBeat — счёт долей (целая часть — номер, дробная — фаза), uPow — разогрев 0…1, uR — кольцо от удара. */
  readonly u = { uBeat: { value: 0 }, uPow: { value: 0 }, uR: { value: -1 }, uRk: { value: 0 }, uIn: { value: 0 }, uT: { value: 0 }, uFog: { value: new Color('#0a0418') } }
  constructor() {
    this.mesh = new Mesh(new PlaneGeometry(90, 90), new ShaderMaterial({
      uniforms: this.u,
      vertexShader: 'varying vec3 vW; varying float vZ; void main() { vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 m = viewMatrix * w; vZ = -m.z; gl_Position = projectionMatrix * m; }',
      fragmentShader: `varying vec3 vW; varying float vZ; uniform float uBeat, uPow, uR, uRk, uIn, uT; uniform vec3 uFog; ${NOISE} ${HUES}
void main() {
  vec2 q = vW.xz / 1.5; vec2 i = floor(q), f = fract(q); float n = floor(uBeat), ph = fract(uBeat); float r = length((i + .5) * 1.5);
  // Плитка: рамка тёмная, внутри блик по краю точками, как у блока.
  vec2 px = floor(f * 16.); float e = min(min(px.x, px.y), min(15. - px.x, 15. - px.y)); float body = step(1., e);
  float h = h13(vec3(i, 1.)), hn = h13(vec3(i, n * 3.1 + 7.)), hp = h13(vec3(i, n * 3.1 - 3.1 + 7.));
  float duty = mix(.86, .42, uPow); float on = step(duty, hn) * exp(-ph * mix(2.4, 1.3, uPow)) + step(duty, hp) * max(0., .22 - ph) * .6;
  float idle = .05 + .05 * sin(uT * .8 + h * 20.);
  float ring = uRk * exp(-pow((r - uR) * .9, 2.)); float pull = uIn * pow(max(0., sin(r * 1.1 + uT * 11.)), 6.) * smoothstep(16., 2., r);
  vec3 c = hue(h * .5 + n * .13 + r * .03); float k = (idle + on * (.45 + uPow * .9) + ring * 2.2 + pull * 1.5) * body;
  c = c * k * (.75 + .35 * step(2., e) + .5 * step(.93, h13(vec3(px, h)))) + vec3(.012, .008, .03) * (1. - body);
  // Зайчики от зеркального шара.
  vec2 s = vec2(atan(vW.z + 3., vW.x) * 7. + uT * .9, 14. / (1. + length(vW.xz + vec2(0., 3.)) * .4)); vec2 sf = fract(s) - .5; c += vec3(.9, .85, 1.) * step(max(abs(sf.x), abs(sf.y)), .16) * step(.62, h13(vec3(floor(s), 5.))) * .32 * uPow;
  gl_FragColor = vec4(mix(uFog, c, exp(-vZ * vZ * .0011)), 1.);
}`,
    }))
    this.mesh.rotation.x = -Math.PI / 2
    this.mesh.frustumCulled = false
  }
}

const COLS = 46, ROWS = 17
/** Стена эквалайзера: дуга столбиков из блоков, каждый скачет по-своему, но в такт. */
export class Equalizer {
  readonly mesh: InstancedMesh
  readonly u = { uBeat: { value: 0 }, uPow: { value: 0 }, uT: { value: 0 }, uFlat: { value: 0 } }
  constructor(R: number) {
    const g = new BoxGeometry(1, 0.62, 1), at: number[] = [], o = new Object3D()
    const mat = new MeshStandardMaterial({ color: '#06030c', roughness: 0.32, metalness: 0.5, emissive: 0xffffff })
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u)
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aC; varying vec3 vC2; varying vec3 vBox;').replace('#include <begin_vertex>', 'vec3 transformed = position; vC2 = aC; vBox = position;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vC2; varying vec3 vBox; uniform float uBeat, uPow, uT, uFlat; ${NOISE} ${HUES}`)
        .replace('#include <emissivemap_fragment>', `float ph = fract(uBeat); float n = floor(uBeat); float side = abs(vC2.x - .5) * 2.;
 float lv = (.16 + .84 * vnoise(vec3(vC2.x * 13., floor(uT * 15.) * .37, 3.))) * mix(.2, 1.06, uPow) * (.5 + .5 * exp(-ph * 3.) * (.6 + .4 * h11(n + floor(vC2.x * 9.)))) * (1. - .25 * side); lv = mix(lv, .04, uFlat);
 float lit = step(vC2.y, lv), cap = step(abs(vC2.y - lv - .02), .03) * (1. - lit); vec3 hc = mix(hue(.02 + vC2.x * .5), vec3(1., .8, .25), smoothstep(.55, .95, vC2.y));
 vec2 bx = abs(vBox.xy) * vec2(2., 3.2); float in_ = step(max(bx.x, bx.y), .84);
 hc = pow(hc, vec3(1.7)); totalEmissiveRadiance = hc * (lit * (.3 + .95 * in_) * (.6 + .55 * exp(-ph * 4.) * uPow + uPow * .2) + cap * 1.9) + hc * .01;`)
    }
    withRim(mat, 0.12)
    this.mesh = new InstancedMesh(g, mat, COLS * ROWS)
    for (let c = 0; c < COLS; c++)
      for (let r = 0; r < ROWS; r++) {
        const a = (c / (COLS - 1) - 0.5) * 3.5
        o.position.set(Math.sin(a) * R, 0.36 + r * 0.72, -Math.cos(a) * R + 1)
        o.rotation.y = -a
        o.scale.set(((R * 3.5) / COLS) * 0.84, 1, 0.9)
        o.updateMatrix()
        this.mesh.setMatrixAt(c * ROWS + r, o.matrix)
        at.push(c / (COLS - 1), (r + 0.5) / ROWS, 0)
      }
    g.setAttribute('aC', new InstancedBufferAttribute(new Float32Array(at), 3))
    this.mesh.frustumCulled = false
  }
}

const DARK = ['#0c0912', '#14101d', '#1d172a', '#2a2140', '#3b2f58'] as const
const PINK = ['#7a1450', '#b8207a', '#ff3aa8', '#ff8ad0', '#ffd8f0'] as const
/** Колонка: две тарелки ходят в такт. */
export class Speaker {
  readonly root = new Group()
  private readonly kit: ReturnType<Sculpt['build']>
  constructor(scale: number, seed: number) {
    const s = new Sculpt()
    s.bone('box', null).bone('big', 'box', [0, 11, 8]).bone('small', 'box', [0, 27, 8]).bone('top', 'box', [0, 37, 8])
    const wood: Skin = (x, y, w, h) => { const e = Math.min(x, y, w - 1 - x, h - 1 - y); return pick(DARK, e < 1 ? 0.95 : e < 2 ? 0.2 : 0.4 + (hash(x, y, seed) - 0.5) * 0.22) }
    s.box('box', [-10, 0, -8], [20, 42, 16], wood, { glow: (x, y, w, h, f) => { const e = Math.min(x, y, w - 1 - x, h - 1 - y); return f === 4 && e === 1 ? [255, 58, 168, 255] : [0, 0, 0, 255] } })
    const cone = (hot: readonly string[]): Skin => (x, y, w, h) => { const r = Math.max(Math.abs(x - (w - 1) / 2), Math.abs(y - (h - 1) / 2)) / (w / 2); return pick(r > 0.78 ? hot : r < 0.3 ? hot : DARK, r > 0.78 ? 0.55 : r < 0.3 ? 0.95 : 0.2 + r * 0.6) }
    const ring: Skin = (x, y, w, h) => { const r = Math.max(Math.abs(x - (w - 1) / 2), Math.abs(y - (h - 1) / 2)) / (w / 2), c = pick(PINK, r > 0.78 ? 0.5 : 0.8); return r > 0.78 || r < 0.3 ? c : [0, 0, 0, 255] }
    s.box('big', [-8, -8, 0], [16, 16, 2], cone(PINK), { glow: ring }).box('big', [-3, -3, 1.4], [6, 6, 2], cone(PINK), { glow: ring })
    s.box('small', [-5, -5, 0], [10, 10, 2], cone(PINK), { glow: ring }).box('small', [-2, -2, 1.4], [4, 4, 2], cone(PINK), { glow: ring })
    s.box('top', [-7, -1, 0], [14, 3, 1], (x) => pick(PINK, x % 3 === 0 ? 0.1 : 0.7), { glow: (x) => (x % 3 === 0 ? [0, 0, 0, 255] : [120, 220, 255, 255]) })
    this.kit = s.build(scale, { roughness: 0.45, metalness: 0.2 })
    this.root.add(this.kit.root)
  }
  pump(k: number, glow: number) {
    this.kit.bones.big!.scale.set(1 + k * 0.08, 1 + k * 0.08, 1 + k * 1.6)
    this.kit.bones.small!.scale.set(1 + k * 0.1, 1 + k * 0.1, 1 + k * 1.2)
    this.kit.bones.box!.scale.set(1 + k * 0.03, 1 - k * 0.035, 1)
    this.kit.mat.emissiveIntensity = glow
  }
}

/** Лазеры из точки под потолком: тонкие, ровные, каждый своего цвета. */
export class Lasers {
  readonly root = new Group()
  private readonly rays: { m: Mesh; mat: ShaderMaterial; i: number }[] = []
  constructor(from: Vector3[], hues: string[]) {
    from.forEach((p, i) => {
      const g = new CylinderGeometry(0.06, 0.06, 60, 6, 1, true)
      g.translate(0, -30, 0)
      const mat = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uC: { value: new Color(hues[i % hues.length]!) }, uK: { value: 0 } }, vertexShader: 'varying float vY; void main() { vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying float vY; uniform vec3 uC; uniform float uK; void main() { gl_FragColor = vec4((pow(uC, vec3(1.4)) * 3.2 + .12) * uK * (.35 + .65 * vY), 1.); }' })
      const m = new Mesh(g, mat)
      m.position.copy(p)
      m.frustumCulled = false
      this.root.add(m), this.rays.push({ m, mat, i })
    })
  }
  aim(t: number, on: number, k: number, wide: number) {
    this.rays.forEach(({ m, mat, i }) => {
      const s = i % 2 ? 1 : -1, w = Math.sin(t * (1.1 + (i % 3) * 0.23) + i * 1.7)
      m.rotation.set(0.5 * wide * Math.cos(t * 0.9 + i * 2.1) + 0.12, 0, s * 0.42 * wide * w + s * 0.24)
      mat.uniforms.uK!.value = i < on ? k : 0
      m.visible = i < on && k > 0.01
    })
  }
}

/** Зеркальный шар из кубиков. */
export class MirrorBall {
  readonly root = new Group()
  constructor(r: number) {
    const spots: Vector3[] = [], N = 5
    for (let x = -N; x <= N; x++) for (let y = -N; y <= N; y++) for (let z = -N; z <= N; z++) { const d = Math.hypot(x, y, z); if (d <= N + 0.2 && d > N - 1.05) spots.push(new Vector3(x, y, z)) }
    const m = new InstancedMesh(new BoxGeometry(0.94, 0.94, 0.94), new MeshStandardMaterial({ color: '#dfe4ff', metalness: 1, roughness: 0.12, envMapIntensity: 2.4 }), spots.length), o = new Object3D(), c = new Color()
    spots.forEach((p, i) => { o.position.copy(p); o.rotation.set((hash(i, 1) - 0.5) * 0.2, (hash(i, 2) - 0.5) * 0.2, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.setScalar(0.55 + hash(i, 3) * 0.6)) })
    m.frustumCulled = false
    m.scale.setScalar(r / N)
    const rope = new Mesh(new BoxGeometry(0.08, 14, 0.08), new MeshStandardMaterial({ color: '#1a1428' }))
    rope.position.y = 7
    this.root.add(m, rope)
  }
}
