import { AdditiveBlending, Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshPhysicalMaterial, OctahedronGeometry, PlaneGeometry, ShaderMaterial, Vector3 } from 'three'
import { NOISE } from './glsl'
import { pick, rgb, type Skin } from './paint'
import { Sculpt } from './sculpt'

const FRAME = ['#1c6d86', '#2fa7c4', '#6ee2f2', '#c4fbff', '#ffffff']
const CORE = ['#7a1050', '#c41f86', '#ff4fb8', '#ff9fe0', '#fff0fb']

/** Кристалл Края: две стеклянные клети крутятся вразнобой, внутри гранёное сердце, под ним каменная чаша. */
export class Crystal {
  readonly root = new Group()
  private readonly kit: ReturnType<Sculpt['build']>
  private readonly heart: Mesh
  private readonly halo: Mesh
  constructor(readonly at: Vector3) {
    const s = new Sculpt()
    s.bone('base', null).bone('a', null).bone('b', 'a').bone('core', 'b')
    const stone: Skin = (x, y, _w, h) => pick(['#19141f', '#2b2434', '#40374c', '#5b5068', '#83768f'], 0.5 + (y === 0 ? 0.45 : y === h - 1 ? -0.4 : 0) + (((x * 7 + y * 3) % 5) - 2) * 0.06)
    s.box('base', [-6, -12, -6], [12, 3, 12], stone).box('base', [-4, -9, -4], [8, 2, 8], stone)
    // Клеть — двенадцать рёбер: блик по длине, угол белый.
    const bar: Skin = (x, y, w, h) => { const e = Math.min(x, w - 1 - x, y, h - 1 - y); const end = w > h ? Math.min(x, w - 1 - x) : Math.min(y, h - 1 - y); return pick(FRAME, end < 1 ? 0.99 : 0.42 + (e === 0 ? 0.2 : 0) + ((x + y) % 5 === 0 ? 0.25 : 0)) }
    const glow: Skin = (x, y, w, h, f) => { const c = bar(x, y, w, h, f); return [c[0] * 0.35, c[1] * 0.5, c[2] * 0.6, 255] }
    const cage = (bone: string, r: number, t: number) => {
      const L = r * 2
      for (const a of [-1, 1]) for (const b of [-1, 1]) {
        s.box(bone, [-r, a * r - t / 2, b * r - t / 2], [L, t, t], bar, { glow }).box(bone, [a * r - t / 2, -r, b * r - t / 2], [t, L, t], bar, { glow }).box(bone, [a * r - t / 2, b * r - t / 2, -r], [t, t, L], bar, { glow })
      }
    }
    cage('a', 6, 1.4)
    cage('b', 4, 1.1)
    this.kit = s.build(1 / 16, { roughness: 0.12, metalness: 0.1, envMapIntensity: 2, emissiveIntensity: 1.6 })
    this.root.add(this.kit.root)
    void rgb
    this.heart = new Mesh(new OctahedronGeometry(0.17, 0), new MeshPhysicalMaterial({ color: CORE[2], emissive: new Color(CORE[2]), emissiveIntensity: 5, roughness: 0.05, flatShading: true }))
    this.heart.scale.set(1, 1.45, 1)
    this.halo = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uC: { value: new Color(CORE[2]) }, uK: { value: 1 }, uT: { value: 0 } }, vertexShader: 'varying vec2 vP; void main() { vP = uv * 2. - 1.; vec4 m = modelViewMatrix * vec4(0., 0., 0., 1.); m.xy += position.xy * 3.4; gl_Position = projectionMatrix * m; }', fragmentShader: 'varying vec2 vP; uniform vec3 uC; uniform float uK, uT; void main() { float r = length(vP); float a = exp(-r * r * 9.) * .5 + max(0., .06 - abs(vP.y) * .5) * max(0., 1. - abs(vP.x)) * 5. + max(0., .05 - abs(vP.x) * .5) * max(0., 1. - abs(vP.y)) * 3.; gl_FragColor = vec4(uC * a * uK * (.85 + .15 * sin(uT * 7.)), 1.); }' }))
    this.root.add(this.heart, this.halo)
    this.root.position.copy(at)
  }
  update(t: number, power: number) {
    const y = Math.sin(t * 1.6 + this.at.x) * 0.09
    const { a, b } = this.kit.bones
    a!.rotation.set(0.62, t * 1.1 + this.at.x, 0.3)
    b!.rotation.set(-0.7, -t * 2.3, 0.45)
    a!.position.y = y * 16
    this.heart.position.y = y
    this.heart.rotation.set(0, -t * 3, 0.1)
    this.halo.position.y = y
    ;(this.halo.material as ShaderMaterial).uniforms.uT!.value = t
    ;(this.halo.material as ShaderMaterial).uniforms.uK!.value = power
    ;(this.heart.material as MeshPhysicalMaterial).emissiveIntensity = 3 + power * 3
  }
}

/** Луч: раскалённая нить, вокруг неё закрученная плазма; бежит от кристалла к сундуку. */
export class Ray {
  readonly mesh: Mesh
  readonly u = { uT: { value: 0 }, uC: { value: new Color('#ff6fd0') }, uK: { value: 1 }, uCut: { value: 0 }, uLen: { value: 1 } }
  constructor(radius = 0.2) {
    const g = new CylinderGeometry(radius, radius, 1, 20, 48, true)
    g.translate(0, 0.5, 0)
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: this.u,
      vertexShader: `varying vec2 vU; varying float vF; uniform float uT, uLen; ${NOISE} void main() { vU = uv; vec3 p = position; float w = sin(uv.y * 3.14159); p.xz *= .55 + .45 * w; p.xz += vec2(vnoise(vec3(uv.y * uLen * .8 - uT * 3., 1., uT)) - .5, vnoise(vec3(uv.y * uLen * .8 - uT * 3., 7., uT)) - .5) * .22 * w; vec4 m = modelViewMatrix * vec4(p, 1.); vF = abs(dot(normalize(normalMatrix * normal), normalize(m.xyz))); gl_Position = projectionMatrix * m; }`,
      fragmentShader: `varying vec2 vU; varying float vF; uniform float uT, uK, uCut, uLen; uniform vec3 uC; ${NOISE} void main() { float y = vU.y * uLen; float n = fbm3(vec3(cos(vU.x * 6.28318 + y * 2.1 - uT * 6.), sin(vU.x * 6.28318 + y * 2.1 - uT * 6.), y * 1.6 + uT * 9.)); float f = clamp(vF, 0., 1.); float core = pow(f, 9.) * .9; float skin = pow(f, 1.6) * smoothstep(.38, .75, n) * .8; float pulse = 1. + 1.6 * smoothstep(.86, 1., sin(y * 1.4 + uT * 16.) * .5 + .5); vec3 c = uC * skin * 1.5 + mix(uC, vec3(1.), .55) * core * pulse; c *= step(uCut, vU.y) * (1. + 5. * exp(-abs(vU.y - uCut) * 26.) * step(.001, uCut)); gl_FragColor = vec4(c * uK, 1.); }`,
    }))
    this.mesh.frustumCulled = false
  }
  /** От `a` к `b`. */
  span(a: Vector3, b: Vector3) {
    const d = b.clone().sub(a)
    this.u.uLen.value = d.length()
    this.mesh.position.copy(a)
    this.mesh.scale.set(1, d.length(), 1)
    this.mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d.normalize())
  }
}
